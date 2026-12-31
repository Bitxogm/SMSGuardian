import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { createThemedStyles } from '../theme/ThemeContext';

interface Props {
  title: string;
  description?: string;
}

/** Message shown in place of a list that has no items. */
export const EmptyState: React.FC<Props> = ({ title, description }) => {
  const styles = useStyles();
  return (
    <View style={styles.container} testID="empty-state">
      <Text style={styles.title}>{title}</Text>
      {description && <Text style={styles.description}>{description}</Text>}
    </View>
  );
};

const useStyles = createThemedStyles(c => StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
  },
  title: {
    fontSize: 16,
    fontWeight: 'bold',
    color: c.textSecondary,
    textAlign: 'center',
  },
  description: {
    fontSize: 14,
    color: c.textMuted,
    textAlign: 'center',
    marginTop: 8,
    lineHeight: 20,
  },
}));
