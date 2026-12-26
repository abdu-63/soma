import type { TextStyle, ViewStyle } from 'react-native';

/**
 * Design tokens Soma — direction « sombre monochrome » (fond noir, surfaces grises
 * très sombres, accent blanc, danger rouge sourd), avec une palette claire monochrome.
 * Un seul fichier fait foi : palettes clair/sombre, surcharges contraste élevé,
 * typographie, espacements, rayons, ombres, mouvements et cibles tactiles.
 */

export type ColorScheme = 'light' | 'dark';

export interface ThemeColors {
  bg: string;
  bgTop: string;
  surface: string;
  surface2: string;
  glass: string;
  text: string;
  text2: string;
  text3: string;
  line: string;
  lineStrong: string;
  accent: string;
  accentStrong: string;
  accentFill: string;
  accentFillHover: string;
  accentInk: string;
  accentSoft: string;
  accentGlow: string;
  accentContrast: string;
  success: string;
  successSoft: string;
  danger: string;
  dangerSoft: string;
  media: string;
  mediaLine: string;
  segBg: string;
  segPill: string;
  tabBg: string;
  tabBorder: string;
  tabPill: string;
  heroA: string;
  heroB: string;
  heroText: string;
  heroTextMuted: string;
  heroEyebrow: string;
  heroAccent: string;
  heroBorder: string;
  heroButton: string;
  heroButtonInk: string;
  switchOn: string;
  switchOff: string;
  sheetEdge: string;
  scrim: string;
}

export const LIGHT_COLORS: ThemeColors = {
  bg: '#FFFFFF',
  bgTop: '#FFFFFF',
  surface: '#F4F4F6',
  surface2: '#E8E8EB',
  glass: 'rgba(250, 250, 252, 0.82)',
  text: '#0A0A0B',
  text2: '#4F4F55',
  text3: '#5F5F65',
  line: 'rgba(10, 10, 11, 0.08)',
  lineStrong: 'rgba(10, 10, 11, 0.18)',
  accent: '#111113',
  accentStrong: '#111113',
  accentFill: '#111113',
  accentFillHover: '#000000',
  accentInk: '#111113',
  accentSoft: '#E8E8EB',
  accentGlow: 'rgba(17, 17, 19, 0.08)',
  accentContrast: '#FFFFFF',
  success: '#111113',
  successSoft: '#E8E8EB',
  danger: '#B3261C',
  dangerSoft: '#F7E4E2',
  media: '#FFFFFF',
  mediaLine: 'rgba(10, 10, 11, 0.08)',
  segBg: '#E8E8EB',
  segPill: '#111113',
  tabBg: 'rgba(250, 250, 252, 0.82)',
  tabBorder: 'rgba(10, 10, 11, 0.10)',
  tabPill: 'rgba(10, 10, 11, 0.08)',
  heroA: '#111113',
  heroB: '#1D1D21',
  heroText: '#FFFFFF',
  heroTextMuted: 'rgba(255, 255, 255, 0.68)',
  heroEyebrow: '#B4B4BA',
  heroAccent: '#FFFFFF',
  heroBorder: 'rgba(255, 255, 255, 0.1)',
  heroButton: '#FFFFFF',
  heroButtonInk: '#0A0A0B',
  switchOn: '#111113',
  switchOff: '#C7C7CC',
  sheetEdge: 'rgba(10, 10, 11, 0.10)',
  scrim: 'rgba(0, 0, 0, 0.45)',
};

export const DARK_COLORS: ThemeColors = {
  bg: '#000000',
  bgTop: '#000000',
  surface: '#151517',
  surface2: '#222225',
  glass: 'rgba(20, 20, 22, 0.82)',
  text: '#FFFFFF',
  text2: '#B4B4BA',
  text3: '#98989F',
  line: 'rgba(255, 255, 255, 0.10)',
  lineStrong: 'rgba(255, 255, 255, 0.34)',
  accent: '#FFFFFF',
  accentStrong: '#FFFFFF',
  accentFill: '#FFFFFF',
  accentFillHover: '#E6E6E8',
  accentInk: '#FFFFFF',
  accentSoft: '#26262A',
  accentGlow: 'rgba(255, 255, 255, 0.10)',
  accentContrast: '#0A0A0B',
  success: '#FFFFFF',
  successSoft: '#26262A',
  danger: '#FF6B6B',
  dangerSoft: '#3A2224',
  media: '#EFEFEF',
  mediaLine: 'rgba(0, 0, 0, 0.12)',
  segBg: '#1D1D20',
  segPill: '#FFFFFF',
  tabBg: 'rgba(18, 18, 20, 0.88)',
  tabBorder: 'rgba(255, 255, 255, 0.10)',
  tabPill: 'rgba(255, 255, 255, 0.14)',
  heroA: '#111113',
  heroB: '#1D1D21',
  heroText: '#FFFFFF',
  heroTextMuted: 'rgba(255, 255, 255, 0.68)',
  heroEyebrow: '#B4B4BA',
  heroAccent: '#FFFFFF',
  heroBorder: 'rgba(255, 255, 255, 0.1)',
  heroButton: '#FFFFFF',
  heroButtonInk: '#0A0A0B',
  switchOn: '#FFFFFF',
  switchOff: '#3A3A3F',
  sheetEdge: 'rgba(255, 255, 255, 0.10)',
  scrim: 'rgba(0, 0, 0, 0.72)',
};

