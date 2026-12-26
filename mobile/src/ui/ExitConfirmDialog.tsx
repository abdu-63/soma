import { Modal, Pressable, StyleSheet, View } from 'react-native';

import { useTheme } from '@/theme';
import { AppText } from './AppText';

export interface ExitConfirmDialogProps {
  visible: boolean;
  title: string;
  description: string;
  saveLabel: string;
  discardLabel: string;
  continueLabel: string;
  onSave: () => void;
  onDiscard: () => void;
  onContinue: () => void;
  testID?: string;
}

/** Confirmation de sortie à trois choix : enregistrer, abandonner ou continuer l'édition. */
export function ExitConfirmDialog({
  visible,
  title,
  description,
  saveLabel,
  discardLabel,
  continueLabel,
  onSave,
  onDiscard,
  onContinue,
  testID = 'exit-confirm-dialog',
}: ExitConfirmDialogProps) {
  const { theme, accessibility } = useTheme();
  const { colors, radii, spacing } = theme;

  if (!visible) return null;

  return (
    <Modal
      visible
      transparent
      statusBarTranslucent
      animationType={accessibility.reduceMotion ? 'none' : 'fade'}
      onRequestClose={onContinue}>
      <View style={[styles.root, { padding: spacing[20] }]}>
        <Pressable
          style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]}
          onPress={onContinue}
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
              maxWidth: 340,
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
              accessibilityLabel={saveLabel}
              onPress={onSave}
              testID={`${testID}-save`}
              style={({ pressed }) => [
                styles.action,
                {
                  minHeight: 46,
                  borderRadius: radii.sm,
                  backgroundColor: colors.accentFill,
                  borderColor: colors.accentFill,
                },
                pressed && !accessibility.reduceMotion && styles.pressed,
              ]}>
              <AppText variant="button" color="accentContrast" style={{ fontSize: 15 }}>
                {saveLabel}
              </AppText>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={discardLabel}
              onPress={onDiscard}
              testID={`${testID}-discard`}
              style={({ pressed }) => [
                styles.action,
                {
                  minHeight: 46,
                  borderRadius: radii.sm,
                  backgroundColor: colors.dangerSoft,
                  borderColor: 'transparent',
                },
                pressed && !accessibility.reduceMotion && styles.pressed,
              ]}>
              <AppText variant="button" color="danger" style={{ fontSize: 15 }}>
                {discardLabel}
              </AppText>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={continueLabel}
              onPress={onContinue}
              testID={`${testID}-continue`}
              style={({ pressed }) => [
                styles.action,
                {
                  minHeight: 46,
                  borderRadius: radii.sm,
                  backgroundColor: colors.surface2,
                  borderColor: theme.highContrast ? colors.lineStrong : colors.line,
                },
                pressed && !accessibility.reduceMotion && styles.pressed,
              ]}>
              <AppText variant="button" style={{ fontSize: 15 }}>
                {continueLabel}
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
