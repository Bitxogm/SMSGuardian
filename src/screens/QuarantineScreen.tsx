import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  Alert,
  Modal,
  ScrollView,
  Linking,
  DeviceEventEmitter,
} from 'react-native';
import { QuarantineService, QuarantinedSMS } from '../services/QuarantineService';
import { databaseService } from '../services/DatabaseService';
import { SMSAnalysisService } from '../services/SMSAnalysisService';
import { URLThreatAnalyzer, URLThreatResult } from '../services/URLThreatAnalyzer';
import { PhoneNumberReputationService } from '../services/PhoneNumberReputationService';
import { APP_CONFIG } from '../config/AppConfig';
import { ensureGeminiConsent } from '../utils/geminiConsent';
import { runSequentially } from '../utils/runSequentially';
import { useMultiSelect } from '../hooks/useMultiSelect';
import { SelectionBar } from '../components/SelectionBar';
import { EmptyState } from '../components/EmptyState';
import { countryLabel, reasonLabel, threatLevelLabel, withCount } from '../utils/labels';
import { createThemedStyles, useTheme } from '../theme/ThemeContext';

import { useIsFocused, useNavigation } from '@react-navigation/native';

// Rows quarantined manually before A1 were stored with analyzed_urls = []
const getDetectedURLs = (sms: QuarantinedSMS): string[] =>
  sms.analyzed_urls && sms.analyzed_urls.length > 0
    ? sms.analyzed_urls
    : SMSAnalysisService.extractURLs(sms.message_content);

// Shared by the per-message "Es Seguro" button and the bulk action so both behave the same.
// Restore to Inbox first: if this fails the SMS stays in quarantine instead of vanishing.
const approveQuarantinedSMS = async (sms: QuarantinedSMS): Promise<void> => {
  await databaseService.addInboxSMS({
    phoneNumber: sms.phone_number,
    messageContent: sms.message_content,
    timestamp: sms.timestamp,
  });
  await QuarantineService.markAsReviewed(sms.id, 'approved');
};

const UNVERIFIED_MESSAGE = '⚠️ No se pudo verificar este enlace. No lo abras si no esperabas el mensaje.';

// Three-state presentation of a URL verdict. Never shows percentages.
const describeVerdict = (result: URLThreatResult): { label: string; message: string } => {
  if (result.verdict === 'malicious') {
    return {
      label: '🚨 PELIGROSA',
      message: result.source === 'local_analysis' ? 'Detectada por el análisis local.' : `Detectada por ${result.source}.`,
    };
  }
  if (result.verdict === 'unverified') {
    return {
      label: '❔ SIN VERIFICAR',
      message: result.reason ? `${UNVERIFIED_MESSAGE}\nMotivo: ${result.reason}.` : UNVERIFIED_MESSAGE,
    };
  }
  if (result.source === 'local_whitelist') {
    return { label: '✅ DOMINIO OFICIAL', message: 'Dominio oficial reconocido (lista local).' };
  }
  return {
    label: '✅ SIN AMENAZAS CONOCIDAS',
    message: `Sin amenazas conocidas en ${result.respondedSources.join(', ')}. Esto no garantiza que sea seguro.`,
  };
};

