import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import type { BottomTabBarProps } from 'expo-router/tabs';
import type { ComponentProps } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/theme';

type IconName = ComponentProps<typeof Ionicons>['name'];

const TAB_ICONS: Record<string, { active: IconName; inactive: IconName }> = {
  index: { active: 'barbell', inactive: 'barbell-outline' },
  progress: { active: 'stats-chart', inactive: 'stats-chart-outline' },
};

const FALLBACK_ICONS: { active: IconName; inactive: IconName } = {
  active: 'ellipse',
  inactive: 'ellipse-outline',
};

// Expo Router ajoute `href` aux options d'onglet (absent du type BottomTabNavigationOptions de base)
// pour masquer une route avec `href: null`.
type TabBarOptions = BottomTabBarProps['descriptors'][string]['options'] & {
  href?: unknown;
};

function isHiddenTab(options: TabBarOptions): boolean {
  return options.href === null;
}

function getLabelText(routeName: string, options: TabBarOptions): string {
  if (typeof options.tabBarLabel === 'string') return options.tabBarLabel;
  if (typeof options.title === 'string') return options.title;
  return routeName;
}

/**
 * Barre d'onglets pleine largeur collée en bas, icônes seules (`.tabbar`, `.tab-btn`).
 * - iOS : flou `expo-blur` + voile translucide du thème.
 * - Android : voile translucide (pas de cible de flou derrière la barre).
 * - Transparence réduite / contraste élevé : fond opaque `surface`, aucun flou.
 * - Les libellés restent exposés via `accessibilityLabel` ; un `tabBarLabel` fonction
 *   reste rendu pour les appelants qui en fournissent un.
 */
export function GlassTabBar({ state, descriptors, emitter, navigateToTab }: BottomTabBarProps) {
  const { theme, accessibility } = useTheme();
  const insets = useSafeAreaInsets();
  const { colors, layout, touchTargets } = theme;
  const { reduceMotion, reduceTransparency, highContrast } = accessibility;

  const visibleRoutes = state.routes.filter(
    (route) => !isHiddenTab((descriptors[route.key]?.options ?? {}) as TabBarOptions)
  );
  const focusedRouteKey = state.routes[state.index]?.key;

  const showBlur = Platform.OS === 'ios' && !reduceTransparency && !highContrast;
  const opaque = reduceTransparency || highContrast;
  const barBackground = showBlur ? 'transparent' : opaque ? colors.surface : colors.tabBg;

  return (
    <View pointerEvents="box-none" style={styles.wrapper}>
      <View
        accessibilityRole="tablist"
        accessibilityLabel="Navigation principale"
        style={[
          styles.bar,
          {
            minHeight: layout.tabBarHeight + insets.bottom,
            paddingBottom: insets.bottom,
            borderTopColor: highContrast ? colors.lineStrong : colors.line,
            backgroundColor: barBackground,
          },
        ]}>
        {showBlur ? (
          <>
            <BlurView
              testID="tabbar-blur"
              intensity={layout.tabBarBlurIntensity}
              tint={theme.isDark ? 'dark' : 'light'}
              style={StyleSheet.absoluteFill}
            />
            <View
              pointerEvents="none"
              style={[StyleSheet.absoluteFill, { backgroundColor: colors.tabBg }]}
            />
          </>
        ) : null}

        <View style={[styles.track, { minHeight: layout.tabBarHeight }]}>
          {visibleRoutes.map((route) => {
            const options = descriptors[route.key]?.options ?? {};
            const focused = route.key === focusedRouteKey;
            const labelText = getLabelText(route.name, options);
            const accessibilityLabel = options.tabBarAccessibilityLabel ?? labelText;
            const customLabel =
              typeof options.tabBarLabel === 'function' ? options.tabBarLabel : null;
            const icons = TAB_ICONS[route.name] ?? FALLBACK_ICONS;

            const onPress = () => {
              const event = emitter.emit({
                type: 'tabPress',
                target: route.key,
                canPreventDefault: true,
              });
              if (!focused && !event.defaultPrevented) {
                navigateToTab(route.key);
              }
            };

            const onLongPress = () => {
              emitter.emit({ type: 'tabLongPress', target: route.key });
            };

            return (
              <Pressable
                key={route.key}
                accessibilityRole="tab"
                accessibilityLabel={accessibilityLabel}
                accessibilityState={{ selected: focused }}
                testID={options.tabBarButtonTestID ?? `tab-${route.name}`}
                onPress={onPress}
                onLongPress={onLongPress}
                style={({ pressed }) => [
                  styles.tab,
                  { minHeight: touchTargets.min },
                  pressed && !reduceMotion ? styles.tabPressed : null,
                  pressed && reduceMotion ? styles.tabPressedReduced : null,
                ]}>
                <Ionicons
                  name={focused ? icons.active : icons.inactive}
                  size={24}
                  color={focused ? colors.accentInk : colors.text2}
                  accessible={false}
                />
                {customLabel
                  ? customLabel({
                      focused,
                      color: focused ? colors.text : colors.text2,
                      position: 'beside-icon',
                      children: labelText,
                    })
                  : null}
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 30,
  },
  bar: {
    width: '100%',
    borderTopWidth: 1,
  },
  track: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  tab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  tabPressed: {
    transform: [{ scale: 0.94 }],
  },
  tabPressedReduced: {
    opacity: 0.72,
  },
});
