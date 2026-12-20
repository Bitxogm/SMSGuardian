import { View, Text, StyleSheet, FlatList, TouchableOpacity, Alert, DeviceEventEmitter } from 'react-native';
import { databaseService } from '../services/DatabaseService';
import { SMSAnalysisService } from '../services/SMSAnalysisService';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useMultiSelect } from '../hooks/useMultiSelect';
import { runSequentially } from '../utils/runSequentially';
import { SelectionBar } from '../components/SelectionBar';
import { withCount } from '../utils/labels';
import { createThemedStyles } from '../theme/ThemeContext';

interface InboxMessage {
  id: number;
  phone_number: string;
  message_content: string;
  timestamp: number;
  is_read: boolean;
  date_received: string;
}

// Shared by the per-message button and the bulk action so both behave the same
const moveInboxMessageToQuarantine = async (msg: InboxMessage): Promise<void> => {
  // 1. Add to Quarantine
  await databaseService.quarantineSMS({
    phoneNumber: msg.phone_number,
    messageContent: msg.message_content,
    reason: 'Manual Quarantine',
    threatLevel: 'suspicious', // User manual action implies suspicion
    timestamp: msg.timestamp,
    urls: SMSAnalysisService.extractURLs(msg.message_content)
  });

  // 2. Remove from Inbox
  await databaseService.deleteInboxMessage(msg.id);
};