export const QuarantineScreen: React.FC = () => {
  const { colors } = useTheme();
  const styles = useStyles();
  const [quarantinedSMS, setQuarantinedSMS] = useState<QuarantinedSMS[]>([]);
  const [selectedSMS, setSelectedSMS] = useState<QuarantinedSMS | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [urlAnalysisResults, setUrlAnalysisResults] = useState<{ [key: string]: URLThreatResult }>({});
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const modalTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const messageIds = useMemo(() => quarantinedSMS.map(m => m.id), [quarantinedSMS]);
  const selection = useMultiSelect(messageIds);
  const { selectedIds, isSelecting } = selection;
  const bulkInProgress = useRef(false);

  const isFocused = useIsFocused(); // Hook to detect focus
  const navigation = useNavigation<any>(); // Initializing navigation hook
  const detectedURLs = selectedSMS ? getDetectedURLs(selectedSMS) : [];

  useEffect(() => {
    if (isFocused) {
      loadQuarantinedSMS();
    }

    // Cleanup timeout on unmount
    return () => {
      if (modalTimeoutRef.current) {
        clearTimeout(modalTimeoutRef.current);
      }
    };
  }, [isFocused]); // Reload when focused

  const loadQuarantinedSMS = async () => {
    try {
      let messages = await QuarantineService.getQuarantinedSMS();
      console.log('Quarantined messages loaded:', messages.length);

      setQuarantinedSMS(messages);
    } catch (error) {
      console.error('Error loading quarantined SMS:', error);
      Alert.alert('Error', 'Error al cargar mensajes.');
    }
  };

  const selectedMessages = () => quarantinedSMS.filter(m => selectedIds.has(m.id));

  const runExclusive = async (work: () => Promise<void>) => {
    if (bulkInProgress.current) return;
    bulkInProgress.current = true;
    try {
      await work();
    } finally {
      bulkInProgress.current = false;
    }
  };

  const handleBulkDelete = () => {
    const ids = selectedMessages().map(m => m.id);
    if (ids.length === 0) return;
    Alert.alert(
      'Eliminar mensajes',
      `¿Eliminar ${withCount(ids.length, 'mensaje', 'mensajes')}? Esta acción no se puede deshacer.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Eliminar',
          style: 'destructive',
          onPress: () => runExclusive(async () => {
            try {
              await QuarantineService.deleteQuarantinedSMSBatch(ids);
            } catch (error) {
              Alert.alert('Error', 'No se pudieron eliminar los mensajes.');
              return;
            }
            selection.clear();
            loadQuarantinedSMS();
            DeviceEventEmitter.emit('STATS_UPDATED');
          }),
        },
      ]
    );
  };

  const handleBulkApprove = () => {
    const targets = selectedMessages();
    if (targets.length === 0) return;
    Alert.alert(
      'Marcar como seguros',
      targets.length === 1
        ? '¿Marcar 1 mensaje como seguro y moverlo a la Bandeja?'
        : `¿Marcar ${targets.length} mensajes como seguros y moverlos a la Bandeja?`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Es seguro',
          onPress: () => runExclusive(async () => {
            const failed = await runSequentially(targets, approveQuarantinedSMS);
            const completed = targets.length - failed.length;
            if (failed.length === 0) {
              selection.clear();
            } else {
              selection.select(failed.map(m => m.id));
            }
            loadQuarantinedSMS();
            if (completed > 0) {
              DeviceEventEmitter.emit('STATS_UPDATED');
            }
            if (failed.length > 0) {
              Alert.alert(
                `${completed} de ${targets.length} completados`,
                'Los mensajes que no se pudieron mover a la Bandeja siguen seleccionados.'
              );
            }
          }),
        },
      ]
    );
  };

  const formatDate = (timestamp: number): string => {
    return new Date(timestamp).toLocaleString('es-ES');
  };

  const showSMSPreview = (sms: QuarantinedSMS) => {
    setSelectedSMS(sms);
    setShowPreview(true);
  };

  const handleUserAction = async (action: 'deleted' | 'approved' | 'blocked_number') => {
    if (!selectedSMS) return;

    try {
      if (action === 'deleted') {
        await QuarantineService.deleteQuarantinedSMS(selectedSMS.id);
        Alert.alert(
          'SMS eliminado',
          'El mensaje se ha eliminado de SMSGuardian. El SMS original en la bandeja del sistema no se modifica.'
        );
      } else if (action === 'approved') {
        await approveQuarantinedSMS(selectedSMS);
        DeviceEventEmitter.emit('STATS_UPDATED');
        Alert.alert('SMS aprobado', 'El mensaje se ha marcado como seguro');
      } else {
        await QuarantineService.markAsReviewed(selectedSMS.id, action);
        await databaseService.addSpamNumber(
          selectedSMS.phone_number,
          'scam',
          'manual'
        );
        Alert.alert('Número bloqueado', 'El número ha sido añadido a la lista negra');
      }

      setShowPreview(false);
      setSelectedSMS(null);
      loadQuarantinedSMS();
    } catch (error) {
      Alert.alert('Error', 'No se pudo procesar la acción');
    }
  };

  const openGeminiChat = async (sms: QuarantinedSMS) => {
    if (!(await ensureGeminiConsent())) return;

    setShowPreview(false); // Close preview
    // @ts-ignore - We know navigation exists
    navigation.navigate('AnalysisChat', {
      phoneNumber: sms.phone_number,
      messageBody: sms.message_content
    });
  };

  const geminiButton = (sms: QuarantinedSMS) => ({
    text: 'Analizar con Gemini',
    onPress: () => { openGeminiChat(sms); },
  });

  const analyzeURL = async (url: string) => {
    if (isAnalyzing) return;

    setIsAnalyzing(true);
    console.log('Starting URL analysis:', url);

    try {
      // Usar tu URLThreatAnalyzer con APIs configuradas
      const result = await URLThreatAnalyzer.analyzeURL(url);

      // Guardar resultado
      setUrlAnalysisResults(prev => ({ ...prev, [url]: result }));

      // Mostrar resultado después de un breve delay para evitar problemas de modal
      modalTimeoutRef.current = setTimeout(() => {
        const { label, message } = describeVerdict(result);

        Alert.alert(
          label,
          `🔍 URL: ${result.url.length > 40 ? result.url.substring(0, 40) + '...' : result.url}\n\n${message}`,
          [
            { text: 'OK' },
            ...(result.isMalicious ? [{
              text: 'Reportar',
              style: 'destructive' as const,
              onPress: () => {
                Alert.alert('Reportado', 'URL marcada como maliciosa en la base de datos local');
              }
            }] : []),
            ...(result.verdict === 'unverified' && selectedSMS ? [geminiButton(selectedSMS)] : [])
          ]
        );
      }, 300);

    } catch (error) {
      console.error('Error analyzing URL:', error);
      Alert.alert('Error de Análisis', 'No se pudo completar el análisis. Verifica tu conexión a internet.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const promptURLAnalysis = (url: string) => {
    const sources = URLThreatAnalyzer.configuredSources();
    const sourcesText = sources.length > 0
      ? `Se consultarán ${sources.join(', ')}.`
      : 'No hay servicios de reputación configurados: solo se aplicará el análisis local.';

    Alert.alert(
      'Análisis de Seguridad',
      `¿Analizar esta URL con servicios de seguridad?\n\n${url.length > 50 ? url.substring(0, 50) + '...' : url}\n\n${sourcesText}`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Analizar',
          onPress: () => analyzeURL(url)
        }
      ]
    );
  };

  const handleScanAll = async () => {
    if (detectedURLs.length === 0) {
      Alert.alert('Nada que escanear', 'Este mensaje no contiene URLs detectadas.');
      return;
    }

    setIsAnalyzing(true);
    const results: URLThreatResult[] = [];
    let failedCount = 0;

    for (const url of detectedURLs) {
      try {
        const result = await URLThreatAnalyzer.analyzeURL(url);
        setUrlAnalysisResults(prev => ({ ...prev, [url]: result }));
        results.push(result);
      } catch (error) {
        console.error('Error scanning URL:', url, error);
        failedCount++;
      }
    }

    setIsAnalyzing(false);

    const maliciousCount = results.filter(r => r.verdict === 'malicious').length;
    const unverified = results.filter(r => r.verdict === 'unverified');

    if (maliciousCount > 0) {
      Alert.alert('⚠️ Amenazas Detectadas', `${maliciousCount === 1 ? 'Se encontró 1 URL maliciosa' : `Se encontraron ${maliciousCount} URLs maliciosas`}. Se recomienda eliminar el mensaje.`);
    } else if (unverified.length > 0 || failedCount > 0) {
      // A URL whose scan failed is as unverified as one no source could vouch for
      const count = unverified.length + failedCount;
      const reasons = Array.from(new Set([
        ...unverified.map(r => r.reason).filter((r): r is string => !!r),
        ...(failedCount > 0 ? ['error en el análisis'] : []),
      ]));
      const headline = count === 1
        ? UNVERIFIED_MESSAGE
        : `⚠️ No se pudieron verificar ${count} enlaces. No los abras si no esperabas el mensaje.`;
      Alert.alert(
        '❔ Sin verificar',
        reasons.length > 0 ? `${headline}\nMotivo: ${reasons.join('; ')}.` : headline,
        [{ text: 'OK' }, ...(selectedSMS ? [geminiButton(selectedSMS)] : [])]
      );
    } else {
      const sources = Array.from(new Set(results.flatMap(r => r.respondedSources)));
      const allOfficial = results.every(r => r.source === 'local_whitelist');
      Alert.alert(
        '✅ Sin amenazas conocidas',
        allOfficial
          ? 'Dominio oficial reconocido (lista local).'
          : `Sin amenazas conocidas en ${sources.join(', ')}. Esto no garantiza que sea seguro.`
      );
    }
  };

  // Helper to render Country/Risk Badges
  const renderReputationBadge = (phoneNumber: string) => {
    const reputation = PhoneNumberReputationService.analyzeNumber(phoneNumber);

    if (reputation.riskLevel === 'SAFE' && !reputation.countryName) {
      // Standard local number, no badge needed or maybe a flag if country detected
      return null;
    }

    const badges = [];

    // 1. Country Badge
    if (reputation.countryName && reputation.countryName !== 'Unknown') {
      badges.push(
        <View key="country" style={[styles.badge, styles.badgeNeutral]}>
          <Text style={styles.badgeText}>🌍 {countryLabel(reputation.countryName)}</Text>
        </View>
      );
    }

    // 2. Risk Badge
    if (reputation.riskLevel === 'DANGEROUS' || reputation.riskLevel === 'SUSPICIOUS') {
      badges.push(
        <View key="risk" style={[styles.badge, styles.badgeDanger]}>
          <Text style={styles.badgeText}>
            {reputation.isPremium ? '💰 TARIFICACIÓN ESPECIAL' : '⚠️ ALTO RIESGO'}
          </Text>
        </View>
      );
    } else if (reputation.label === 'Shortcode') {
      badges.push(
        <View key="shortcode" style={[styles.badge, styles.badgeInfo]}>
          <Text style={styles.badgeText}>🤖 NÚMERO CORTO</Text>
        </View>
      );
    }

    return <View style={styles.badgeContainer}>{badges}</View>;
  };

  const renderQuarantinedMessage = ({ item }: { item: QuarantinedSMS }) => {
    const isSelected = selectedIds.has(item.id);
    return (
      <TouchableOpacity
        testID={`message-item-${item.id}`}
        style={[styles.messageCard, isSelected && styles.messageCardSelected]}
        onPress={() => (isSelecting ? selection.toggle(item.id) : showSMSPreview(item))}
        onLongPress={() => selection.toggle(item.id)}
        accessibilityState={{ selected: isSelected }}
      >
        <View style={styles.messageHeader}>
          <View style={styles.senderRow}>
            {isSelecting && (
              <View style={[styles.checkbox, isSelected && styles.checkboxChecked]}>
                {isSelected && <Text style={styles.checkmark}>✓</Text>}
              </View>
            )}
            <View>
              <Text style={styles.phoneNumber}>{item.phone_number}</Text>
              {renderReputationBadge(item.phone_number)}
            </View>
          </View>
          <Text style={styles.timestamp}>{formatDate(item.timestamp)}</Text>
        </View>

        <Text style={styles.previewContent} numberOfLines={2}>
          {item.message_content.length > 50
            ? item.message_content.substring(0, 50) + '...'
            : item.message_content
          }
        </Text>

        <View style={styles.threatInfo}>
          <Text style={[
            styles.threatLevel,
            item.threat_level === 'malicious' ? styles.threatLevelMalicious : styles.threatLevelWarning
          ]}>
            {threatLevelLabel(item.threat_level)}
          </Text>
          {!isSelecting && <Text style={styles.tapToReview}>Toca para revisar</Text>}
        </View>
      </TouchableOpacity>
    );
  };

  const getAnalysisStatusColor = (result: URLThreatResult) => {
    if (result.verdict === 'malicious') {
      return {
        backgroundColor: colors.dangerBgStrong,
        borderColor: colors.dangerBorderStrong,
        textColor: colors.dangerText
      };
    }
    if (result.verdict === 'unverified') {
      return {
        backgroundColor: colors.warningBg,
        borderColor: colors.warningBorder,
        textColor: colors.warningText
      };
    }
    return {
      backgroundColor: colors.successBg,
      borderColor: colors.successBorder,
      textColor: colors.successText
    };
  };

  const renderPreviewModal = () => (
    <Modal
      visible={showPreview}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={() => setShowPreview(false)}
    >
      <View style={styles.modalContainer}>
        <View style={styles.modalHeader}>
          <Text style={styles.modalTitle}>SMS en Cuarentena</Text>
          <TouchableOpacity
            style={styles.closeButton}
            onPress={() => setShowPreview(false)}
          >
            <Text style={styles.closeButtonText}>✕</Text>
          </TouchableOpacity>
        </View>

        {selectedSMS && (
          <ScrollView style={styles.smsDetails} contentContainerStyle={styles.scrollViewContent}>
            <Text style={styles.detailLabel}>Número:</Text>
            <View style={styles.detailsContainer}>
              <Text style={[styles.detailValue, styles.detailValueRight]}>{selectedSMS.phone_number}</Text>
              {renderReputationBadge(selectedSMS.phone_number)}
            </View>

            <Text style={styles.detailLabel}>Razón de cuarentena:</Text>
            <Text style={styles.detailValue}>{reasonLabel(selectedSMS.quarantine_reason)}</Text>

            <Text style={styles.detailLabel}>Contenido (vista previa segura):</Text>
            <View style={styles.safePreview}>
              <Text style={styles.safePreviewText}>
                {APP_CONFIG.ui.showBlockedLinks
                  ? selectedSMS.message_content
                  : selectedSMS.message_content.replace(
                    /(https?:\/\/[^\s]+)/gi,
                    '[ENLACE BLOQUEADO]'
                  )
                }
              </Text>
            </View>

            {APP_CONFIG.ui.showBlockedLinks && detectedURLs.length > 0 && (
              <View style={styles.warningContainer}>
                <Text style={styles.warningText}>⚠️ PRECAUCIÓN: Los enlaces son visibles pero podrían ser peligrosos. No hagas clic si no estás seguro.</Text>
              </View>
            )}

            {detectedURLs.length > 0 && (
              <>
                <Text style={styles.detailLabel}>URLs detectadas ({detectedURLs.length}):</Text>
                {detectedURLs.map((url, index) => {
                  const analysis = urlAnalysisResults[url];
                  const statusColors = analysis ? getAnalysisStatusColor(analysis) : null;

                  return (
                    <TouchableOpacity
                      key={index}
                      style={[
                        styles.urlContainer,
                        statusColors && {
                          backgroundColor: statusColors.backgroundColor,
                          borderColor: statusColors.borderColor,
                        }
                      ]}
                      onPress={() => promptURLAnalysis(url)}
                      disabled={isAnalyzing}
                    >
                      <Text style={styles.blockedURL}>
                        🔗 {url.length > 45 ? url.substring(0, 45) + '...' : url}
                      </Text>

                      {analysis ? (
                        <View style={styles.analysisResultContainer}>
                          <Text style={[styles.analysisResult, { color: statusColors?.textColor }]}>
                            {describeVerdict(analysis).label}
                          </Text>
                          <Text style={styles.analysisDetails}>
                            {describeVerdict(analysis).message}
                          </Text>
                        </View>
                      ) : (
                        <Text style={styles.analyzeText}>
                          {isAnalyzing ? '🔄 Analizando...' : '👆 Toca para analizar'}
                        </Text>
                      )}
                    </TouchableOpacity>
                  );
                })}
              </>
            )}

            {isAnalyzing && (
              <View style={styles.analyzingIndicator}>
                <Text style={styles.analyzingText}>
                  🔍 Consultando servicios de seguridad...
                </Text>
              </View>
            )}

            {isAnalyzing && (
              <View style={styles.analyzingIndicator}>
                <Text style={styles.analyzingText}>
                  🔍 Consultando servicios de seguridad...
                </Text>
              </View>
            )}

            <TouchableOpacity
              style={styles.chatButton}
              onPress={() => { openGeminiChat(selectedSMS); }}
            >
              <Text style={styles.chatButtonText}>🧠 Analizar con Gemini AI</Text>
            </TouchableOpacity>

            <View style={styles.webSearchContainer}>
              <Text style={styles.detailLabel}>🔎 Investigar Número en la Web:</Text>
              <Text style={styles.helperText}>Consulta bases de datos externas de spam:</Text>
              <View style={styles.webButtonsRow}>
                <TouchableOpacity
                  style={[styles.webButton, styles.buttonGoogle]}
                  onPress={() => {
                    const url = `https://www.google.com/search?q=%22${selectedSMS.phone_number}%22`;
                    Alert.alert('Abrir Navegador', '¿Buscar este número en Google?', [
                      { text: 'Cancelar', style: 'cancel' },
                      { text: 'Abrir', onPress: () => Linking.openURL(url) }
                    ]);
                  }}
                >
                  <Text style={styles.webButtonText}>Google</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.webButton, styles.buttonListaSpam]}
                  onPress={() => {
                    const clean = selectedSMS.phone_number.replace(/\s/g, '').replace('+', '');
                    const url = `https://www.listaspam.com/busca/${clean}`;
                    Linking.openURL(url).catch(err => console.error("Couldn't load page", err));
                  }}
                >
                  <Text style={styles.webButtonText}>ListaSpam</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.webButton, styles.buttonTellows]}
                  onPress={() => {
                    const clean = selectedSMS.phone_number.replace(/\s/g, '');
                    // Tellows ES format
                    const url = `https://www.tellows.es/num/${clean}`;
                    Linking.openURL(url).catch(err => console.error("Couldn't load page", err));
                  }}
                >
                  <Text style={styles.webButtonText}>Tellows.es</Text>
                </TouchableOpacity>
              </View>
            </View>
          </ScrollView>
        )}



        <View style={styles.actionButtons}>
          <TouchableOpacity
            style={[styles.actionButton, styles.actionButtonDelete]}
            onPress={() => handleUserAction('deleted')}
          >
            <Text style={styles.actionButtonText}>Eliminar</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.actionButton, styles.actionButtonBlock]}
            onPress={() => handleUserAction('blocked_number')}
          >
            <Text style={styles.actionButtonText}>Bloquear N°</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.actionButton, styles.actionButtonScan]}
            onPress={handleScanAll}
          >
            <Text style={styles.actionButtonText}>🔍 Escanear</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.actionButton, styles.actionButtonSafe]}
            onPress={() => handleUserAction('approved')}
          >
            <Text style={styles.actionButtonText}>Es Seguro</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );

  return (
    <View style={styles.container}>
      {isSelecting ? (
        <SelectionBar
          count={selectedIds.size}
          allSelected={selection.allSelected}
          onExit={selection.clear}
          onToggleAll={selection.toggleAll}
          actions={[
            { label: 'Eliminar', testID: 'selection-delete', onPress: handleBulkDelete, destructive: true },
            { label: 'Es seguro', testID: 'selection-approve', onPress: handleBulkApprove },
          ]}
        />
      ) : (
        <View style={styles.header}>
          <View style={styles.headerRow}>
            <View>
              <Text style={styles.title}>SMS en Cuarentena</Text>
              <Text style={styles.subtitle}>
                {withCount(quarantinedSMS.length, 'mensaje esperando', 'mensajes esperando')} revisión
              </Text>
            </View>

            {/* Test data button: development builds only */}
            {__DEV__ && (
              <TouchableOpacity
                style={styles.testButton}
                onPress={async () => {
                  try {
                    await databaseService.addTestQuarantineMessages();
                    await loadQuarantinedSMS();
                    Alert.alert('Datos de Prueba', '✅ Se han inyectado 3 mensajes de prueba.');
                  } catch (e) {
                    Alert.alert('Error', 'No se pudieron inyectar los datos.');
                  }
                }}
              >
                <Text style={styles.testButtonText}>⚡ PRUEBA</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      )}

      <FlatList
        data={quarantinedSMS}
        renderItem={renderQuarantinedMessage}
        extraData={selectedIds}
        keyExtractor={(item) => item.id.toString()}
        style={styles.list}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <EmptyState
            title="No hay mensajes en cuarentena"
            description="Los SMS sospechosos aparecerán aquí para que los revises."
          />
        }
        refreshing={false}
        onRefresh={loadQuarantinedSMS}
      />

      {renderPreviewModal()}
    </View>
  );
};

