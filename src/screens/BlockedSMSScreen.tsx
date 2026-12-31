import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  Alert,
  DeviceEventEmitter,
} from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { databaseService } from '../services/DatabaseService';
import { EmptyState } from '../components/EmptyState';
import { SelectionBar } from '../components/SelectionBar';
import { useMultiSelect } from '../hooks/useMultiSelect';
import { runSequentially } from '../utils/runSequentially';
import { reasonLabel, threatLevelLabel, withCount } from '../utils/labels';
import { createThemedStyles, useTheme } from '../theme/ThemeContext';

interface BlockedSMS {
  id: number;
  phone_number: string;
  message_content: string;
  block_reason: string;
  threat_level: string;
  timestamp: number;
}

// Restore to Inbox first: if deleting the blocked row fails the SMS is duplicated, never lost
const restoreBlockedSMS = async (sms: BlockedSMS): Promise<void> => {
  await databaseService.addInboxSMS({
    phoneNumber: sms.phone_number,
    messageContent: sms.message_content,
    timestamp: sms.timestamp,
  });
  await databaseService.deleteBlockedMessages([sms.id]);
};

export const BlockedSMSScreen: React.FC = () => {
  const [blockedMessages, setBlockedMessages] = useState<BlockedSMS[]>([]);
  const [expandedIds, setExpandedIds] = useState<Set<number>>(new Set());
  const messageIds = useMemo(() => blockedMessages.map(m => m.id), [blockedMessages]);
  const selection = useMultiSelect(messageIds);
  const { selectedIds, isSelecting } = selection;
  const actionInProgress = useRef(false);
  const isFocused = useIsFocused();
  const { colors } = useTheme();
  const styles = useStyles();

  const loadBlockedMessages = useCallback(async () => {
    try {
      setBlockedMessages(await databaseService.getBlockedMessages());
    } catch (error) {
      console.error('Error loading blocked messages:', error);
    }
  }, []);

  // The tab stays mounted: reload on focus so neither the list nor its empty state goes stale
  useEffect(() => {
    if (isFocused) loadBlockedMessages();
  }, [isFocused, loadBlockedMessages]);

  const toggleExpanded = (id: number) => {
    setExpandedIds(prev => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  };

  const confirm = (title: string, message: string, button: string, destructive: boolean, work: () => Promise<void>) => {
    Alert.alert(title, message, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: button,
        style: destructive ? 'destructive' : 'default',
        onPress: async () => {
          if (actionInProgress.current) return;
          actionInProgress.current = true;
          try {
            await work();
          } finally {
            actionInProgress.current = false;
          }
        },
      },
    ]);
  };

  const refreshAfterAction = async () => {
    await loadBlockedMessages();
    DeviceEventEmitter.emit('STATS_UPDATED');
  };

  const handleDelete = (targets: BlockedSMS[]) => {
    if (targets.length === 0) return;
    confirm(
      'Eliminar mensajes',
      `¿Eliminar ${withCount(targets.length, 'mensaje', 'mensajes')}? Esta acción no se puede deshacer.`,
      'Eliminar',
      true,
      async () => {
        try {
          await databaseService.deleteBlockedMessages(targets.map(m => m.id));
        } catch (error) {
          Alert.alert('Error', 'No se pudieron eliminar los mensajes.');
          return;
        }
        selection.clear();
        await refreshAfterAction();
      }
    );
  };

  const handleRestore = (targets: BlockedSMS[]) => {
    if (targets.length === 0) return;
    confirm(
      'Mover a la Bandeja',
      `¿Mover ${withCount(targets.length, 'mensaje', 'mensajes')} a la Bandeja? Hazlo solo si confías en el remitente.`,
      'Mover',
      false,
      async () => {
        const failed = await runSequentially(targets, restoreBlockedSMS);
        selection.select(failed.map(m => m.id));
        await refreshAfterAction();
        if (failed.length > 0) {
          Alert.alert(
            `${targets.length - failed.length} de ${targets.length} completados`,
            'Los mensajes que no se pudieron mover a la Bandeja siguen seleccionados.'
          );
        }
      }
    );
  };

  const selectedMessages = () => blockedMessages.filter(m => selectedIds.has(m.id));

  const formatDate = (timestamp: number): string => {
    return new Date(timestamp).toLocaleString('es-ES');
  };

  const renderBlockedMessage = ({ item }: { item: BlockedSMS }) => {
    const isSelected = selectedIds.has(item.id);
    const isExpanded = expandedIds.has(item.id);
    return (
      <View style={[styles.messageCard, isSelected && styles.messageCardSelected]}>
        <TouchableOpacity
          testID={`message-item-${item.id}`}
          activeOpacity={0.7}
          onPress={() => (isSelecting ? selection.toggle(item.id) : toggleExpanded(item.id))}
          onLongPress={() => selection.toggle(item.id)}
          accessibilityRole="button"
          accessibilityState={{ expanded: isExpanded, selected: isSelected }}
        >
          <View style={styles.messageHeader}>
            <View style={styles.senderRow}>
              {isSelecting && (
                <View style={[styles.checkbox, isSelected && styles.checkboxChecked]}>
                  {isSelected && <Text style={styles.checkmark}>✓</Text>}
                </View>
              )}
              <Text style={styles.phoneNumber}>{item.phone_number}</Text>
            </View>
            <Text style={styles.timestamp}>{formatDate(item.timestamp)}</Text>
          </View>

          <Text style={styles.messageContent} numberOfLines={isExpanded ? undefined : 3}>
            {item.message_content}
          </Text>

          <View style={styles.threatInfo}>
            <Text style={[styles.threatLevel, {
              backgroundColor: item.threat_level === 'malicious' ? colors.dangerBgStrong : colors.warningBg,
              color: item.threat_level === 'malicious' ? colors.dangerText : colors.warningText
            }]}>
              {threatLevelLabel(item.threat_level)}
            </Text>
            <Text style={styles.blockReason}>{reasonLabel(item.block_reason)}</Text>
          </View>
        </TouchableOpacity>

        {!isSelecting && (
          <View style={styles.actions}>
            <TouchableOpacity
              testID={`delete-${item.id}`}
              style={[styles.actionButton, styles.deleteButton]}
              onPress={() => handleDelete([item])}
              accessibilityRole="button"
            >
              <Text style={[styles.actionText, styles.deleteText]}>Eliminar</Text>
            </TouchableOpacity>
            <TouchableOpacity
              testID={`restore-${item.id}`}
              style={[styles.actionButton, styles.restoreButton]}
              onPress={() => handleRestore([item])}
              accessibilityRole="button"
            >
              <Text style={[styles.actionText, styles.restoreText]}>Mover a la Bandeja</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    );
  };

  return (
    <View style={styles.container}>
      {isSelecting ? (
        <SelectionBar
          count={selectedIds.size}
          allSelected={selection.allSelected}
          onExit={selection.clear}
          onToggleAll={selection.toggleAll}
          actions={[
            { label: 'Eliminar', testID: 'selection-delete', onPress: () => handleDelete(selectedMessages()), destructive: true },
            { label: 'A la Bandeja', testID: 'selection-restore', onPress: () => handleRestore(selectedMessages()) },
          ]}
        />
      ) : (
        <View style={styles.header}>
          <Text style={styles.title}>SMS Bloqueados</Text>
          <TouchableOpacity onPress={loadBlockedMessages}>
            <Text style={styles.refreshButton}>Actualizar</Text>
          </TouchableOpacity>
        </View>
      )}

      <FlatList
        data={blockedMessages}
        renderItem={renderBlockedMessage}
        extraData={selectedIds}
        keyExtractor={(item) => item.id.toString()}
        style={styles.list}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <EmptyState
            title="No hay SMS bloqueados"
            description="Los mensajes que SMS Guardian detecte como maliciosos aparecerán aquí."
          />
        }
        refreshing={false}
        onRefresh={loadBlockedMessages}
      />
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
    paddingHorizontal: 16,
    paddingVertical: 16,
    backgroundColor: c.surface,
    borderBottomWidth: 1,
    borderBottomColor: c.border,
  },
  title: {
    fontSize: 20,
    fontWeight: 'bold',
    color: c.text,
  },
  refreshButton: {
    fontSize: 16,
    color: c.link,
    fontWeight: '600',
  },
  list: {
    flex: 1,
  },
  listContent: {
    flexGrow: 1,
  },
  messageCard: {
    backgroundColor: c.surface,
    margin: 8,
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: c.border,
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
    borderColor: c.primary,
  },
  checkmark: {
    color: c.onSolid,
    fontSize: 12,
    fontWeight: 'bold',
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: c.border,
  },
  actionButton: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 6,
    borderWidth: 1,
  },
  actionText: {
    fontSize: 13,
    fontWeight: '600',
  },
  deleteButton: {
    backgroundColor: c.dangerBg,
    borderColor: c.dangerBorder,
  },
  deleteText: {
    color: c.dangerText,
  },
  restoreButton: {
    backgroundColor: c.surface,
    borderColor: c.infoBorder,
  },
  restoreText: {
    color: c.link,
  },
  messageHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  phoneNumber: {
    fontSize: 16,
    fontWeight: '600',
    color: c.text,
  },
  timestamp: {
    fontSize: 12,
    color: c.textMuted,
  },
  messageContent: {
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
  blockReason: {
    fontSize: 12,
    color: c.textMuted,
    flex: 1,
    textAlign: 'right',
  },
}));