/**
 * Équivalent natif de `@media (prefers-contrast: more)` :
 * bordures renforcées, encres secondaires assombries/éclaircies,
 * barre d'onglets opaque bordée fortement.
 */
const HIGH_CONTRAST_COLORS: Record<ColorScheme, Partial<ThemeColors>> = {
  light: {
    line: 'rgba(10, 10, 11, 0.24)',
    lineStrong: 'rgba(10, 10, 11, 0.42)',
    text2: '#3F3F44',
    text3: '#4F4F55',
    tabBg: '#FFFFFF',
    tabBorder: 'rgba(10, 10, 11, 0.42)',
  },
  dark: {
    line: 'rgba(255, 255, 255, 0.22)',
    lineStrong: 'rgba(255, 255, 255, 0.4)',
    text2: '#C9C9CE',
    text3: '#A5A5AC',
    tabBg: '#151517',
    tabBorder: 'rgba(255, 255, 255, 0.4)',
  },
};

export const TEXT_VARIANTS = [
  'pageTitle',
  'heroTitle',
  'title',
  'headline',
  'body',
  'bodyStrong',
  'callout',
  'subhead',
  'footnote',
  'chip',
  'eyebrow',
  'button',
  'tabLabel',
  'statValue',
] as const;

export type TextVariant = (typeof TEXT_VARIANTS)[number];

/** Police système (SF Pro sur iOS, Roboto sur Android) : aucune police embarquée. */
export const fontWeights = {
  regular: '400',
  medium: '500',
  semibold: '600',
  bold: '700',
  heavy: '800',
} as const;

/**
 * Échelle typographique : tailles, graisses, interlignages et interlettrages
 * (en points, comme `letter-spacing` CSS). Les chiffres tabulaires sont posés
 * sur les variantes de compteur.
 */
export const typography: Record<TextVariant, TextStyle> = {
  pageTitle: { fontSize: 40, fontWeight: '800', lineHeight: 42, letterSpacing: -1.5 },
  heroTitle: { fontSize: 36, fontWeight: '800', lineHeight: 38, letterSpacing: -1.15 },
  title: { fontSize: 23, fontWeight: '800', lineHeight: 27, letterSpacing: -0.65 },
  headline: { fontSize: 18, fontWeight: '700', lineHeight: 22, letterSpacing: -0.4 },
  body: { fontSize: 16, fontWeight: '400', lineHeight: 23, letterSpacing: -0.1 },
  bodyStrong: { fontSize: 16, fontWeight: '600', lineHeight: 23, letterSpacing: -0.1 },
  callout: { fontSize: 14, fontWeight: '400', lineHeight: 21, letterSpacing: -0.05 },
  subhead: { fontSize: 13, fontWeight: '600', lineHeight: 18, letterSpacing: 0 },
  footnote: { fontSize: 12, fontWeight: '500', lineHeight: 17, letterSpacing: 0 },
  chip: { fontSize: 12, fontWeight: '700', lineHeight: 16, letterSpacing: -0.06 },
  eyebrow: {
    fontSize: 11,
    fontWeight: '700',
    lineHeight: 14,
    letterSpacing: 1.1,
    textTransform: 'uppercase',
  },
  button: { fontSize: 16, fontWeight: '700', lineHeight: 18, letterSpacing: -0.2 },
  tabLabel: { fontSize: 14, fontWeight: '600', lineHeight: 18, letterSpacing: -0.14 },
  statValue: {
    fontSize: 21,
    fontWeight: '800',
    lineHeight: 23,
    letterSpacing: -0.75,
    fontVariant: ['tabular-nums'],
  },
};

/** Espacements de la PWA, indexés par leur valeur en points. */
export const spacing = {
  0: 0,
  2: 2,
  4: 4,
  6: 6,
  8: 8,
  10: 10,
  12: 12,
  14: 14,
  16: 16,
  18: 18,
  20: 20,
  22: 22,
  24: 24,
  26: 26,
  30: 30,
  34: 34,
  40: 40,
} as const;

export type SpacingKey = keyof typeof spacing;

export const radii = {
  xs: 10,
  sm: 14,
  md: 16,
  lg: 18,
  xl: 20,
  '2xl': 22,
  '3xl': 24,
  '4xl': 26,
  '5xl': 28,
  '6xl': 30,
  tab: 32,
  pill: 999,
} as const;