const useStyles = createThemedStyles(c => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: c.background,
  },
  header: {
    paddingHorizontal: 16,
    paddingVertical: 20,
    backgroundColor: c.surface,
    borderBottomWidth: 1,
    borderBottomColor: c.border,
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    color: c.text,
  },
  subtitle: {
    fontSize: 14,
    color: c.textMuted,
    marginTop: 4,
  },
  list: {
    flex: 1,
  },
  listContent: {
    flexGrow: 1,
  },
  messageCard: {
    margin: 8,
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: c.dangerBorderStrong,
    backgroundColor: c.dangerBg,
  },
  messageCardSelected: {
    backgroundColor: c.infoBg,
    borderColor: c.infoBorderStrong,
  },
  senderRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 4,
    borderWidth: 2,
    borderColor: c.controlBorder,
    marginRight: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxChecked: {
    backgroundColor: c.primary,
    borderColor: c.infoBorderStrong,
  },
  checkmark: {
    color: c.onSolid,
    fontSize: 12,
    fontWeight: 'bold',
  },
  messageHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  phoneNumber: {
    fontSize: 16,
    fontWeight: '600',
    color: c.dangerText,
  },
  timestamp: {
    fontSize: 12,
    color: c.textMuted,
  },
  previewContent: {
    fontSize: 14,
    color: c.textSecondary,
    marginBottom: 12,
    lineHeight: 20,
  },
  threatInfo: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  threatLevel: {
    fontSize: 12,
    fontWeight: '600',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  tapToReview: {
    fontSize: 12,
    color: c.link,
    fontStyle: 'italic',
  },
  modalContainer: {
    flex: 1,
    backgroundColor: c.surface,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: c.border,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: c.text,
  },
  closeButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: c.background,
    justifyContent: 'center',
    alignItems: 'center',
  },
  closeButtonText: {
    fontSize: 18,
    color: c.textMuted,
  },
  smsDetails: {
    flex: 1,
    paddingHorizontal: 20,
  },
  detailLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: c.textSecondary,
    marginTop: 16,
    marginBottom: 4,
  },
  detailValue: {
    fontSize: 16,
    color: c.text,
  },
  safePreview: {
    backgroundColor: c.surfaceMuted,
    padding: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: c.border,
    marginTop: 8,
  },
  safePreviewText: {
    fontSize: 14,
    color: c.textSecondary,
    lineHeight: 20,
  },
  urlContainer: {
    backgroundColor: c.background,
    padding: 12,
    borderRadius: 8,
    marginVertical: 4,
    borderWidth: 1,
    borderColor: c.border,
  },
  blockedURL: {
    fontSize: 13,
    color: c.dangerText,
    fontFamily: 'monospace',
    marginBottom: 6,
  },
  analyzeText: {
    fontSize: 12,
    color: c.link,
    fontStyle: 'italic',
  },
  analysisResultContainer: {
    marginTop: 4,
  },
  analysisResult: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 2,
  },
  analysisDetails: {
    fontSize: 10,
    color: c.textMuted,
    fontStyle: 'italic',
  },
  analyzingIndicator: {
    backgroundColor: c.infoBg,
    padding: 12,
    borderRadius: 8,
    marginTop: 16,
    alignItems: 'center',
  },
  analyzingText: {
    fontSize: 14,
    color: c.link,
    fontWeight: '500',
  },
  actionButtons: {
    flexDirection: 'row',
    flexWrap: 'wrap', // Allow wrapping on small screens
    justifyContent: 'space-around',
    padding: 20,
    borderTopWidth: 1,
    borderTopColor: c.border,
    backgroundColor: c.surface, // Ensure background covers content if overlaying
  },
  actionButton: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 8,
    minWidth: '30%', // Percentage width for better responsiveness
    alignItems: 'center',
    marginBottom: 8, // Spacing for wrapped rows
    marginHorizontal: 4, // Horizontal spacing fallback for gap
  },
  actionButtonText: {
    color: c.onSolid,
    fontSize: 13, // Slightly smaller text to fit
    fontWeight: '600',
    textAlign: 'center',
  },
  badgeContainer: {
    flexDirection: 'row',
    marginTop: 4,
    flexWrap: 'wrap',
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 4,
    borderWidth: 1,
    marginRight: 6,
    marginBottom: 4,
  },
  badgeNeutral: {
    backgroundColor: c.background,
    borderColor: c.border,
  },
  badgeDanger: {
    backgroundColor: c.dangerBg,
    borderColor: c.dangerBorderStrong,
  },
  badgeInfo: {
    backgroundColor: c.infoBg,
    borderColor: c.infoBorder,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: 'bold',
    color: c.textSecondary,
  },
  webSearchContainer: {
    marginTop: 20,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: c.border,
  },
  helperText: {
    fontSize: 12,
    color: c.textMuted,
    marginBottom: 12,
  },
  webButtonsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  webButton: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 8,
    marginHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: c.shadow,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.2,
    shadowRadius: 1.41,
    elevation: 2,
  },
  webButtonText: {
    color: c.onSolid,
    fontWeight: 'bold',
    fontSize: 12,
  },
  chatButton: {
    marginTop: 16,
    backgroundColor: c.ai, // Violet/Purple for AI
    padding: 14,
    borderRadius: 12,
    alignItems: 'center',
    shadowColor: c.ai,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 3,
    elevation: 4,
  },
  chatButtonText: {
    color: c.onSolid,
    fontWeight: 'bold',
    fontSize: 16,
  },
  detailsContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
  },
  detailValueRight: {
    marginRight: 8,
  },
  warningContainer: {
    marginTop: 8,
    padding: 8,
    backgroundColor: c.dangerBg,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: c.dangerBorder,
  },
  warningText: {
    fontSize: 12,
    color: c.dangerText,
    fontWeight: 'bold',
  },
  buttonGoogle: {
    backgroundColor: '#4285F4',
  },
  buttonListaSpam: {
    backgroundColor: '#FF6F00',
  },
  buttonTellows: {
    backgroundColor: '#5D9C42',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  testButton: {
    padding: 8,
    backgroundColor: c.warningBg,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: c.warningBorder,
  },
  testButtonText: {
    fontSize: 12,
    fontWeight: 'bold',
    color: c.warningText,
  },
  scrollViewContent: {
    paddingBottom: 20,
  },
  actionButtonDelete: {
    backgroundColor: c.danger,
  },
  actionButtonBlock: {
    backgroundColor: c.dangerDark,
  },
  actionButtonScan: {
    backgroundColor: c.primary,
  },
  actionButtonSafe: {
    backgroundColor: c.success,
  },
  threatLevelMalicious: {
    backgroundColor: c.dangerBgStrong,
    color: c.dangerText,
  },
  threatLevelWarning: {
    backgroundColor: c.warningBg,
    color: c.warningText,
  },
}));
