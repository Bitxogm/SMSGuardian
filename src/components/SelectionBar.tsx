import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { withCount } from '../utils/labels';
import { createThemedStyles } from '../theme/ThemeContext';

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
export const SelectionBar: React.FC<Props> = ({ count, allSelected, onExit, onToggleAll, actions, disabled }) => {
  const styles = useStyles();
  return (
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
        <Text style={styles.count} testID="selection-count">{withCount(count, 'seleccionado', 'seleccionados')}</Text>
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
};

const useStyles = createThemedStyles(c => StyleSheet.create({
  bar: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: c.infoBg,
    borderBottomWidth: 1,
    borderBottomColor: c.infoBorder,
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
    color: c.text,
  },
  count: {
    flex: 1,
    fontSize: 18,
    fontWeight: 'bold',
    color: c.text,
  },
  toggleAllText: {
    fontSize: 14,
    fontWeight: '600',
    color: c.link,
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
    backgroundColor: c.surface,
    borderColor: c.infoBorder,
  },
  actionDestructive: {
    backgroundColor: c.dangerBg,
    borderColor: c.dangerBorder,
  },
  actionText: {
    fontSize: 13,
    fontWeight: '600',
  },
  actionTextDefault: {
    color: c.link,
  },
  actionTextDestructive: {
    color: c.dangerText,
  },
}));
