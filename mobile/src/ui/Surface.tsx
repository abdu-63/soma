import type { ReactNode } from 'react';
import { View, type ViewProps, type ViewStyle } from 'react-native';

import { useTheme, type RadiusKey, type SpacingKey } from '@/theme';

export type SurfaceTone = 'default' | 'muted' | 'hero';

export interface SurfaceProps extends ViewProps {
  tone?: SurfaceTone;
  padding?: SpacingKey;
  radius?: RadiusKey;
  children?: ReactNode;
}

/**
 * Carte / surface de base (équivalent `.ex-card`, `.week-card`, `.hero`).
 * Le fond, la bordure et l'ombre suivent le thème ; en contraste élevé la bordure
 * passe sur `lineStrong` comme dans `styles.css`.
 */
export function Surface({
  tone = 'default',
  padding = 20,
  radius = '5xl',
  style,
  children,
  ...rest
}: SurfaceProps) {
  const { theme } = useTheme();
  const { colors, radii, spacing, shadows } = theme;

  const backgroundColor =
    tone === 'hero' ? colors.heroA : tone === 'muted' ? colors.surface2 : colors.surface;
  const borderColor =
    tone === 'hero' ? colors.heroBorder : theme.highContrast ? colors.lineStrong : colors.line;
  const shadowStyle: ViewStyle | undefined =
    tone === 'hero' ? shadows.md : tone === 'muted' ? undefined : shadows.sm;

  return (
    <View
      style={[
        {
          backgroundColor,
          borderRadius: radii[radius],
          borderWidth: 1,
          borderColor,
          padding: spacing[padding],
        },
        shadowStyle,
        style,
      ]}
      {...rest}>
      {children}
    </View>
  );
}
