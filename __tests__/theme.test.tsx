import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { Appearance } from 'react-native';
import { ThemeProvider, useTheme } from '../src/theme/ThemeContext';
import { darkColors, lightColors, ThemeColors } from '../src/theme/colors';
import { databaseService } from '../src/services/DatabaseService';

let mockSystem: 'light' | 'dark' = 'light';
jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({
  __esModule: true,
  default: () => mockSystem,
}));
jest.mock('../src/services/DatabaseService', () => {
  const settings = new Map<string, string>();
  return {
    databaseService: {
      settings,
      setSetting: jest.fn(async (key: string, value: string) => { settings.set(key, value); }),
      getSetting: jest.fn(async (key: string, fallback: string) => settings.get(key) ?? fallback),
    },
  };
});

const settings = (databaseService as unknown as { settings: Map<string, string> }).settings;

describe('ThemeProvider', () => {
  let theme: ReturnType<typeof useTheme>;
  let setColorScheme: jest.SpyInstance;
  const Probe = () => {
    theme = useTheme();
    return null;
  };
  const mount = () => act(async () => {
    ReactTestRenderer.create(<ThemeProvider><Probe /></ThemeProvider>);
  });

  beforeEach(() => {
    settings.clear();
    mockSystem = 'light';
    setColorScheme = jest.spyOn(Appearance, 'setColorScheme').mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  it('follows the system theme by default', async () => {
    mockSystem = 'dark';
    await mount();
    await act(() => theme.loadStoredPreference());
    expect(theme.preference).toBe('system');
    expect(theme.colors).toBe(darkColors);
  });

  it('toggles day and night and restores the choice on the next start', async () => {
    await mount();
    expect(theme.colors).toBe(lightColors);
    await act(() => theme.toggleScheme());
    expect(theme.colors).toBe(darkColors);
    expect(setColorScheme).toHaveBeenLastCalledWith('dark');

    await mount();
    expect(theme.scheme).toBe('light');
    await act(() => theme.loadStoredPreference());
    expect(theme.scheme).toBe('dark');

    await act(() => theme.toggleScheme());
    expect(theme.scheme).toBe('light');
  });

  it('can go back to following the system', async () => {
    await mount();
    await act(() => theme.toggleScheme());
    await act(() => theme.setPreference('system'));
    expect(theme.scheme).toBe('light');
    expect(setColorScheme).toHaveBeenLastCalledWith(null);
    expect(settings.get('theme_preference')).toBe('system');
  });
});

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5]
    .map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe.each([['light', lightColors], ['dark', darkColors]] as const)('%s palette', (_name, colors) => {
  const pairs: [keyof ThemeColors, (keyof ThemeColors)[]][] = [
    ['text', ['background', 'surface', 'surfaceMuted', 'infoBg']],
    ['textSecondary', ['background', 'surface', 'neutralButton', 'dangerBg', 'infoBg']],
    ['textMuted', ['background', 'surface']],
    ['link', ['surface', 'dangerBg', 'infoBg']],
    ['onSolid', ['primary', 'success', 'danger', 'dangerDark', 'ai']],
    ['successText', ['successBg']],
    ['warningText', ['warningBg']],
    ['dangerText', ['surface', 'background', 'dangerBg', 'dangerBgStrong']],
  ];
  it.each(pairs.flatMap(([fg, bgs]) => bgs.map(bg => [fg, bg] as const)))('%s is readable on %s', (fg, bg) => {
    expect(contrast(colors[fg], colors[bg])).toBeGreaterThanOrEqual(4.5);
  });
});