export type RadiusKey = keyof typeof radii;

export type ThemeShadow = Required<
  Pick<ViewStyle, 'shadowColor' | 'shadowOpacity' | 'shadowRadius' | 'shadowOffset' | 'elevation'>
>;

export interface ThemeShadows {
  sm: ThemeShadow;
  md: ThemeShadow;
  lg: ThemeShadow;
  tab: ThemeShadow;
}

// La PWA empile deux box-shadow CSS ; React Native n'en accepte qu'une par vue.
// On conserve l'ombre portée principale (couleur, flou, décalage) et l'élévation Android.
export const LIGHT_SHADOWS: ThemeShadows = {
  sm: {
    shadowColor: '#000000',
    shadowOpacity: 0.09,
    shadowRadius: 11,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  md: {
    shadowColor: '#000000',
    shadowOpacity: 0.16,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 10 },
    elevation: 6,
  },
  lg: {
    shadowColor: '#000000',
    shadowOpacity: 0.26,
    shadowRadius: 50,
    shadowOffset: { width: 0, height: 22 },
    elevation: 12,
  },
  tab: {
    shadowColor: '#000000',
    shadowOpacity: 0.18,
    shadowRadius: 17,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
};

export const DARK_SHADOWS: ThemeShadows = {
  sm: {
    shadowColor: '#000000',
    shadowOpacity: 0.3,
    shadowRadius: 13,
    shadowOffset: { width: 0, height: 5 },
    elevation: 3,
  },
  md: {
    shadowColor: '#000000',
    shadowOpacity: 0.4,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 11 },
    elevation: 7,
  },
  lg: {
    shadowColor: '#000000',
    shadowOpacity: 0.52,
    shadowRadius: 55,
    shadowOffset: { width: 0, height: 24 },
    elevation: 14,
  },
  tab: {
    shadowColor: '#000000',
    shadowOpacity: 0.45,
    shadowRadius: 19,
    shadowOffset: { width: 0, height: 10 },
    elevation: 9,
  },
};

/**
 * Durées (ms), courbes et ressorts.
 * - `easing.out` : cubic-bezier(.22, 1, .36, 1)
 * - `easing.spring` : cubic-bezier(.34, 1.45, .64, 1) (utilisée par la PWA)
 * - `springs.*` : équivalents Reanimated (masse-ressort-amorti, interruptibles).
 */
export const motion = {
  durations: {
    instant: 0,
    fast: 160,
    press: 170,
    base: 200,
    medium: 300,
    slow: 420,
    enter: 560,
    progress: 650,
    completion: 950,
  },
  easing: {
    out: [0.22, 1, 0.36, 1],
    spring: [0.34, 1.45, 0.64, 1],
  },
  springs: {
    tabIndicator: { damping: 18, stiffness: 220, mass: 0.9 },
    segment: { damping: 20, stiffness: 260, mass: 0.8 },
    sheet: { damping: 24, stiffness: 220, mass: 1 },
  },
};

/** Cibles tactiles minimales (44 pt Apple HIG / WCAG 2.5.5). */
export const touchTargets = {
  min: 44,
  button: 54,
  iconButton: 44,
  tab: 52,
  tabBar: 64,
  row: 44,
} as const;

export const layout = {
  screenMaxWidth: 620,
  screenPaddingX: 18,
  screenPaddingTop: 22,
  screenPaddingBottom: 112,
  tabBarMaxWidth: 350,
  tabBarSideMargin: 16,
  tabBarBottom: 14,
  tabBarPadding: 6,
  tabBarHeight: 64,
  tabBarBlurIntensity: 70,
} as const;

export interface Theme {
  scheme: ColorScheme;
  isDark: boolean;
  highContrast: boolean;
  colors: ThemeColors;
  fontWeights: typeof fontWeights;
  typography: Record<TextVariant, TextStyle>;
  spacing: typeof spacing;
  radii: typeof radii;
  shadows: ThemeShadows;
  motion: typeof motion;
  touchTargets: typeof touchTargets;
  layout: typeof layout;
}

export function createTheme(scheme: ColorScheme, options: { highContrast?: boolean } = {}): Theme {
  const highContrast = options.highContrast ?? false;
  const baseColors = scheme === 'dark' ? DARK_COLORS : LIGHT_COLORS;
  const colors: ThemeColors = highContrast
    ? { ...baseColors, ...HIGH_CONTRAST_COLORS[scheme] }
    : { ...baseColors };

  return {
    scheme,
    isDark: scheme === 'dark',
    highContrast,
    colors,
    fontWeights,
    typography,
    spacing,
    radii,
    shadows: scheme === 'dark' ? DARK_SHADOWS : LIGHT_SHADOWS,
    motion,
    touchTargets,
    layout,
  };
}
