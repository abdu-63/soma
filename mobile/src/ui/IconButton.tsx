import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { Pressable, StyleSheet } from 'react-native';

import { useTheme } from '@/theme';

type IconName = ComponentProps<typeof Ionicons>['name'];

export interface IconButtonProps {
  icon: IconName;
  accessibilityLabel: string;
  accessibilityHint?: string;
  onPress?: () => void;
  disabled?: boolean;
  testID?: string;
  /** Variante de ton : neutre ou action destructrice (fond `dangerSoft`, icône `danger`). */
  tone?: 'default' | 'danger';
}

/** Bouton icône carré 44 pt (`.icon-btn`) pour les actions du lecteur. */
export function IconButton({
  icon,
  accessibilityLabel,
  accessibilityHint,
  onPress,
  disabled = false,
  testID,
  tone = 'default',
}: IconButtonProps) {
  const { theme, accessibility } = useTheme();
  const { colors, radii, touchTargets } = theme;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [
        styles.base,
        {
          width: touchTargets.iconButton,
          height: touchTargets.iconButton,
          borderRadius: tone === 'danger' ? radii.pill : radii.sm,
          backgroundColor: tone === 'danger' ? colors.dangerSoft : colors.surface,
          borderColor: theme.highContrast ? colors.lineStrong : colors.line,
        },
        pressed && !accessibility.reduceMotion && styles.pressed,
        pressed && accessibility.reduceMotion && styles.pressedReduced,
        disabled && styles.disabled,
      ]}>
      <Ionicons
        name={icon}
        size={22}
        color={tone === 'danger' ? colors.danger : colors.text2}
        accessible={false}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  pressed: {
    transform: [{ scale: 0.94 }],
  },
  pressedReduced: {
    opacity: 0.72,
  },
  disabled: {
    opacity: 0.4,
  },
});
