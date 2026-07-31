// Central theme. The default palette is LIGHT — the same values the app has
// always shipped with, so existing screens keep looking identical.
//
// A dark palette is provided as a drop-in replacement. `applyThemeMode()` is
// called ONCE at app boot (before any StyleSheet.create() references
// `theme.colors`) — it mutates `theme.colors` in place so downstream modules
// see the correct palette when they evaluate their styles.
//
// Changing themes at runtime requires a JS reload (see MoreScreen's toggle)
// because RN's StyleSheet.create() captures colour values at creation time.

export type ThemeMode = 'light' | 'dark';

export const LIGHT_COLORS = {
  surface: '#FFFFFF',
  onSurface: '#0F172A',
  surfaceSecondary: '#F5F7FA',
  onSurfaceSecondary: '#334155',
  surfaceTertiary: '#EEF1F5',
  onSurfaceTertiary: '#475569',
  surfaceInverse: '#0F172A',
  onSurfaceInverse: '#FFFFFF',
  brand: '#2F5233',
  brandPrimary: '#2F5233',
  brandPrimaryDark: '#1E3620',
  onBrandPrimary: '#FFFFFF',
  brandSecondary: '#94B49F',
  onBrandSecondary: '#0F172A',
  brandTertiary: '#E4EDE7',
  onBrandTertiary: '#2F5233',
  accent: '#F59E0B',
  accentSoft: '#FEF3C7',
  success: '#059669',
  successSoft: '#D1FAE5',
  warning: '#D97706',
  warningSoft: '#FEF3C7',
  error: '#DC2626',
  errorSoft: '#FEE2E2',
  info: '#475569',
  infoSoft: '#E0E7FF',
  border: '#E5E7EB',
  borderStrong: '#CBD5E1',
  divider: '#F1F5F9',
  muted: '#64748B',
  // Chart palette
  chart1: '#2F5233',
  chart2: '#94B49F',
  chart3: '#F59E0B',
  chart4: '#0EA5E9',
  chart5: '#DC2626',
} as const;

// Dark palette — tuned to match the existing HR section (#0B1220/#0F172A) so
// the app reads as one product.
export const DARK_COLORS: typeof LIGHT_COLORS = {
  surface: '#0F172A',
  onSurface: '#F8FAFC',
  surfaceSecondary: '#1E293B',
  onSurfaceSecondary: '#E2E8F0',
  surfaceTertiary: '#111827',
  onSurfaceTertiary: '#CBD5E1',
  surfaceInverse: '#F8FAFC',
  onSurfaceInverse: '#0F172A',
  brand: '#94B49F',
  brandPrimary: '#94B49F',
  brandPrimaryDark: '#5F8871',
  onBrandPrimary: '#0F172A',
  brandSecondary: '#2F5233',
  onBrandSecondary: '#F8FAFC',
  brandTertiary: 'rgba(148,180,159,0.18)',
  onBrandTertiary: '#94B49F',
  accent: '#F59E0B',
  accentSoft: 'rgba(245,158,11,0.18)',
  success: '#34D399',
  successSoft: 'rgba(52,211,153,0.16)',
  warning: '#FBBF24',
  warningSoft: 'rgba(251,191,36,0.16)',
  error: '#F87171',
  errorSoft: 'rgba(248,113,113,0.16)',
  info: '#94A3B8',
  infoSoft: 'rgba(148,163,184,0.16)',
  border: '#334155',
  borderStrong: '#475569',
  divider: '#1F2A44',
  muted: '#94A3B8',
  chart1: '#94B49F',
  chart2: '#6BAA82',
  chart3: '#FBBF24',
  chart4: '#38BDF8',
  chart5: '#F87171',
};

// The exported `theme.colors` object is mutated in place by `applyThemeMode`
// before the first StyleSheet.create() runs. Keeping the reference stable
// means legacy screens that do `import { theme }` don't need to change.
const initialColors = { ...LIGHT_COLORS } as Record<string, string>;

export const theme = {
  colors: initialColors,
  spacing: {
    xs: 4,
    sm: 8,
    md: 12,
    lg: 16,
    xl: 24,
    xxl: 32,
    xxxl: 48,
  },
  radius: {
    sm: 6,
    md: 12,
    lg: 20,
    xl: 24,
    pill: 999,
  },
  font: {
    sm: 12,
    base: 14,
    lg: 16,
    xl: 20,
    xxl: 24,
    xxxl: 32,
  },
  shadow: {
    sm: {
      shadowColor: '#0F172A',
      shadowOpacity: 0.05,
      shadowRadius: 4,
      shadowOffset: { width: 0, height: 2 },
      elevation: 2,
    },
    md: {
      shadowColor: '#0F172A',
      shadowOpacity: 0.08,
      shadowRadius: 12,
      shadowOffset: { width: 0, height: 4 },
      elevation: 4,
    },
  },
  mode: 'light' as ThemeMode,
};

export function applyThemeMode(mode: ThemeMode) {
  const source = mode === 'dark' ? DARK_COLORS : LIGHT_COLORS;
  // Mutate the existing object in place — do not replace the reference.
  for (const key of Object.keys(theme.colors)) delete theme.colors[key];
  Object.assign(theme.colors, source);
  theme.mode = mode;
}

export const THEME_MODE_KEY = 'app_theme_mode';

export const ROLE_LABEL: Record<string, string> = {
  super_admin: 'Super Admin',
  admin: 'Admin',
  sales_manager: 'Sales Manager',
  salesman: 'Salesman',
};
