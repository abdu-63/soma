import type { ReactNode } from 'react';
import { Text, type TextProps, type TextStyle } from 'react-native';

import { useTheme, type TextVariant, type ThemeColors } from '@/theme';

export interface AppTextProps extends TextProps {
  variant?: TextVariant;
  color?: keyof ThemeColors;
  align?: TextStyle['textAlign'];
  children?: ReactNode;
}

/**
 * Texte stylé : applique une variante typographique et une couleur de thème explicite.
 * `allowFontScaling` reste actif par défaut pour suivre la taille de texte système.
 */
export function AppText({
  variant = 'body',
  color = 'text',
  align,
  style,
  allowFontScaling = true,
  children,
  ...rest
}: AppTextProps) {
  const { theme } = useTheme();

  return (
    <Text
      allowFontScaling={allowFontScaling}
      style={[
        theme.typography[variant],
        { color: theme.colors[color] },
        align ? { textAlign: align } : null,
        style,
      ]}
      {...rest}>
      {children}
    </Text>
  );
}
