import { StyleSheet, View } from 'react-native';

import { useTheme } from '@/theme';
import { AppText } from './AppText';

export interface ToastProps {
  message: string | null;
  testID?: string;
}

/** Message éphémère en bas d'écran (`.toast`), non bloquant pour les interactions. */
export function Toast({ message, testID = 'toast' }: ToastProps) {
  const { theme } = useTheme();
  const { colors, radii, spacing } = theme;

  if (!message) return null;

  return (
    <View
      pointerEvents="none"
      style={[styles.root, { bottom: 94 + spacing[16], paddingHorizontal: spacing[18] }]}>
      <View
        testID={testID}
        style={[
          styles.pill,
          {
            backgroundColor: colors.text,
            borderRadius: radii.pill,
            paddingHorizontal: spacing[16],
            paddingVertical: spacing[10],
          },
          theme.shadows.md,
        ]}>
        <AppText variant="footnote" color="bg" numberOfLines={1} style={styles.label}>
          {message}
        </AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 90,
  },
  pill: {
    maxWidth: '100%',
  },
  label: {
    fontWeight: '600',
  },
});
