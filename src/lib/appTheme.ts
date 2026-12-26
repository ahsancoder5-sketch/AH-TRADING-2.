export type AppThemeMode = 'dark' | 'light';

export type BuiltInUserThemeId =
  | 'dark'
  | 'light'
  | 'black'
  | 'pink'
  | 'blue'
  | 'green'
  | 'purple';

export interface AppThemeTokens {
  bgPrimary: string;
  bgSecondary: string;
  bgSidebar: string;
  bgHeader: string;
  bgCard: string;
  bgInput: string;
  borderColor: string;
  accentPrimary: string;
  accentSecondary: string;
  textPrimary: string;
  textSecondary: string;
  headingColor: string;
  buttonPrimaryBg: string;
  buttonPrimaryText: string;
  successColor: string;
  warningColor: string;
  errorColor: string;
}

export interface UserAppThemePreset {
  id: string;
  name: string;
  isDark: boolean;
  isCustom?: boolean;
  tokens: AppThemeTokens;
}

export const APP_THEME_STORAGE_KEY = 'ah_trading_theme_mode_v1';
export const USER_APP_THEME_ID_KEY = 'ah_user_app_theme_id_v1';
export const USER_CUSTOM_THEMES_KEY = 'ah_user_custom_themes_v1';
export const APP_THEME_CHANGE_EVENT = 'ah-trading-theme-mode-change';

const HEX_RE = /^#[0-9A-Fa-f]{6}$/;

