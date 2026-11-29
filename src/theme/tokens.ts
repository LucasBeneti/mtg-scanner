import { Platform, type ViewStyle } from 'react-native';

/**
 * "Mesa de jogo" — bone paper, baize jade and brass in light mode;
 * sumi paper, lit jade and brass in dark mode.
 *
 * The collection is the serious part; the game is allowed to show through in
 * three deliberate accents: jade for actions, brass for money and ember for
 * anything destructive or that needs the eye immediately.
 */
export interface ThemeColors {
  paper: string;
  surface: string;
  ash: string;
  ink: string;
  muted: string;
  hairline: string;
  jade: string;
  jadePressed: string;
  jadeLight: string;
  jadeSoft: string;
  onJade: string;
  brass: string;
  brassBright: string;
  brassSoft: string;
  ember: string;
  emberSoft: string;
  onEmber: string;
  sumi: string;
  white: string;
  scrim: string;
  scannerPanel: string;
  scannerHairline: string;
  scannerMuted: string;
}

export const lightColors: ThemeColors = {
  paper: '#F6F2E9',
  surface: '#FFFDF8',
  ash: '#EDE7DA',
  ink: '#1F1B16',
  muted: '#635D53',
  hairline: '#DFD6C6',
  jade: '#15735B',
  jadePressed: '#0F5B47',
  jadeLight: '#4FB99D',
  jadeSoft: '#E3F1EB',
  onJade: '#FFFFFF',
  brass: '#8C6620',
  brassBright: '#C39A45',
  brassSoft: '#F4EAD5',
  ember: '#B84522',
  emberSoft: '#F7E5DE',
  onEmber: '#FFFFFF',
  sumi: '#0E1512',
  white: '#FFFFFF',
  scrim: 'rgba(14, 21, 18, 0.55)',
  scannerPanel: 'rgba(14, 21, 18, 0.82)',
  scannerHairline: 'rgba(255, 255, 255, 0.16)',
  scannerMuted: 'rgba(255, 255, 255, 0.55)',
};

export const darkColors: ThemeColors = {
  paper: '#0B100D',
  surface: '#17201B',
  ash: '#202B25',
  ink: '#F5F0E5',
  muted: '#B8B0A1',
  hairline: '#2F3A33',
  jade: '#4FB99D',
  jadePressed: '#3C9E85',
  jadeLight: '#6FD3B6',
  jadeSoft: '#1B332B',
  onJade: '#07120E',
  brass: '#D8B15C',
  brassBright: '#E8C77E',
  brassSoft: '#342B18',
  ember: '#E07A52',
  emberSoft: '#3C1F16',
  onEmber: '#1B0B06',
  sumi: '#0A0F0C',
  white: '#FFFFFF',
  scrim: 'rgba(0, 0, 0, 0.68)',
  scannerPanel: 'rgba(14, 21, 18, 0.82)',
  scannerHairline: 'rgba(255, 255, 255, 0.16)',
  scannerMuted: 'rgba(255, 255, 255, 0.55)',
};

/** The camera screen is always dark, regardless of the app theme. */
export const scannerColors = lightColors;

export const radius = {
  sm: 10,
  md: 14,
  lg: 18,
  xl: 22,
  pill: 999,
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

export const fonts = {
  display: 'ClashDisplay-Semibold',
  displayMedium: 'ClashDisplay-Medium',
  displayBold: 'ClashDisplay-Bold',
  ui: 'ZenKakuGothicNew_400Regular',
  uiMedium: 'ZenKakuGothicNew_500Medium',
  uiBold: 'ZenKakuGothicNew_700Bold',
} as const;

export interface ThemeShadows {
  card: ViewStyle;
  raised: ViewStyle;
  button: ViewStyle;
  sheet: ViewStyle;
}

function makeShadow(
  color: string,
  opacity: number,
  radiusValue: number,
  offsetY: number,
  elevation: number,
): ViewStyle {
  return Platform.select({
    ios: {
      shadowColor: color,
      shadowOffset: { width: 0, height: offsetY },
      shadowOpacity: opacity,
      shadowRadius: radiusValue,
    },
    android: { elevation },
    default: {},
  }) as ViewStyle;
}

export function createShadows(
  colors: ThemeColors,
  isDark: boolean,
): ThemeShadows {
  if (isDark) {
    return {
      card: makeShadow('#000000', 0.35, 18, 6, 3),
      raised: makeShadow('#000000', 0.45, 26, 10, 6),
      button: makeShadow(colors.jade, 0.35, 20, 10, 6),
      sheet: makeShadow('#000000', 0.5, 30, -10, 24),
    };
  }

  return {
    card: makeShadow(colors.ink, 0.07, 16, 6, 2),
    raised: makeShadow(colors.ink, 0.09, 24, 10, 4),
    button: makeShadow(colors.jade, 0.3, 18, 10, 5),
    sheet: makeShadow(colors.ink, 0.18, 28, -10, 24),
  };
}

export type ThemeMode = 'light' | 'dark';

export interface Theme {
  mode: ThemeMode;
  isDark: boolean;
  colors: ThemeColors;
  shadows: ThemeShadows;
}

export const themes: Record<ThemeMode, Theme> = {
  light: {
    mode: 'light',
    isDark: false,
    colors: lightColors,
    shadows: createShadows(lightColors, false),
  },
  dark: {
    mode: 'dark',
    isDark: true,
    colors: darkColors,
    shadows: createShadows(darkColors, true),
  },
};

/** Fixed shadows for the always-dark scanner. */
export const scannerShadows = themes.light.shadows;
