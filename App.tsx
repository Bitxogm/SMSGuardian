import React, { useEffect, useState } from 'react';
import { StatusBar, Text, View, StyleSheet } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import AppNavigator from './src/navigation/AppNavigator';
import { databaseService } from './src/services/DatabaseService';
import { SMSInterceptorService } from './src/services/SMSInterceptorService';
import { ContactsService } from './src/services/ContactsService';
import { createThemedStyles, ThemeProvider, useTheme } from './src/theme/ThemeContext';

const AppContent: React.FC = () => {
  const { scheme, colors, loadStoredPreference } = useTheme();
  const styles = useStyles();
  const [isInitialized, setIsInitialized] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);

  useEffect(() => {
    const initializeApp = async () => {
      try {
        console.log('Initialize App...');
        await databaseService.initialize();
        await loadStoredPreference();
        // Safe to initialize now as it is a stub
        await ContactsService.initialize();
        console.log('ContactsService Initialized');
        await SMSInterceptorService.initialize();
        setIsInitialized(true);
      } catch (error) {
        console.error('Failed to initialize:', error);
        setInitError(error instanceof Error ? error.message : 'Unknown error');
      }
    };

    initializeApp();
  }, [loadStoredPreference]);

  if (initError) {
    return (
      <SafeAreaProvider>
        <SafeAreaView style={styles.container}>
          <View style={styles.errorContainer}>
            <Text style={styles.errorTitle}>Error de Inicialización</Text>
            <Text style={styles.errorText}>{initError}</Text>
          </View>
        </SafeAreaView>
      </SafeAreaProvider>
    );
  }

  if (!isInitialized) {
    return (
      <SafeAreaProvider>
        <SafeAreaView style={styles.container}>
          <View style={styles.loadingContainer}>
            <Text style={styles.loadingText}>Inicializando SMS Guardian...</Text>
          </View>
        </SafeAreaView>
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <View style={styles.container}>
        <StatusBar
          barStyle={scheme === 'dark' ? 'light-content' : 'dark-content'}
          backgroundColor={colors.surface}
        />
        <AppNavigator />
      </View>
    </SafeAreaProvider>
  );
};

const App: React.FC = () => (
  <ThemeProvider>
    <AppContent />
  </ThemeProvider>
);

const useStyles = createThemedStyles(c => StyleSheet.create({
  container: {
    flex: 1,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: c.background,
  },
  loadingText: {
    fontSize: 18,
    color: c.textMuted,
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: c.dangerBg,
    padding: 20,
  },
  errorTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: c.dangerText,
    marginBottom: 10,
  },
  errorText: {
    fontSize: 16,
    color: c.dangerText,
    textAlign: 'center',
  },
}));

export default App;
