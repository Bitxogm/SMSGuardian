/** Semantic color tokens. Both palettes must define every token. */
export interface ThemeColors {
  background: string;
  surface: string;
  surfaceMuted: string;
  border: string;
  controlBorder: string;
  neutralButton: string;
  shadow: string;
  overlay: string;

  text: string;
  textSecondary: string;
  textMuted: string;
  /** Text on top of any solid button color. */
  onSolid: string;
  link: string;

  primary: string;
  primaryDisabled: string;
  success: string;
  danger: string;
  dangerDark: string;
  ai: string;

  infoBg: string;
  infoBorder: string;
  infoBorderStrong: string;
  successBg: string;
  successBorder: string;
  successText: string;
  warningBg: string;
  warningBorder: string;
  warningText: string;
  dangerBg: string;
  dangerBgStrong: string;
  dangerBorder: string;
  dangerBorderStrong: string;
  dangerText: string;
}

export const lightColors: ThemeColors = {
  background: '#F3F4F6',
  surface: '#FFFFFF',
  surfaceMuted: '#F9FAFB',
  border: '#E5E7EB',
  controlBorder: '#9CA3AF',
  neutralButton: '#E5E7EB',
  shadow: '#000000',
  overlay: 'rgba(0, 0, 0, 0.5)',

  text: '#111827',
  textSecondary: '#374151',
  textMuted: '#5B6370',
  onSolid: '#FFFFFF',
  link: '#2563EB',

  primary: '#2563EB',
  primaryDisabled: '#93C5FD',
  success: '#047857',
  danger: '#DC2626',
  dangerDark: '#7C2D12',
  ai: '#7C3AED',

  infoBg: '#EFF6FF',
  infoBorder: '#BFDBFE',
  infoBorderStrong: '#2563EB',
  successBg: '#ECFDF5',
  successBorder: '#BBF7D0',
  successText: '#047857',
  warningBg: '#FEF3C7',
  warningBorder: '#FCD34D',
  warningText: '#92400E',
  dangerBg: '#FEF2F2',
  dangerBgStrong: '#FEE2E2',
  dangerBorder: '#FECACA',
  dangerBorderStrong: '#FCA5A5',
  dangerText: '#B91C1C',
};

export const darkColors: ThemeColors = {
  background: '#111827',
  surface: '#1F2937',
  surfaceMuted: '#18212F',
  border: '#374151',
  controlBorder: '#9CA3AF',
  neutralButton: '#374151',
  shadow: '#000000',
  overlay: 'rgba(0, 0, 0, 0.7)',

  text: '#F9FAFB',
  textSecondary: '#D1D5DB',
  textMuted: '#9CA3AF',
  onSolid: '#FFFFFF',
  link: '#93C5FD',

  primary: '#2563EB',
  primaryDisabled: '#1E3A8A',
  success: '#047857',
  danger: '#DC2626',
  dangerDark: '#7C2D12',
  ai: '#7C3AED',

  infoBg: '#1E2F4D',
  infoBorder: '#1E40AF',
  infoBorderStrong: '#60A5FA',
  successBg: '#0F2E24',
  successBorder: '#065F46',
  successText: '#6EE7B7',
  warningBg: '#3A2A10',
  warningBorder: '#92400E',
  warningText: '#FCD34D',
  dangerBg: '#3B1D22',
  dangerBgStrong: '#4C1D24',
  dangerBorder: '#7F1D1D',
  dangerBorderStrong: '#B91C1C',
  dangerText: '#FCA5A5',
};
