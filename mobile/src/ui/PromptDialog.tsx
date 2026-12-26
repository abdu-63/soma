import { useState } from 'react';
import {
  AccessibilityInfo,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';

import { useTheme } from '@/theme';
import { AppText } from './AppText';
import { Button } from './Button';

function announce(message: string): void {
  try {
    if (typeof AccessibilityInfo.announceForAccessibility === 'function') {
      AccessibilityInfo.announceForAccessibility(message);
    }
  } catch {
    // Annonce vocale indisponible dans cet environnement.
  }
}

export interface PromptDialogProps {
  visible: boolean;
  title: string;
  description?: string;
  inputLabel: string;
  initialValue: string;
  confirmLabel: string;
  cancelLabel?: string;
  placeholder?: string;
  /** Retourne un message d'erreur français pour garder la boîte ouverte, ou `null` si validé. */
  onConfirm: (value: string) => string | null;
  onCancel: () => void;
  testID?: string;
}

function PromptDialogContent({
  title,
  description,
  inputLabel,
  initialValue,
  confirmLabel,
  cancelLabel = 'Annuler',
  placeholder,
  onConfirm,
  onCancel,
  testID,
}: Omit<PromptDialogProps, 'visible'> & { testID: string }) {
  const { theme, accessibility } = useTheme();
  const { colors, radii, spacing } = theme;
  const [value, setValue] = useState(initialValue);
  const [error, setError] = useState<string | null>(null);

  const handleConfirm = () => {
    const nextError = onConfirm(value);
    if (nextError) {
      setError(nextError);
      announce(nextError);
    }
  };

  return (
    <Modal
      visible
      transparent
      statusBarTranslucent
      animationType={accessibility.reduceMotion ? 'none' : 'fade'}
      onRequestClose={onCancel}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={[styles.root, { padding: spacing[20] }]}>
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
              maxWidth: 360,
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
          {description ? (
            <AppText
              variant="callout"
              color="text2"
              align="center"
              style={{ marginTop: spacing[8], fontSize: 14, lineHeight: 20 }}>
              {description}
            </AppText>
          ) : null}

          <TextInput
            value={value}
            onChangeText={(next) => {
              setValue(next);
              if (error) setError(null);
            }}
            onSubmitEditing={handleConfirm}
            autoFocus
            returnKeyType="done"
            autoCapitalize="sentences"
            autoCorrect={false}
            placeholder={placeholder}
            placeholderTextColor={colors.text3}
            selectionColor={colors.accent}
            accessibilityLabel={inputLabel}
            accessibilityHint={description}
            testID={`${testID}-input`}
            style={[
              styles.input,
              {
                marginTop: spacing[14],
                minHeight: 48,
                paddingHorizontal: spacing[14],
                paddingVertical: spacing[10],
                borderRadius: radii.lg,
                borderColor: error ? colors.danger : colors.lineStrong,
                backgroundColor: colors.surface2,
                color: colors.text,
              },
            ]}
          />

          {error ? (
            <AppText
              variant="footnote"
              color="danger"
              accessibilityLiveRegion="polite"
              testID={`${testID}-error`}
              style={{ marginTop: spacing[8], fontWeight: '600' }}>
              {error}
            </AppText>
          ) : null}

          <View style={{ marginTop: spacing[18], gap: spacing[8] }}>
            <Button
              label={confirmLabel}
              onPress={handleConfirm}
              block
              testID={`${testID}-confirm`}
            />
            <Button
              label={cancelLabel}
              variant="soft"
              onPress={onCancel}
              block
              testID={`${testID}-cancel`}
            />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** Boîte de saisie d'un nom (création/renommage) avec validation en français. */
export function PromptDialog({ visible, testID = 'prompt-dialog', ...rest }: PromptDialogProps) {
  if (!visible) return null;
  return <PromptDialogContent {...rest} testID={testID} />;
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
  input: {
    borderWidth: 1,
    fontSize: 16,
    lineHeight: 22,
  },
});
