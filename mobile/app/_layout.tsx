import { Stack, router } from 'expo-router';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { AppState as RNAppState, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { authService } from '@/auth';
import { accountCloudService } from '@/cloud';
import { retryScreenAwake, useScreenAwake } from '@/feedback';
import { purgeOrphanExportFiles } from '@/legal';
import { RestWatcher } from '@/player/restMonitor';
import { startReminderRuntime } from '@/reminders';
import { startShareLinkListener } from '@/share';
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

  useEffect(() => {
    const runtime = startReminderRuntime({
      onOpenSession: () => {
        router.navigate('/');
      },
    });
    return () => {
      runtime.dispose();
    };
  }, []);

  useEffect(() => {
    const listener = startShareLinkListener((token) => {
      router.push({ pathname: '/share/[token]', params: { token } });
    });
    return () => {
      listener.dispose();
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
        <Stack.Screen name="privacy" options={{ headerShown: false }} />
        <Stack.Screen name="coach" options={{ headerShown: false }} />
        <Stack.Screen name="share" options={{ headerShown: false }} />
        <Stack.Screen name="share/[token]" options={{ headerShown: false }} />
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
    void purgeOrphanExportFiles();
    void authService
      .init()
      .then(() => accountCloudService.syncPendingConsentForCurrentUser())
      .catch(() => undefined);
    const subscription = RNAppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void accountCloudService.syncPendingConsentForCurrentUser().catch(() => undefined);
      }
    });
    return () => {
      subscription.remove();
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
