import { Stack } from 'expo-router';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { authService } from '@/auth';
import { retryScreenAwake, useScreenAwake } from '@/feedback';
import { RestWatcher } from '@/player/restMonitor';
import { stateStore } from '@/storage';
import { syncEngine } from '@/sync';
import { createTheme, ThemeProvider, useTheme, type ThemePreference } from '@/theme';

function getThemePreference(): ThemePreference {
  return stateStore.getState().settings.theme;
}

function RootNavigator() {
  const { theme, setPreference } = useTheme();
  const themePreference = useSyncExternalStore(
    stateStore.subscribe,
    getThemePreference,
    getThemePreference
  );
  useScreenAwake();

  useEffect(() => {
    setPreference(themePreference);
  }, [themePreference, setPreference]);

  useEffect(() => {
    syncEngine.start();
    return () => {
      syncEngine.dispose();
    };
  }, []);

  return (
    <>
      <RestWatcher />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: theme.colors.bg },
        }}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="account" options={{ headerShown: false }} />
        <Stack.Screen name="player" options={{ presentation: 'modal', headerShown: false }} />
      </Stack>
    </>
  );
}

function BootScreen() {
  const { colors } = createTheme('dark');
  return <View style={[styles.boot, { backgroundColor: colors.bg }]} />;
}

export default function RootLayout() {
  const [loaded, setLoaded] = useState(false);
  const [initialPreference, setInitialPreference] = useState<ThemePreference>('dark');

  useEffect(() => {
    void authService.init();
    return () => {
      authService.dispose();
    };
  }, []);

  useEffect(() => {
    let active = true;
    stateStore
      .load()
      .then((state) => {
        if (!active) return;
        setInitialPreference(state.settings.theme);
        setLoaded(true);
      })
      .catch(() => {
        if (!active) return;
        setInitialPreference('dark');
        setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  if (!loaded) return <BootScreen />;

  return (
    <GestureHandlerRootView style={styles.root} onTouchStart={() => retryScreenAwake()}>
      <ThemeProvider initialPreference={initialPreference}>
        <RootNavigator />
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  boot: {
    flex: 1,
  },
});
