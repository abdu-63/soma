import { Pressable, StyleSheet, View } from 'react-native';

import { useTheme, type ThemePreference } from '@/theme';
import { AppText } from './AppText';

const OPTIONS: readonly { value: ThemePreference; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'light', label: 'Clair' },
  { value: 'dark', label: 'Sombre' },
];

export interface ThemeSwitcherProps {
  /** Préférence contrôlée ; sans valeur, le composant pilote le ThemeProvider. */
  value?: ThemePreference;
  onChange?: (preference: ThemePreference) => void;
}

/** Sélecteur segmenté Auto / Clair / Sombre (`.mini-seg`). */
export function ThemeSwitcher({ value, onChange }: ThemeSwitcherProps = {}) {
  const { theme, preference, setPreference } = useTheme();
  const { colors, spacing, radii, touchTargets } = theme;
  const selected = value ?? preference;

  const select = (next: ThemePreference) => {
    if (onChange) onChange(next);
    else setPreference(next);
  };

  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel="Apparence"
      style={[
        styles.group,
        {
          backgroundColor: colors.segBg,
          padding: spacing[2],
          borderRadius: radii.pill,
          gap: spacing[2],
        },
      ]}>
      {OPTIONS.map((option) => {
        const active = selected === option.value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityLabel={option.label}
            accessibilityState={{ checked: active }}
            onPress={() => select(option.value)}
            testID={`theme-option-${option.value}`}
            style={({ pressed }) => [
              styles.option,
              {
                minHeight: touchTargets.min,
                borderRadius: radii.pill,
                backgroundColor: active ? colors.segPill : 'transparent',
              },
              active && theme.shadows.sm,
              active && theme.highContrast && { borderColor: colors.lineStrong, borderWidth: 1 },
              pressed && styles.pressed,
            ]}>
            <AppText
              variant="tabLabel"
              color={active ? 'accentContrast' : 'text2'}
              align="center"
              numberOfLines={1}>
              {option.label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  group: {
    flexDirection: 'row',
  },
  option: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  pressed: {
    opacity: 0.75,
  },
});
