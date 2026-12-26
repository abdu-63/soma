import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { useEffect, useState } from 'react';
import {
  AccessibilityInfo,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';

import type { AppState, ThemePreference } from '@/domain/types';
import { stateStore } from '@/storage/store';
import { useTheme } from '@/theme';
import { AppText } from '@/ui/AppText';
import { BottomSheet } from '@/ui/BottomSheet';
import { Button } from '@/ui/Button';
import { Surface } from '@/ui/Surface';
import {
  MAX_EXPORT_LENGTH,
  PWA_EXPORT_MESSAGES,
  parsePwaExport,
  type PwaExportSummary,
} from '@/transfer/parsePwaExport';

export interface ImportDataSheetProps {
  visible: boolean;
  onClose: () => void;
  onImported?: (state: AppState, summary: PwaExportSummary) => void;
}

const THEME_LABELS: Record<ThemePreference, string> = {
  auto: 'Auto',
  light: 'Clair',
  dark: 'Sombre',
};

function announce(message: string) {
  if (typeof AccessibilityInfo.announceForAccessibility === 'function') {
    AccessibilityInfo.announceForAccessibility(message);
  }
}

function programsSummaryValue(summary: PwaExportSummary): string {
  const imported =
    summary.programs > 1 ? `${summary.programs} importés` : `${summary.programs} importé`;
  return summary.programsMode === 'replaced'
    ? `${imported} · programmes personnalisés actuels remplacés`
    : `${imported} · programmes personnalisés actuels conservés`;
}

function summarySpeech(summary: PwaExportSummary, warnings: readonly string[]): string {
  const sessions =
    summary.sessions > 1 ? `${summary.sessions} séances` : `${summary.sessions} séance`;
  const active = summary.hasActive ? 'séance en cours incluse' : 'aucune séance en cours';
  const programs =
    summary.programsMode === 'replaced'
      ? `${summary.programs} programme${summary.programs > 1 ? 's' : ''} importé${
          summary.programs > 1 ? 's' : ''
        }, programmes personnalisés actuels remplacés`
      : '0 programme importé, programmes personnalisés actuels conservés';
  const parts = [
    `Export analysé : ${sessions}`,
    active,
    `thème ${THEME_LABELS[summary.theme].toLowerCase()}`,
    programs,
  ];
  if (warnings.length > 0) parts.push(warnings.join(' '));
  return `${parts.join(', ')}.`;
}

function confirmDescription(summary: PwaExportSummary): string {
  const programs =
    summary.programsMode === 'replaced'
      ? 'Tes programmes personnalisés actuels seront remplacés par ceux de l’export.'
      : 'Tes programmes personnalisés actuels seront conservés.';
  return `Toutes tes séances, ta séance en cours et tes réglages actuels seront remplacés par l’export importé. ${programs} Cette action est irréversible.`;
}

function PreviewRow({ label, value, testID }: { label: string; value: string; testID: string }) {
  return (
    <View
      accessible
      accessibilityLabel={`${label} : ${value}`}
      testID={testID}
      style={styles.previewRow}>
      <AppText variant="callout" color="text2">
        {label}
      </AppText>
      <AppText variant="callout" style={{ fontWeight: '700' }} accessible={false}>
        {value}
      </AppText>
    </View>
  );
}

/**
 * Feuille d'import des données de la PWA legacy : collage ou choix d'un fichier
 * JSON exporté, analyse via le domaine, aperçu chiffré et avertissements puis
 * remplacement confirmé du magasin dans la même feuille.
 */
export function ImportDataSheet({ visible, onClose, onImported }: ImportDataSheetProps) {
  const { theme } = useTheme();
  const { colors, radii, spacing } = theme;
  const [text, setText] = useState('');
  const [result, setResult] = useState<ReturnType<typeof parsePwaExport> | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pickingFile, setPickingFile] = useState(false);

  // Réinitialise à l'ouverture seulement : le contenu reste intact pendant l'animation de sortie.
  useEffect(() => {
    if (!visible) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- remet le formulaire à zéro à chaque ouverture
    setText('');
    // eslint-disable-next-line react-hooks/set-state-in-effect -- remet le formulaire à zéro à chaque ouverture
    setResult(null);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- remet le formulaire à zéro à chaque ouverture
    setConfirmOpen(false);
  }, [visible]);

  const handleClose = () => {
    onClose();
  };

  const showError = (message: string) => {
    setResult({ ok: false, error: message });
    setConfirmOpen(false);
    announce(message);
  };

  const handleAnalyse = () => {
    const current = stateStore.getState();
    const parsed = parsePwaExport(text, Date.now(), {
      programs: current.programs,
      selectedProgramId: current.selectedProgramId,
      selectedProgramSessionId: current.selectedProgramSessionId,
    });
    setResult(parsed);
    setConfirmOpen(false);
    if (parsed.ok) {
      announce(summarySpeech(parsed.summary, parsed.warnings));
    } else {
      announce(parsed.error);
    }
  };

  const handlePickFile = async () => {
    if (pickingFile) return;
    setPickingFile(true);
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: ['application/json', 'text/plain'],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (picked.canceled) return;
      const asset = picked.assets?.[0];
      if (!asset) return;

      const name = asset.name ?? '';
      const mime = asset.mimeType ?? '';
      const allowedFormat =
        /\.json$/i.test(name) || mime === 'application/json' || mime === 'text/plain';
      if (!allowedFormat) {
        showError(PWA_EXPORT_MESSAGES.badFileFormat);
        return;
      }

      if (asset.size !== undefined && asset.size > MAX_EXPORT_LENGTH) {
        showError(PWA_EXPORT_MESSAGES.tooLarge);
        return;
      }

      const file = new File(asset.uri);
      if (file.size > MAX_EXPORT_LENGTH) {
        showError(PWA_EXPORT_MESSAGES.tooLarge);
        return;
      }

      const content = await file.text();
      if (content.length > MAX_EXPORT_LENGTH) {
        showError(PWA_EXPORT_MESSAGES.tooLarge);
        return;
      }

      setText(content);
      setResult(null);
      setConfirmOpen(false);
      announce('Fichier chargé. Appuie sur Analyser pour vérifier son contenu.');
    } catch {
      showError(PWA_EXPORT_MESSAGES.readFileFailed);
    } finally {
      setPickingFile(false);
    }
  };

  const handleConfirmImport = () => {
    setConfirmOpen(false);
    if (!result || !result.ok) return;
    const { state, summary } = result;
    stateStore.setState(state);
    onImported?.(state, summary);
    onClose();
  };

  const handleRequestConfirm = () => {
    if (!result || !result.ok) return;
    setConfirmOpen(true);
    announce(`Remplacer tes données ? ${confirmDescription(result.summary)}`);
  };

  const success = result && result.ok ? result : null;
  const summary = success?.summary ?? null;
  const warnings = success?.warnings ?? [];

  return (
    <BottomSheet
      visible={visible}
      onClose={handleClose}
      accessibilityLabel="Importer mes données"
      closeLabel="Fermer l’import"
      testID="import-data-sheet">
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        {confirmOpen && success ? (
          <View style={{ gap: spacing[14] }}>
            <View>
              <AppText variant="title" accessibilityRole="header">
                Remplacer tes données ?
              </AppText>
              <AppText variant="callout" color="text2" style={{ marginTop: spacing[6] }}>
                {confirmDescription(success.summary)}
              </AppText>
            </View>

            <Surface
              testID="import-confirm-panel"
              padding={16}
              radius="3xl"
              style={{ gap: spacing[10] }}>
              <AppText variant="eyebrow" color="text3">
                Export à importer
              </AppText>
              <PreviewRow
                label="Séances"
                value={String(success.summary.sessions)}
                testID="import-confirm-sessions"
              />
              <PreviewRow
                label="Séance en cours"
                value={success.summary.hasActive ? 'Oui' : 'Non'}
                testID="import-confirm-active"
              />
              <PreviewRow
                label="Thème"
                value={THEME_LABELS[success.summary.theme]}
                testID="import-confirm-theme"
              />
              <PreviewRow
                label="Programmes personnalisés"
                value={programsSummaryValue(success.summary)}
                testID="import-confirm-programs"
              />
              {success.warnings.length > 0 ? (
                <View style={{ gap: spacing[6], marginTop: spacing[4] }}>
                  {success.warnings.map((warning, index) => (
                    <View
                      key={`${index}-${warning}`}
                      accessible
                      accessibilityLabel={warning}
                      style={styles.warningRow}>
                      <Ionicons
                        name="warning-outline"
                        size={16}
                        color={colors.text2}
                        accessible={false}
                      />
                      <AppText
                        variant="footnote"
                        color="text2"
                        style={{ flex: 1 }}
                        accessible={false}>
                        {warning}
                      </AppText>
                    </View>
                  ))}
                </View>
              ) : null}
            </Surface>

            <View style={{ gap: spacing[8] }}>
              <Button
                label="Annuler"
                variant="soft"
                onPress={() => setConfirmOpen(false)}
                block
                testID="import-confirm-cancel"
              />
              <Button
                label="Remplacer mes données"
                onPress={handleConfirmImport}
                block
                testID="import-confirm-confirm"
                accessibilityHint="Écrase tes données actuelles par l’export importé"
              />
            </View>
          </View>
        ) : (
          <View style={{ gap: spacing[14] }}>
            <View>
              <AppText variant="title" accessibilityRole="header">
                Importer mes données
              </AppText>
              <AppText variant="callout" color="text2" style={{ marginTop: spacing[6] }}>
                Colle le contenu du fichier exporté depuis la PWA Soma
                (soma-export-AAAA-MM-JJ.json), ou choisis-le ci-dessous.
              </AppText>
            </View>

            <TextInput
              value={text}
              onChangeText={(next) => {
                setText(next);
                if (result) setResult(null);
                if (confirmOpen) setConfirmOpen(false);
              }}
              multiline
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="Colle ici le JSON de ton export…"
              placeholderTextColor={colors.text3}
              selectionColor={colors.accent}
              accessibilityLabel="Contenu de l’export"
              accessibilityHint="Colle ici le contenu du fichier JSON exporté depuis la PWA"
              testID="import-text-input"
              style={[
                styles.input,
                {
                  minHeight: 132,
                  padding: spacing[16],
                  borderRadius: radii['3xl'],
                  borderColor: theme.highContrast ? colors.lineStrong : colors.line,
                  backgroundColor: colors.surface,
                  color: colors.text,
                },
              ]}
            />

            <Button
              label="Choisir un fichier"
              variant="soft"
              onPress={() => {
                void handlePickFile();
              }}
              disabled={pickingFile}
              block
              testID="import-pick-file-button"
              accessibilityHint="Ouvre le sélecteur de fichiers pour choisir un export .json"
            />

            <Button
              label="Analyser"
              onPress={handleAnalyse}
              block
              testID="import-analyse-button"
              accessibilityHint="Vérifie le contenu collé ou choisi avant l’import"
            />

            {result && !result.ok ? (
              <View
                accessible
                accessibilityLabel={result.error}
                testID="import-error"
                style={[
                  styles.feedbackBox,
                  {
                    gap: spacing[8],
                    padding: spacing[14],
                    borderRadius: radii.xl,
                    backgroundColor: colors.dangerSoft,
                  },
                ]}>
                <Ionicons name="alert-circle-outline" size={18} color={colors.danger} />
                <AppText
                  variant="callout"
                  color="danger"
                  testID="import-error-message"
                  style={{ flex: 1, fontWeight: '600' }}
                  accessible={false}>
                  {result.error}
                </AppText>
              </View>
            ) : null}

            {summary ? (
              <Surface
                testID="import-preview"
                padding={16}
                radius="3xl"
                style={{ gap: spacing[10] }}>
                <AppText variant="eyebrow" color="text3">
                  Aperçu de l’export
                </AppText>
                <PreviewRow
                  label="Séances"
                  value={String(summary.sessions)}
                  testID="import-preview-sessions"
                />
                <PreviewRow
                  label="Séance en cours"
                  value={summary.hasActive ? 'Oui' : 'Non'}
                  testID="import-preview-active"
                />
                <PreviewRow
                  label="Thème"
                  value={THEME_LABELS[summary.theme]}
                  testID="import-preview-theme"
                />
                <PreviewRow
                  label="Son"
                  value={summary.sound ? 'Activé' : 'Désactivé'}
                  testID="import-preview-sound"
                />
                <PreviewRow
                  label="Programmes personnalisés"
                  value={programsSummaryValue(summary)}
                  testID="import-preview-programs"
                />
                {warnings.length > 0 ? (
                  <View testID="import-warnings" style={{ gap: spacing[6], marginTop: spacing[4] }}>
                    {warnings.map((warning, index) => (
                      <View
                        key={`${index}-${warning}`}
                        accessible
                        accessibilityLabel={warning}
                        style={styles.warningRow}>
                        <Ionicons
                          name="warning-outline"
                          size={16}
                          color={colors.text2}
                          accessible={false}
                        />
                        <AppText
                          variant="footnote"
                          color="text2"
                          style={{ flex: 1 }}
                          accessible={false}>
                          {warning}
                        </AppText>
                      </View>
                    ))}
                  </View>
                ) : null}
              </Surface>
            ) : null}

            <View style={{ gap: spacing[8] }}>
              {summary ? (
                <Button
                  label="Remplacer mes données"
                  onPress={handleRequestConfirm}
                  block
                  testID="import-replace-button"
                  accessibilityHint="Ouvre une confirmation avant de remplacer tes données actuelles"
                />
              ) : null}
              <Button
                label="Annuler"
                variant="quiet"
                onPress={handleClose}
                block
                testID="import-cancel-button"
              />
            </View>
          </View>
        )}
      </KeyboardAvoidingView>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  input: {
    borderWidth: 1,
    fontSize: 14,
    lineHeight: 20,
    textAlignVertical: 'top',
  },
  feedbackBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  previewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    minHeight: 30,
  },
  warningRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
});
