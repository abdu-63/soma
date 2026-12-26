import { Tabs } from 'expo-router';

import { useTheme } from '@/theme';
import { GlassTabBar } from '@/ui';

export default function TabsLayout() {
  const { theme } = useTheme();

  return (
    <Tabs
      tabBar={(props) => <GlassTabBar {...props} />}
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: theme.colors.bg },
      }}>
      <Tabs.Screen
        name="index"
        options={{ title: 'Séances', tabBarAccessibilityLabel: 'Onglet Séances' }}
      />
      <Tabs.Screen
        name="progress"
        options={{ title: 'Progrès', tabBarAccessibilityLabel: 'Onglet Progrès' }}
      />
    </Tabs>
  );
}
