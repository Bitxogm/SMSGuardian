import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';

export interface SelectionAction {
  label: string;
  testID: string;
  onPress: () => void;
  destructive?: boolean;
}

interface Props {
  count: number;
  allSelected: boolean;
  onExit: () => void;
  onToggleAll: () => void;
  actions: SelectionAction[];
  disabled?: boolean;
}

/** Top bar shown while a list is in multi-select mode. */
export const SelectionBar: React.FC<Props> = ({ count, allSelected, onExit, onToggleAll, actions, disabled }) => (
  <View style={styles.bar} testID="selection-bar">
    <View style={styles.row}>
      <TouchableOpacity
        testID="selection-exit"
        onPress={onExit}
        style={styles.exitButton}
        accessibilityRole="button"
        accessibilityLabel="Salir de la selección"
      >
        <Text style={styles.exitText}>✕</Text>
      </TouchableOpacity>
      <Text style={styles.count} testID="selection-count">{`${count} seleccionados`}</Text>
      <TouchableOpacity testID="selection-all" onPress={onToggleAll} accessibilityRole="button" disabled={disabled}>
        <Text style={styles.toggleAllText}>{allSelected ? 'Quitar selección' : 'Seleccionar todo'}</Text>
      </TouchableOpacity>
    </View>
    <View style={styles.actions}>
      {actions.map(action => (
        <TouchableOpacity
          key={action.testID}
          testID={action.testID}
          onPress={action.onPress}
          disabled={disabled}
          accessibilityRole="button"
          style={[styles.actionButton, action.destructive ? styles.actionDestructive : styles.actionDefault]}
        >
          <Text style={[styles.actionText, action.destructive ? styles.actionTextDestructive : styles.actionTextDefault]}>
            {action.label}
          </Text>
        </TouchableOpacity>
      ))}
    </View>
  </View>
);

const styles = StyleSheet.create({
  bar: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#EFF6FF',
    borderBottomWidth: 1,
    borderBottomColor: '#BFDBFE',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  exitButton: {
    paddingRight: 12,
    paddingVertical: 4,
  },
  exitText: {
    fontSize: 20,
    color: '#1F2937',
  },
  count: {
    flex: 1,
    fontSize: 18,
    fontWeight: 'bold',
    color: '#111827',
  },
  toggleAllText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#2563EB',
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: 12,
  },
  actionButton: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 6,
    borderWidth: 1,
    marginLeft: 8,
  },
  actionDefault: {
    backgroundColor: '#FFFFFF',
    borderColor: '#BFDBFE',
  },
  actionDestructive: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
  },
  actionText: {
    fontSize: 13,
    fontWeight: '600',
  },
  actionTextDefault: {
    color: '#1D4ED8',
  },
  actionTextDestructive: {
    color: '#DC2626',
  },
});