function parseHex(hex: string): [number, number, number] {
  const clean = HEX_RE.test(hex.trim()) ? hex.trim().slice(1) : '050505';
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

/** WCAG 2.1 relative luminance (0 = pure black, 1 = pure white). */
export function getRelativeLuminance(hex: string): number {
  const [r, g, b] = parseHex(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2.1 contrast ratio between two hex colors (1 to 21). */
export function getContrastRatio(hexA: string, hexB: string): number {
  const l1 = getRelativeLuminance(hexA);
  const l2 = getRelativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/** Automatically picks readable foreground text color for any background HEX. */
export function getAutoContrastText(bgHex: string, darkText = '#111827', lightText = '#F8FAFC'): string {
  const darkRatio = getContrastRatio(bgHex, darkText);
  const lightRatio = getContrastRatio(bgHex, lightText);
  return lightRatio >= darkRatio ? lightText : darkText;
}

export function isDarkBackground(bgHex: string): boolean {
  return getRelativeLuminance(bgHex) < 0.35;
}

export const BUILT_IN_USER_THEMES: Record<BuiltInUserThemeId, UserAppThemePreset> = {
  dark: {
    id: 'dark',
    name: 'Dark (Gold Default)',
    isDark: true,
    tokens: {
      bgPrimary: '#050505',
      bgSecondary: '#0D0D0D',
      bgSidebar: '#0A0A0C',
      bgHeader: '#0B0B0D',
      bgCard: '#111111',
      bgInput: '#050505',
      borderColor: '#302719',
      accentPrimary: '#D4AF37',
      accentSecondary: '#F5D76E',
      textPrimary: '#F5F5F5',
      textSecondary: '#A6A6A6',
      headingColor: '#F5D76E',
      buttonPrimaryBg: '#D4AF37',
      buttonPrimaryText: '#050505',
      successColor: '#00D68F',
      warningColor: '#F59E0B',
      errorColor: '#FF4D5A',
    },
  },
  black: {
    id: 'black',
    name: 'Black (Pure OLED)',
    isDark: true,
    tokens: {
      bgPrimary: '#000000',
      bgSecondary: '#050505',
      bgSidebar: '#030303',
      bgHeader: '#050505',
      bgCard: '#0A0A0A',
      bgInput: '#000000',
      borderColor: '#262626',
      accentPrimary: '#FFFFFF',
      accentSecondary: '#D4AF37',
      textPrimary: '#FAFAFA',
      textSecondary: '#A1A1AA',
      headingColor: '#FFFFFF',
      buttonPrimaryBg: '#FFFFFF',
      buttonPrimaryText: '#000000',
      successColor: '#00D68F',
      warningColor: '#FBBF24',
      errorColor: '#FF4D5A',
    },
  },
  light: {
    id: 'light',
    name: 'Light (Clean Studio)',
    isDark: false,
    tokens: {
      bgPrimary: '#F5F6F8',
      bgSecondary: '#FFFFFF',
      bgSidebar: '#FFFFFF',
      bgHeader: '#FFFFFF',
      bgCard: '#FFFFFF',
      bgInput: '#F9FAFB',
      borderColor: '#D6D9E0',
      accentPrimary: '#B8860B',
      accentSecondary: '#926800',
      textPrimary: '#111827',
      textSecondary: '#4B5563',
      headingColor: '#111827',
      buttonPrimaryBg: '#111827',
      buttonPrimaryText: '#FFFFFF',
      successColor: '#059669',
      warningColor: '#D97706',
      errorColor: '#DC2626',
    },
  },
  pink: {
    id: 'pink',
    name: 'Pink (Rose Quartz)',
    isDark: false,
    tokens: {
      bgPrimary: '#FFF1F5',
      bgSecondary: '#FFFFFF',
      bgSidebar: '#FFE4EC',
      bgHeader: '#FFF5F7',
      bgCard: '#FFFFFF',
      bgInput: '#FFF8FA',
      borderColor: '#F9A8D4',
      accentPrimary: '#BE185D',
      accentSecondary: '#9D174D',
      textPrimary: '#3B0A22',
      textSecondary: '#831843',
      headingColor: '#831843',
      buttonPrimaryBg: '#BE185D',
      buttonPrimaryText: '#FFFFFF',
      successColor: '#059669',
      warningColor: '#D97706',
      errorColor: '#E11D48',
    },
  },
  blue: {
    id: 'blue',
    name: 'Blue (Royal Sapphire)',
    isDark: true,
    tokens: {
      bgPrimary: '#060C1A',
      bgSecondary: '#0C152B',
      bgSidebar: '#091124',
      bgHeader: '#0B1326',
      bgCard: '#101B36',
      bgInput: '#070E1F',
      borderColor: '#1E3A5F',
      accentPrimary: '#38BDF8',
      accentSecondary: '#60A5FA',
      textPrimary: '#F0F9FF',
      textSecondary: '#94A3B8',
      headingColor: '#7DD3FC',
      buttonPrimaryBg: '#0369A1',
      buttonPrimaryText: '#FFFFFF',
      successColor: '#00D68F',
      warningColor: '#FBBF24',
      errorColor: '#FF4D5A',
    },
  },
  green: {
    id: 'green',
    name: 'Green (Emerald Desk)',
    isDark: true,
    tokens: {
      bgPrimary: '#04110D',
      bgSecondary: '#071B15',
      bgSidebar: '#051510',
      bgHeader: '#061913',
      bgCard: '#0B241C',
      bgInput: '#04120E',
      borderColor: '#164E3D',
      accentPrimary: '#10B981',
      accentSecondary: '#34D399',
      textPrimary: '#ECFDF5',
      textSecondary: '#99B8AD',
      headingColor: '#6EE7B7',
      buttonPrimaryBg: '#10B981',
      buttonPrimaryText: '#042F2E',
      successColor: '#00D68F',
      warningColor: '#FBBF24',
      errorColor: '#FF4D5A',
    },
  },
  purple: {
    id: 'purple',
    name: 'Purple (Imperial Amethyst)',
    isDark: true,
    tokens: {
      bgPrimary: '#0C0717',
      bgSecondary: '#140C26',
      bgSidebar: '#10091E',
      bgHeader: '#130B24',
      bgCard: '#1C1233',
      bgInput: '#0D0819',
      borderColor: '#3B2667',
      accentPrimary: '#A855F7',
      accentSecondary: '#C084FC',
      textPrimary: '#FAF5FF',
      textSecondary: '#B3A4C8',
      headingColor: '#D8B4FE',
      buttonPrimaryBg: '#9333EA',
      buttonPrimaryText: '#FFFFFF',
      successColor: '#00D68F',
      warningColor: '#FBBF24',
      errorColor: '#FF4D5A',
    },
  },
};

export function loadAppThemeMode(): AppThemeMode {
  try {
    const raw = localStorage.getItem(APP_THEME_STORAGE_KEY);
    return raw === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export function loadSavedCustomThemes(): UserAppThemePreset[] {
  try {
    const raw = localStorage.getItem(USER_CUSTOM_THEMES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomThemesLocal(themes: UserAppThemePreset[]): void {
  try {
    localStorage.setItem(USER_CUSTOM_THEMES_KEY, JSON.stringify(themes.slice(0, 16)));
  } catch {
    // ignore storage quota errors
  }
}

export function loadActiveUserThemeId(): string {
  try {
    return localStorage.getItem(USER_APP_THEME_ID_KEY) || loadAppThemeMode();
  } catch {
    return 'dark';
  }
}

export function resolveUserThemeById(
  themeId: string,
  customThemes: UserAppThemePreset[] = loadSavedCustomThemes()
): UserAppThemePreset {
  if (themeId in BUILT_IN_USER_THEMES) {
    return BUILT_IN_USER_THEMES[themeId as BuiltInUserThemeId];
  }
  const found = customThemes.find((t) => t.id === themeId);
  if (found) return found;
  return BUILT_IN_USER_THEMES.dark;
}

/**
 * Applies CSS variables globally across both User Terminal and Admin Panel
 * so the selected app theme automatically stays synchronized everywhere.
 */
export function applyUserAppTheme(theme: UserAppThemePreset, save = true): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const mode: AppThemeMode = theme.isDark ? 'dark' : 'light';
  const tk = theme.tokens;

  root.setAttribute('data-theme', mode);
  root.setAttribute('data-user-theme', theme.id);
  root.classList.toggle('dark', mode === 'dark');
  root.classList.toggle('light', mode === 'light');

  // Auto-ensure readable foreground colors
  const safeText = getContrastRatio(tk.bgPrimary, tk.textPrimary) >= 4.0
    ? tk.textPrimary
    : getAutoContrastText(tk.bgPrimary);
  const safeBtnText = getContrastRatio(tk.buttonPrimaryBg, tk.buttonPrimaryText) >= 4.0
    ? tk.buttonPrimaryText
    : getAutoContrastText(tk.buttonPrimaryBg);

  root.style.setProperty('--ah-bg-primary', tk.bgPrimary);
  root.style.setProperty('--ah-bg-secondary', tk.bgSecondary);
  root.style.setProperty('--ah-bg-sidebar', tk.bgSidebar);
  root.style.setProperty('--ah-bg-header', tk.bgHeader);
  root.style.setProperty('--ah-bg-card', tk.bgCard);
  root.style.setProperty('--ah-bg-input', tk.bgInput);
  root.style.setProperty('--ah-border', tk.borderColor);
  root.style.setProperty('--ah-accent', tk.accentPrimary);
  root.style.setProperty('--ah-accent-2', tk.accentSecondary);
  root.style.setProperty('--ah-text', safeText);
  root.style.setProperty('--ah-text-muted', tk.textSecondary);
  root.style.setProperty('--ah-heading', tk.headingColor);
  root.style.setProperty('--ah-btn-bg', tk.buttonPrimaryBg);
  root.style.setProperty('--ah-btn-text', safeBtnText);
  root.style.setProperty('--ah-success', tk.successColor);
  root.style.setProperty('--ah-warning', tk.warningColor);
  root.style.setProperty('--ah-error', tk.errorColor);

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute('content', tk.bgHeader);

  if (save) {
    try {
      localStorage.setItem(APP_THEME_STORAGE_KEY, mode);
      localStorage.setItem(USER_APP_THEME_ID_KEY, theme.id);
    } catch {
      // ignore
    }
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<AppThemeMode>(APP_THEME_CHANGE_EVENT, { detail: mode }));
    window.dispatchEvent(new CustomEvent<UserAppThemePreset>('ah-user-theme-applied', { detail: theme }));
  }
}

export function applyAppThemeMode(mode: AppThemeMode): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-theme', mode);
  root.setAttribute('data-user-theme', mode);
  if (mode === 'dark') {
    root.classList.add('dark');
    root.classList.remove('light');
  } else {
    root.classList.remove('dark');
    root.classList.add('light');
  }

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', mode === 'light' ? '#F3F4F6' : '#080808');
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<AppThemeMode>(APP_THEME_CHANGE_EVENT, { detail: mode }));
  }
}

export function saveAppThemeMode(mode: AppThemeMode): void {
  try {
    localStorage.setItem(APP_THEME_STORAGE_KEY, mode);
    localStorage.setItem(USER_APP_THEME_ID_KEY, mode);
  } catch {
    // Ignore storage quota errors
  }
  applyUserAppTheme(BUILT_IN_USER_THEMES[mode], false);
}
