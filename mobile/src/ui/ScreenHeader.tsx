import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { StyleSheet, View } from 'react-native';

import { useTheme } from '@/theme';
import { AppText } from './AppText';

type IconName = ComponentProps<typeof Ionicons>['name'];

export interface ScreenHeaderProps {
  eyebrow: string;
  title: string;
  icon: IconName;
}

/** En-tête d'écran (`.top`, `.eyebrow`, `.page-title`, `.top-mark`). */
export function ScreenHeader({ eyebrow, title, icon }: ScreenHeaderProps) {
  const { theme } = useTheme();
  const { colors, spacing } = theme;

  return (
    <View style={[styles.row, { paddingHorizontal: spacing[4], paddingTop: spacing[4] }]}>
      <View style={styles.copy}>
        <AppText variant="eyebrow" color="text3">
          {eyebrow}
        </AppText>
        <AppText variant="pageTitle" accessibilityRole="header" style={{ marginTop: spacing[2] }}>
          {title}
        </AppText>
      </View>
      <View
        accessible={false}
        importantForAccessibility="no-hide-descendants"
        style={[
          styles.mark,
          {
            backgroundColor: colors.surface,
            borderColor: theme.highContrast ? colors.lineStrong : colors.line,
            marginBottom: spacing[2],
          },
          theme.shadows.sm,
        ]}>
        <Ionicons name={icon} size={22} color={colors.accentInk} accessible={false} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 16,
  },
  copy: {
    flex: 1,
    minWidth: 0,
  },
  mark: {
    flexShrink: 0,
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
