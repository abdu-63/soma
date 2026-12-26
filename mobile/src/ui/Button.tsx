import type { ComponentRef, ReactNode, Ref } from 'react';
import { Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme, type ThemeColors } from '@/theme';
import { AppText } from './AppText';

export type ButtonVariant = 'primary' | 'soft' | 'quiet' | 'hero';

export interface ButtonProps {
  label: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
  block?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  icon?: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Référence au bouton pour rendre le focus d'accessibilité. */
  buttonRef?: Ref<ComponentRef<typeof Pressable>>;
  testID?: string;
}

const TEXT_COLORS: Record<ButtonVariant, keyof ThemeColors> = {
  primary: 'accentContrast',
  soft: 'text',
  quiet: 'text2',
  hero: 'heroButtonInk',
};

/** Bouton de base (`.btn`, `.btn-primary`, `.btn-soft`, `.btn-quiet`, `.hero-btn`). */
export function Button({
  label,
  onPress,
  variant = 'primary',
  disabled = false,
  block = false,
  accessibilityLabel,
  accessibilityHint,
  icon,
  style,
  buttonRef,
  testID,
}: ButtonProps) {
  const { theme, accessibility } = useTheme();
  const { colors, radii, shadows, spacing, touchTargets } = theme;

  const backgroundColor =
    variant === 'primary'
      ? colors.accentFill
      : variant === 'soft'
        ? colors.surface2
        : variant === 'hero'
          ? colors.heroButton
          : 'transparent';
  const borderColor =
    variant === 'soft' ? (theme.highContrast ? colors.lineStrong : colors.line) : backgroundColor;
  const shadowStyle: ViewStyle | undefined =
    variant === 'primary' || variant === 'hero' ? shadows.sm : undefined;

  return (
    <Pressable
      ref={buttonRef}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [
        styles.base,
        {
          minHeight: variant === 'quiet' ? touchTargets.min : touchTargets.button,
          paddingHorizontal: variant === 'quiet' ? spacing[16] : spacing[18],
          borderRadius: variant === 'quiet' ? radii.lg : radii.pill,
          backgroundColor,
          borderColor,
          borderWidth: 1,
        },
        block && styles.block,
        shadowStyle,
        disabled && styles.disabled,
        pressed && !accessibility.reduceMotion && styles.pressed,
        style,
      ]}>
      {icon}
      <AppText
        variant="button"
        color={TEXT_COLORS[variant]}
        style={variant === 'quiet' ? styles.quietLabel : undefined}>
        {label}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 10,
  },
  block: {
    alignSelf: 'stretch',
  },
  disabled: {
    opacity: 0.45,
  },
  pressed: {
    transform: [{ scale: 0.978 }],
  },
  quietLabel: {
    fontWeight: '600',
  },
});
