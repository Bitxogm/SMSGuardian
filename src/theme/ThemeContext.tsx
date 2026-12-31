import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { Appearance, useColorScheme } from 'react-native';
import { databaseService } from '../services/DatabaseService';
import { darkColors, lightColors, ThemeColors } from './colors';

export type ThemeScheme = 'light' | 'dark';
export type ThemePreference = ThemeScheme | 'system';

const SETTING_KEY = 'theme_preference';

interface ThemeContextValue {
  scheme: ThemeScheme;
  colors: ThemeColors;
  preference: ThemePreference;
  setPreference: (preference: ThemePreference) => Promise<void>;
  /** Switches between day and night and keeps that choice across restarts. */
  toggleScheme: () => Promise<void>;
  /** Applies the stored choice. Call it once the database is ready. */
  loadStoredPreference: () => Promise<void>;
}

const noop = async () => {};

const ThemeContext = createContext<ThemeContextValue>({
  scheme: 'light',
  colors: lightColors,
  preference: 'system',
  setPreference: noop,
  toggleScheme: noop,
  loadStoredPreference: noop,
});

export const useTheme = (): ThemeContextValue => useContext(ThemeContext);

/** Follows the system theme until the user picks day or night. */
export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const systemScheme = useColorScheme();
  const [preference, setPreferenceState] = useState<ThemePreference>('system');
  const scheme: ThemeScheme = preference === 'system' ? (systemScheme === 'dark' ? 'dark' : 'light') : preference;

  const applyPreference = useCallback((next: ThemePreference) => {
    setPreferenceState(next);
    // Keeps native UI (alerts, keyboard, default input colors) on the same theme as the app
    Appearance.setColorScheme(next === 'system' ? null : next);
  }, []);

  const setPreference = useCallback(async (next: ThemePreference) => {
    applyPreference(next);
    await databaseService.setSetting(SETTING_KEY, next);
  }, [applyPreference]);

  const toggleScheme = useCallback(
    () => setPreference(scheme === 'dark' ? 'light' : 'dark'),
    [scheme, setPreference]
  );

  const loadStoredPreference = useCallback(async () => {
    const stored = await databaseService.getSetting(SETTING_KEY, 'system');
    if (stored === 'light' || stored === 'dark') applyPreference(stored);
  }, [applyPreference]);

  const value = useMemo(
    () => ({
      scheme,
      colors: scheme === 'dark' ? darkColors : lightColors,
      preference,
      setPreference,
      toggleScheme,
      loadStoredPreference,
    }),
    [scheme, preference, setPreference, toggleScheme, loadStoredPreference]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

/** Builds a `useStyles` hook whose stylesheet is created once per palette. */
export const createThemedStyles = <T,>(factory: (colors: ThemeColors) => T): (() => T) => {
  const cache = new Map<ThemeColors, T>();
  return () => {
    const { colors } = useTheme();
    let styles = cache.get(colors);
    if (!styles) {
      styles = factory(colors);
      cache.set(colors, styles);
    }
    return styles;
  };
};
