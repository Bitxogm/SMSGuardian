import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  AppState,
  DeviceEventEmitter,
  Linking,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { databaseService } from '../services/DatabaseService';
import { PermissionsService } from '../services/PermissionsService';
import { TabParamList } from '../navigation/types';
import { createThemedStyles, useTheme } from '../theme/ThemeContext';

type DebugStats = Awaited<ReturnType<typeof databaseService.getDebugStats>>;
type DashboardNavigationProp = BottomTabNavigationProp<TabParamList, 'Dashboard'>;

interface DashboardData {
  hasPermissions: boolean;
  isDefaultSmsApp: boolean;
  quarantined: number;
  blocked: number;
  spamNumbers: number;
  debug: DebugStats | null;
}

const DEFAULT_APPS_SETTINGS = 'android.settings.MANAGE_DEFAULT_APPS_SETTINGS';

export const DashboardScreen: React.FC = () => {
  const navigation = useNavigation<DashboardNavigationProp>();
  const { scheme, preference, toggleScheme, setPreference } = useTheme();
  const styles = useStyles();
  const [data, setData] = useState<DashboardData | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [hasPermissions, isDefaultSmsApp, quarantined, blocked, spamNumbers, debug] = await Promise.all([
        PermissionsService.checkSMSPermissions(),
        PermissionsService.isDefaultSmsApp(),
        databaseService.getQuarantinedCount(),
        databaseService.getBlockedSMSCount(),
        databaseService.getSpamNumbersCount(),
        __DEV__ ? databaseService.getDebugStats() : null,
      ]);
      setData({ hasPermissions, isDefaultSmsApp, quarantined, blocked, spamNumbers, debug });
    } catch (error) {
      console.error('Error loading dashboard:', error);
    }
  }, []);

  useEffect(() => {
    refresh();
    const removeFocus = navigation.addListener('focus', refresh);
    const subscriptions = [
      DeviceEventEmitter.addListener('STATS_UPDATED', refresh),
      DeviceEventEmitter.addListener('SMS_BLOCKED', refresh),
      // Coming back from Android settings does not fire a navigation focus event
      AppState.addEventListener('change', state => {
        if (state === 'active') refresh();
      }),
    ];
    return () => {
      removeFocus();
      subscriptions.forEach(subscription => subscription.remove());
    };
  }, [navigation, refresh]);

  const grantPermissions = async () => {
    await PermissionsService.requestSMSPermissions();
    await refresh();
  };

  const configureDefaultSmsApp = () => {
    Alert.alert(
      'Configurar como App SMS',
      'En la pantalla de Android, entra en "App de SMS" y selecciona SMS Guardian.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Abrir ajustes',
          onPress: async () => {
            try {
              await Linking.sendIntent(DEFAULT_APPS_SETTINGS);
            } catch (error) {
              console.error('Could not open default apps settings:', error);
              Alert.alert(
                'Configuración',
                'Ve a Configuración > Apps > Apps por defecto > App de SMS y selecciona SMS Guardian'
              );
            }
          },
        },
      ]
    );
  };

  const followSystemTheme = async () => {
    await setPreference('system');
    Alert.alert('Tema', 'La app vuelve a seguir el tema del sistema.');
  };

  const renderStatus = () => {
    if (!data) return null;

    if (!data.hasPermissions) {
      return (
        <View style={[styles.statusCard, styles.statusDanger]} testID="status-card">
          <Text style={[styles.statusTitle, styles.statusTextDanger]}>Sin protección</Text>
          <Text style={[styles.statusText, styles.statusTextDanger]}>
            Faltan permisos de SMS o contactos. SMS Guardian no puede analizar tus mensajes.
          </Text>
          <TouchableOpacity
            testID="status-action"
            style={styles.statusButton}
            onPress={grantPermissions}
            accessibilityRole="button"
          >
            <Text style={styles.statusButtonText}>Conceder permisos</Text>
          </TouchableOpacity>
        </View>
      );
    }

    if (!data.isDefaultSmsApp) {
      return (
        <View style={[styles.statusCard, styles.statusWarning]} testID="status-card">
          <Text style={[styles.statusTitle, styles.statusTextWarning]}>Protección parcial</Text>
          <Text style={[styles.statusText, styles.statusTextWarning]}>
            SMS Guardian analiza cada mensaje, pero no es tu app de SMS: los peligrosos también llegan a la otra app.
          </Text>
          <TouchableOpacity
            testID="status-action"
            style={styles.statusButton}
            onPress={configureDefaultSmsApp}
            accessibilityRole="button"
          >
            <Text style={styles.statusButtonText}>Configurar app de SMS</Text>
          </TouchableOpacity>
        </View>
      );
    }

    return (
      <View style={[styles.statusCard, styles.statusSuccess]} testID="status-card">
        <Text style={[styles.statusTitle, styles.statusTextSuccess]}>Protegido</Text>
        <Text style={[styles.statusText, styles.statusTextSuccess]}>
          Permisos concedidos y SMS Guardian es tu app de SMS.
        </Text>
      </View>
    );
  };

  const renderQuarantine = () => {
    if (!data) return null;
    const { quarantined } = data;
    const pending = quarantined > 0;
    return (
      <TouchableOpacity
        testID="quarantine-card"
        style={[styles.card, styles.quarantineCard, pending && styles.quarantinePending]}
        onPress={() => navigation.navigate('Quarantine')}
        accessibilityRole="button"
      >
        <View style={styles.quarantineInfo}>
          <Text style={styles.cardTitle}>
            {pending
              ? `${quarantined} ${quarantined === 1 ? 'mensaje' : 'mensajes'} por revisar`
              : 'Nada por revisar'}
          </Text>
          <Text style={styles.cardText}>{pending ? 'Toca para ver la cuarentena' : 'La cuarentena está vacía'}</Text>
        </View>
        <Text style={styles.chevron}>›</Text>
      </TouchableOpacity>
    );
  };

  const renderCounter = (testID: string, value: number, label: string, target: 'Blocked' | 'Blacklist') => (
    <TouchableOpacity
      testID={testID}
      style={[styles.card, styles.counter]}
      onPress={() => navigation.navigate(target)}
      accessibilityRole="button"
    >
      <Text style={styles.counterValue}>{value.toLocaleString('es-ES')}</Text>
      <Text style={styles.cardText}>{label} ›</Text>
    </TouchableOpacity>
  );

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>SMS Guardian</Text>
        <TouchableOpacity
          testID="theme-toggle"
          style={styles.themeToggle}
          onPress={toggleScheme}
          onLongPress={followSystemTheme}
          accessibilityRole="switch"
          accessibilityState={{ checked: scheme === 'dark' }}
          accessibilityLabel="Modo noche"
          accessibilityHint={preference === 'system' ? undefined : 'Mantén pulsado para seguir el tema del sistema'}
        >
          <Text style={styles.themeToggleText}>{scheme === 'dark' ? '🌙 Noche' : '☀️ Día'}</Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {renderStatus()}
        {renderQuarantine()}
        {data && (
          <View style={styles.counters}>
            {renderCounter('blocked-counter', data.blocked, 'SMS bloqueados', 'Blocked')}
            {renderCounter('spam-counter', data.spamNumbers, 'Números spam', 'Blacklist')}
          </View>
        )}

        {/* Database diagnostics: development builds only */}
        {__DEV__ && data?.debug && (
          <Text style={styles.debug} testID="debug-stats">
            {`DEV · BD ${data.debug.isConnected ? 'conectada' : 'ERROR'} · Spam ${data.debug.spamRules} · Bandeja ${data.debug.inboxCount} · Bloq ${data.debug.blockedCount}`}
          </Text>
        )}
      </ScrollView>
    </View>
  );
};