export const InboxScreen: React.FC = () => {
  const styles = useStyles();
  const [messages, setMessages] = useState<InboxMessage[]>([]);
  const [expandedIds, setExpandedIds] = useState<Set<number>>(new Set());
  const messageIds = useMemo(() => messages.map(m => m.id), [messages]);
  const selection = useMultiSelect(messageIds);
  const { selectedIds, isSelecting } = selection;
  const listExtraData = useMemo(() => ({ expandedIds, selectedIds }), [expandedIds, selectedIds]);
  const bulkInProgress = useRef(false);

  const toggleExpanded = (id: number) => {
    setExpandedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  useEffect(() => {
    loadMessages();
    const listener = DeviceEventEmitter.addListener('STATS_UPDATED', loadMessages);
    return () => listener.remove();
  }, []);

  const loadMessages = async () => {
    try {
      const msgs = await databaseService.getInboxMessages();
      console.log('Inbox loaded:', msgs.length, 'messages');
      setMessages(msgs);
    } catch (error) {
      console.error('Error loading inbox:', error);
    }
  };

  const handleMoveToQuarantine = async (msg: InboxMessage) => {
    Alert.alert(
      'Mover a Cuarentena',
      '¿Estás seguro? El mensaje se moverá a cuarentena para su análisis.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Mover',
          style: 'destructive',
          onPress: async () => {
            try {
              await moveInboxMessageToQuarantine(msg);

              // 3. Refresh UI
              loadMessages();
              DeviceEventEmitter.emit('STATS_UPDATED');
              Alert.alert('Éxito', 'Mensaje movido a cuarentena.');
            } catch (error) {
              Alert.alert('Error', 'No se pudo mover el mensaje.');
            }
          }
        }
      ]
    );
  };

  const selectedMessages = () => messages.filter(m => selectedIds.has(m.id));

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
              await databaseService.deleteInboxMessages(ids);
            } catch (error) {
              Alert.alert('Error', 'No se pudieron eliminar los mensajes.');
              return;
            }
            selection.clear();
            loadMessages();
            DeviceEventEmitter.emit('STATS_UPDATED');
          }),
        },
      ]
    );
  };

  const handleBulkMoveToQuarantine = () => {
    const targets = selectedMessages();
    if (targets.length === 0) return;
    Alert.alert(
      'Mover a Cuarentena',
      `¿Mover ${withCount(targets.length, 'mensaje', 'mensajes')} a cuarentena para su análisis?`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Mover',
          style: 'destructive',
          onPress: () => runExclusive(async () => {
            const failed = await runSequentially(targets, moveInboxMessageToQuarantine);
            const completed = targets.length - failed.length;
            if (failed.length === 0) {
              selection.clear();
            } else {
              selection.select(failed.map(m => m.id));
            }
            loadMessages();
            if (completed > 0) {
              DeviceEventEmitter.emit('STATS_UPDATED');
            }
            if (failed.length > 0) {
              Alert.alert(
                `${completed} de ${targets.length} completados`,
                'Los mensajes que no se pudieron mover siguen seleccionados.'
              );
            }
          }),
        },
      ]
    );
  };

  const renderItem = ({ item }: { item: InboxMessage }) => {
    const isSelected = selectedIds.has(item.id);
    return (
      <View style={[styles.card, isSelected && styles.cardSelected]}>
        <TouchableOpacity
          testID={`message-item-${item.id}`}
          activeOpacity={0.7}
          onPress={() => (isSelecting ? selection.toggle(item.id) : toggleExpanded(item.id))}
          onLongPress={() => selection.toggle(item.id)}
          accessibilityRole="button"
          accessibilityState={{ expanded: expandedIds.has(item.id), selected: isSelected }}
        >
          <View style={styles.header}>
            <View style={styles.senderRow}>
              {isSelecting && (
                <View style={[styles.checkbox, isSelected && styles.checkboxChecked]}>
                  {isSelected && <Text style={styles.checkmark}>✓</Text>}
                </View>
              )}
              <Text style={styles.sender}>{item.phone_number}</Text>
            </View>
            <Text style={styles.date}>{new Date(item.timestamp).toLocaleString('es-ES')}</Text>
          </View>
          <Text style={styles.content} numberOfLines={expandedIds.has(item.id) ? undefined : 3}>
            {item.message_content}
          </Text>
        </TouchableOpacity>
        {!isSelecting && (
          <View style={styles.actions}>
            <TouchableOpacity
              style={styles.quarantineButton}
              onPress={() => handleMoveToQuarantine(item)}
            >
              <Text style={styles.buttonText}>⚠️ Mover a Cuarentena</Text>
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
            { label: 'Eliminar', testID: 'selection-delete', onPress: handleBulkDelete, destructive: true },
            { label: 'A cuarentena', testID: 'selection-quarantine', onPress: handleBulkMoveToQuarantine },
          ]}
        />
      ) : (
        <View style={styles.screenHeader}>
          <Text style={styles.title}>Bandeja de Entrada</Text>
          <Text style={styles.subtitle}>Mensajes permitidos</Text>
        </View>
      )}

      {messages.length === 0 ? (
        <View style={styles.emptyContainer}>
          <Text style={styles.emptyText}>No hay mensajes en la bandeja.</Text>
        </View>
      ) : (
        <FlatList
          data={messages}
          renderItem={renderItem}
          extraData={listExtraData}
          keyExtractor={(item) => item.id.toString()}
          contentContainerStyle={styles.list}
          refreshing={false}
          onRefresh={loadMessages}
        />
      )}
    </View>
  );
};

const useStyles = createThemedStyles(c => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: c.background,
  },
  screenHeader: {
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
  subtitle: {
    fontSize: 14,
    color: c.textMuted,
    marginTop: 4,
  },
  list: {
    padding: 16,
  },
  card: {
    backgroundColor: c.surface,
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    shadowColor: c.shadow,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  cardSelected: {
    backgroundColor: c.infoBg,
    borderWidth: 1,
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
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  sender: {
    fontSize: 16,
    fontWeight: 'bold',
    color: c.text,
  },
  date: {
    fontSize: 12,
    color: c.textMuted,
  },
  content: {
    fontSize: 14,
    color: c.textSecondary,
    lineHeight: 20,
    marginBottom: 12,
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    borderTopWidth: 1,
    borderTopColor: c.border,
    paddingTop: 12,
  },
  quarantineButton: {
    backgroundColor: c.dangerBg,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: c.dangerBorder,
  },
  buttonText: {
    color: c.dangerText,
    fontSize: 12,
    fontWeight: '600',
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  emptyText: {
    color: c.textMuted,
    fontSize: 16,
  },
}));
