import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
} from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { databaseService } from '../services/DatabaseService';
import { EmptyState } from '../components/EmptyState';
import { reasonLabel, threatLevelLabel } from '../utils/labels';
import { createThemedStyles, useTheme } from '../theme/ThemeContext';

interface BlockedSMS {
  id: number;
  phone_number: string;
  message_content: string;
  block_reason: string;
  threat_level: string;
  timestamp: number;
}

export const BlockedSMSScreen: React.FC = () => {
  const [blockedMessages, setBlockedMessages] = useState<BlockedSMS[]>([]);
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

  const formatDate = (timestamp: number): string => {
    return new Date(timestamp).toLocaleString('es-ES');
  };

  const renderBlockedMessage = ({ item }: { item: BlockedSMS }) => (
    <View style={styles.messageCard}>
      <View style={styles.messageHeader}>
        <Text style={styles.phoneNumber}>{item.phone_number}</Text>
        <Text style={styles.timestamp}>{formatDate(item.timestamp)}</Text>
      </View>
      
      <Text style={styles.messageContent} numberOfLines={3}>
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
    </View>
  );

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>SMS Bloqueados</Text>
        <TouchableOpacity onPress={loadBlockedMessages}>
          <Text style={styles.refreshButton}>Actualizar</Text>
        </TouchableOpacity>
      </View>

      <FlatList
        data={blockedMessages}
        renderItem={renderBlockedMessage}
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
