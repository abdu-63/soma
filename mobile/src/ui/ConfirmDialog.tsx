import { Modal, Pressable, StyleSheet, View } from 'react-native';

import { useTheme } from '@/theme';
import { AppText } from './AppText';

export interface ConfirmDialogProps {
  visible: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel: string;
  onCancel: () => void;
  onConfirm: () => void;
  testID?: string;
}

/** Alerte de confirmation centrée (`.layer-confirm`, `.alert`, `.alert-btn`). */
export function ConfirmDialog({
  visible,
  title,
  description,
  confirmLabel,
  cancelLabel,
  onCancel,
  onConfirm,
  testID = 'confirm-dialog',
}: ConfirmDialogProps) {
  const { theme, accessibility } = useTheme();
  const { colors, radii, spacing } = theme;

  return (
    <Modal
      visible={visible}
      transparent
      statusBarTranslucent
      animationType={accessibility.reduceMotion ? 'none' : 'fade'}
      onRequestClose={onCancel}>
      <View style={[styles.root, { padding: spacing[20] }]}>
        <Pressable
          style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]}
          onPress={onCancel}
          accessible={false}
          testID={`${testID}-scrim`}
        />
        <View
          accessibilityViewIsModal
          accessibilityRole="alert"
          accessibilityLabel={title}
          testID={testID}
          style={[
            styles.card,
            {
              maxWidth: 316,
              paddingTop: spacing[22],
              paddingHorizontal: spacing[18],
              paddingBottom: spacing[16],
              borderRadius: radii['5xl'],
              backgroundColor: colors.surface,
              borderColor: theme.highContrast ? colors.lineStrong : colors.line,
            },
            theme.shadows.lg,
          ]}>
          <AppText
            variant="title"
            align="center"
            accessibilityRole="header"
            style={{ fontSize: 20, lineHeight: 24 }}>
            {title}
          </AppText>
          <AppText
            variant="callout"
            color="text2"
            align="center"
            style={{ marginTop: spacing[8], fontSize: 14, lineHeight: 20 }}>
            {description}
          </AppText>
          <View style={{ marginTop: spacing[18], gap: spacing[8] }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={cancelLabel}
              onPress={onCancel}
              testID={`${testID}-cancel`}
              style={({ pressed }) => [
                styles.action,
                {
                  minHeight: 46,
                  borderRadius: radii.sm,
                  backgroundColor: colors.surface2,
                  borderColor: theme.highContrast ? colors.lineStrong : colors.line,
                },
                pressed && styles.pressed,
              ]}>
              <AppText variant="button" style={{ fontSize: 15 }}>
                {cancelLabel}
              </AppText>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={confirmLabel}
              onPress={onConfirm}
              testID={`${testID}-confirm`}
              style={({ pressed }) => [
                styles.action,
                {
                  minHeight: 46,
                  borderRadius: radii.sm,
                  backgroundColor: colors.dangerSoft,
                  borderColor: 'transparent',
                },
                pressed && styles.pressed,
              ]}>
              <AppText variant="button" color="danger" style={{ fontSize: 15 }}>
                {confirmLabel}
              </AppText>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    width: '100%',
    borderWidth: 1,
  },
  action: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  pressed: {
    opacity: 0.82,
  },
});
