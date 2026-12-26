import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useColorScheme, View } from 'react-native';

import {
  useHighContrastEnabled,
  useReduceMotionEnabled,
  useReduceTransparencyEnabled,
} from './accessibility';
import { createTheme, type ColorScheme, type Theme } from './tokens';

export type ThemePreference = 'auto' | 'light' | 'dark';

export interface ThemeAccessibility {
  reduceMotion: boolean;
  reduceTransparency: boolean;
  highContrast: boolean;
}

export interface ThemeContextValue {
  preference: ThemePreference;
  setPreference: (preference: ThemePreference) => void;
  scheme: ColorScheme;
  isDark: boolean;
  theme: Theme;
  accessibility: ThemeAccessibility;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

interface ThemeProviderProps {
  children: ReactNode;
  /** Préférence initiale ; la persistance est assurée par le stateStore (P0.5). */
  initialPreference?: ThemePreference;
}

export function ThemeProvider({ children, initialPreference = 'dark' }: ThemeProviderProps) {
  const systemScheme = useColorScheme();
  const [preference, setPreferenceState] = useState<ThemePreference>(initialPreference);
  const reduceMotion = useReduceMotionEnabled();
  const reduceTransparency = useReduceTransparencyEnabled();
  const highContrast = useHighContrastEnabled();

  const scheme: ColorScheme =
    preference === 'auto' ? (systemScheme === 'dark' ? 'dark' : 'light') : preference;
  const theme = useMemo(() => createTheme(scheme, { highContrast }), [scheme, highContrast]);
  const accessibility = useMemo<ThemeAccessibility>(
    () => ({ reduceMotion, reduceTransparency, highContrast }),
    [reduceMotion, reduceTransparency, highContrast]
  );

  const setPreference = useCallback((next: ThemePreference) => {
    setPreferenceState(next);
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({
      preference,
      setPreference,
      scheme,
      isDark: scheme === 'dark',
      theme,
      accessibility,
    }),
    [preference, setPreference, scheme, theme, accessibility]
  );

  useEffect(() => {
    SystemUI.setBackgroundColorAsync(theme.colors.bg).catch(() => {
      // Le fond racine reste appliqué par la View ci-dessous si l'API native échoue.
    });
  }, [theme.colors.bg]);

  return (
    <ThemeContext.Provider value={value}>
      <View style={{ flex: 1, backgroundColor: theme.colors.bg }}>
        <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
        {children}
      </View>
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme doit être utilisé à l’intérieur de ThemeProvider.');
  }
  return context;
}