const useStyles = createThemedStyles(c => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: c.background,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
    backgroundColor: c.surface,
    borderBottomWidth: 1,
    borderBottomColor: c.border,
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    color: c.text,
  },
  themeToggle: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.background,
  },
  themeToggleText: {
    fontSize: 14,
    fontWeight: '600',
    color: c.text,
  },
  content: {
    padding: 16,
  },
  statusCard: {
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 12,
  },
  statusSuccess: {
    backgroundColor: c.successBg,
    borderColor: c.successBorder,
  },
  statusWarning: {
    backgroundColor: c.warningBg,
    borderColor: c.warningBorder,
  },
  statusDanger: {
    backgroundColor: c.dangerBg,
    borderColor: c.dangerBorder,
  },
  statusTitle: {
    fontSize: 18,
    fontWeight: 'bold',
  },
  statusText: {
    fontSize: 14,
    lineHeight: 20,
    marginTop: 4,
  },
  statusTextSuccess: {
    color: c.successText,
  },
  statusTextWarning: {
    color: c.warningText,
  },
  statusTextDanger: {
    color: c.dangerText,
  },
  statusButton: {
    alignSelf: 'flex-start',
    marginTop: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: c.primary,
  },
  statusButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: c.onSolid,
  },
  card: {
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: c.text,
  },
  cardText: {
    fontSize: 14,
    color: c.textMuted,
    marginTop: 4,
  },
  quarantineCard: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  quarantinePending: {
    borderColor: c.dangerBorderStrong,
  },
  quarantineInfo: {
    flex: 1,
  },
  chevron: {
    fontSize: 24,
    color: c.textMuted,
    marginLeft: 12,
  },
  counters: {
    flexDirection: 'row',
    gap: 12,
  },
  counter: {
    flex: 1,
  },
  counterValue: {
    fontSize: 24,
    fontWeight: 'bold',
    color: c.text,
  },
  debug: {
    fontSize: 11,
    color: c.textMuted,
    textAlign: 'center',
    marginTop: 16,
  },
}));
