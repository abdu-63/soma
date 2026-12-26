import * as Clipboard from 'expo-clipboard';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, StyleSheet, TextInput, View } from 'react-native';

import { accountCloudService, type AccountCloudService, type CloudExportData } from '@/cloud';
import {
  buildAccountExportPayload,
  exportFileName,
  formatLegalDate,
  isCurrentConsent,
  serializeAccountExport,
  shareExportContent,
  summarizeAccountExport,
  type AccountExportPayload,
  type AccountExportSummary,
  type ExportShareDeps,
  type LocalConsentRecord,
} from '@/legal';
import { stateStore } from '@/storage';
import { useTheme } from '@/theme';
import { AppText, BottomSheet, Button, Surface } from '@/ui';

export interface ExportDataSheetProps {
  visible: boolean;
  onClose: () => void;
  /** Service cloud injectable pour les tests ; instance partagée par défaut. */
  cloud?: AccountCloudService;
  signedIn: boolean;
  accountEmail?: string | null;
  consent?: LocalConsentRecord | null;
  /** Dépendances de partage injectables pour les tests (expo-sharing / fichier). */
  shareDeps?: ExportShareDeps;
  now?: () => number;
}

function announce(message: string): void {
  try {
    if (typeof AccessibilityInfo.announceForAccessibility === 'function') {
      AccessibilityInfo.announceForAccessibility(message);
    }
  } catch {
    // Annonce vocale indisponible dans cet environnement.
  }
}

function PreviewRow({ label, value, testID }: { label: string; value: string; testID: string }) {
  return (
    <View accessible accessibilityLabel={`${label} : ${value}`} style={styles.row}>
      <AppText variant="callout" color="text2" style={{ fontSize: 14 }}>
        {label}
      </AppText>
      <AppText
        testID={testID}
        variant="callout"
        style={{ fontSize: 14, fontWeight: '700' }}
        accessible={false}>
        {value}
      </AppText>
    </View>
  );
}

/**
 * Feuille d'export RGPD (P1.5) : construit un JSON complet (état local + cloud si
 * connecté), affiche un résumé chiffré et partage un fichier `.json` via la
 * feuille système (`expo-sharing`). Hors ligne ou partage indisponible, le JSON
 * reste affiché et copiable.
 */
export function ExportDataSheet({
  visible,
  onClose,
  cloud = accountCloudService,
  signedIn,
  accountEmail,
  consent,
  shareDeps,
  now = Date.now,
}: ExportDataSheetProps) {
  const { theme } = useTheme();
  const { colors, radii, spacing } = theme;
  const [preparing, setPreparing] = useState(false);
  const [payload, setPayload] = useState<AccountExportPayload | null>(null);
  const [summary, setSummary] = useState<AccountExportSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const [shareStatus, setShareStatus] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState<string | null>(null);
  const [fallbackMessage, setFallbackMessage] = useState<string | null>(null);
  const [showJson, setShowJson] = useState(false);
  const cloudAllowed = signedIn && isCurrentConsent(consent);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    void (async () => {
      await Promise.resolve();
      if (!active) return;
      setPreparing(true);
      setPayload(null);
      setSummary(null);
      setError(null);
      setShareStatus(null);
      setCopyStatus(null);
      setFallbackMessage(null);
      setShowJson(false);
      const exportedAt = now();
      const current = stateStore.getState();
      let cloudData: CloudExportData | null = null;
      let cloudError: string | null = null;
      if (cloudAllowed) {
        try {
          const result = await cloud.fetchCloudExport();
          if (result.ok) {
            cloudData = result.data;
          } else {
            cloudError = result.error;
          }
        } catch {
          cloudError = 'Les données de ton compte n’ont pas pu être récupérées.';
        }
      }
      if (!active) return;
      try {
        const built = buildAccountExportPayload(current, {
          exportedAt,
          signedIn,
          accountEmail: accountEmail ?? null,
          consent: consent ?? null,
          cloud: cloudData,
          cloudError,
          cloudAllowed,
        });
        setPayload(built);
        setSummary(summarizeAccountExport(built));
      } catch {
        setError('Impossible de préparer l’export de tes données.');
      } finally {
        if (active) setPreparing(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [visible, signedIn, accountEmail, consent, cloud, cloudAllowed, now]);

  const json = payload ? serializeAccountExport(payload) : '';
  const fileName = payload ? exportFileName(payload.exportedAt) : 'soma-export.json';

  const consentProofLabel = payload?.consent
    ? payload.consent.status === 'revoked'
      ? `Retiré le ${formatLegalDate(new Date(payload.consent.revokedAt ?? payload.consent.grantedAt).getTime())} (${payload.consent.version})`
      : `Accepté le ${formatLegalDate(new Date(payload.consent.grantedAt).getTime())} (${payload.consent.version})`
    : 'Aucun';

  const handleCopyJson = async () => {
    if (!payload) return;
    setCopyStatus(null);
    setShowJson(true);
    try {
      await Clipboard.setStringAsync(json);
      const message = 'JSON copié dans le presse-papiers.';
      setCopyStatus(message);
      announce(message);
    } catch {
      const message =
        'Impossible de copier automatiquement. Sélectionne le JSON ci-dessous pour le copier.';
      setCopyStatus(message);
      announce(message);
    }
  };

  const handleShare = async () => {
    if (!payload || sharing) return;
    setSharing(true);
    setShareStatus(null);
    setFallbackMessage(null);
    const result = await shareExportContent(json, fileName, shareDeps);
    setSharing(false);
    if (result.ok) {
      const message = `Export partagé : ${fileName}.`;
      setShareStatus(message);
      announce(message);
      return;
    }
    setShowJson(true);
    setFallbackMessage(result.message);
    announce(result.message);
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      accessibilityLabel="Exporter mes données"
      closeLabel="Fermer l’export"
      testID="export-data-sheet">
      <View style={{ gap: spacing[14] }}>
        <View>
          <AppText variant="title" accessibilityRole="header">
            Exporter mes données
          </AppText>
          <AppText
            variant="callout"
            color="text2"
            style={{ marginTop: spacing[6], lineHeight: 20 }}>
            Un fichier JSON lisible contenant tes données locales et, si tu es connecté, les données
            de ton compte (réglages, programmes, historique, consentements).
          </AppText>
        </View>

        {preparing ? (
          <Surface padding={16} radius="3xl" testID="export-preparing">
            <AppText variant="callout" color="text2">
              Préparation de l’export…
            </AppText>
          </Surface>
        ) : null}

        {error ? (
          <View
            testID="export-error"
            style={[
              styles.feedback,
              {
                padding: spacing[12],
                borderRadius: radii.xl,
                backgroundColor: colors.dangerSoft,
              },
            ]}>
            <AppText variant="callout" color="danger" style={{ fontWeight: '600' }}>
              {error}
            </AppText>
          </View>
        ) : null}

        {summary && payload ? (
          <Surface padding={16} radius="3xl" style={{ gap: spacing[8] }} testID="export-summary">
            <AppText variant="eyebrow" color="text3">
              Aperçu de l’export
            </AppText>
            <PreviewRow
              label="Séances locales"
              value={String(summary.sessions)}
              testID="export-summary-sessions"
            />
            <PreviewRow
              label="Programmes personnalisés"
              value={String(summary.programs)}
              testID="export-summary-programs"
            />
            <PreviewRow
              label="Séance en cours"
              value={summary.hasActive ? 'Incluse' : 'Aucune'}
              testID="export-summary-active"
            />
            <PreviewRow
              label="Version de la politique"
              value={payload.privacyPolicy.version}
              testID="export-summary-policy"
            />
            <PreviewRow
              label="Preuve de consentement locale"
              value={consentProofLabel}
              testID="export-summary-consent"
            />
            {summary.cloudStatus === 'included' ? (
              <>
                <PreviewRow
                  label="Programmes du compte"
                  value={String(summary.cloudPrograms)}
                  testID="export-summary-cloud-programs"
                />
                <PreviewRow
                  label="Historique du compte"
                  value={String(summary.cloudWorkoutLogs)}
                  testID="export-summary-cloud-logs"
                />
                <PreviewRow
                  label="Consentements"
                  value={String(summary.cloudConsents)}
                  testID="export-summary-cloud-consents"
                />
              </>
            ) : null}
          </Surface>
        ) : null}

        {payload && payload.cloud.status === 'not_signed_in' ? (
          <AppText
            variant="footnote"
            color="text2"
            testID="export-cloud-local-only"
            style={{ lineHeight: 18 }}>
            Mode local : aucun compte n’est connecté, seules les données de cet appareil sont
            exportées.
          </AppText>
        ) : null}

        {payload && payload.cloud.status === 'no_consent' ? (
          <View
            testID="export-cloud-no-consent"
            style={[
              styles.feedback,
              {
                padding: spacing[12],
                borderRadius: radii.xl,
                backgroundColor: colors.surface2,
              },
            ]}>
            <AppText variant="footnote" color="text2" style={{ lineHeight: 18 }}>
              Connecté, données du compte non incluses sans consentement : seules les données de cet
              appareil et la preuve locale de consentement sont exportées.
            </AppText>
          </View>
        ) : null}

        {payload && payload.cloud.status === 'unavailable' ? (
          <View
            testID="export-cloud-warning"
            style={[
              styles.feedback,
              {
                padding: spacing[12],
                borderRadius: radii.xl,
                backgroundColor: colors.surface2,
              },
            ]}>
            <AppText variant="footnote" color="text2" style={{ lineHeight: 18 }}>
              Export local uniquement : {payload.cloud.message} Les données du compte nécessitent
              une connexion internet.
            </AppText>
          </View>
        ) : null}

        {shareStatus ? (
          <View
            testID="export-share-status"
            style={[
              styles.feedback,
              {
                padding: spacing[12],
                borderRadius: radii.xl,
                backgroundColor: colors.successSoft,
              },
            ]}>
            <AppText variant="callout" style={{ fontWeight: '600' }}>
              {shareStatus}
            </AppText>
          </View>
        ) : null}

        {fallbackMessage ? (
          <View
            testID="export-fallback-message"
            style={[
              styles.feedback,
              {
                padding: spacing[12],
                borderRadius: radii.xl,
                backgroundColor: colors.surface2,
              },
            ]}>
            <AppText variant="footnote" color="text2" style={{ lineHeight: 18 }}>
              {fallbackMessage}
            </AppText>
          </View>
        ) : null}

        {copyStatus ? (
          <View
            testID="export-copy-status"
            style={[
              styles.feedback,
              {
                padding: spacing[12],
                borderRadius: radii.xl,
                backgroundColor: colors.surface2,
              },
            ]}>
            <AppText variant="footnote" color="text2" style={{ lineHeight: 18 }}>
              {copyStatus}
            </AppText>
          </View>
        ) : null}

        {showJson && payload ? (
          <>
            <AppText variant="subhead" color="text2">
              Contenu JSON (appui long pour copier)
            </AppText>
            <TextInput
              value={json}
              editable={false}
              multiline
              accessibilityLabel="JSON de l’export"
              testID="export-json-fallback"
              style={[
                styles.jsonInput,
                {
                  padding: spacing[12],
                  borderRadius: radii.xl,
                  borderColor: theme.highContrast ? colors.lineStrong : colors.line,
                  backgroundColor: colors.surface2,
                  color: colors.text,
                },
              ]}
            />
          </>
        ) : null}

        <View style={{ gap: spacing[8] }}>
          <Button
            label={sharing ? 'Préparation du partage…' : 'Partager le fichier'}
            onPress={() => {
              void handleShare();
            }}
            disabled={!payload || preparing || sharing}
            block
            testID="export-share-button"
            accessibilityHint="Ouvre la feuille de partage système avec le fichier JSON"
          />
          <Button
            label="Copier le JSON"
            variant="soft"
            onPress={() => {
              void handleCopyJson();
            }}
            disabled={!payload || preparing}
            block
            testID="export-copy-button"
            accessibilityHint="Copie le contenu JSON de l’export dans le presse-papiers"
          />
          <Button
            label={showJson ? 'Masquer le JSON' : 'Afficher le JSON'}
            variant="soft"
            onPress={() => setShowJson((current) => !current)}
            disabled={!payload || preparing}
            block
            testID="export-toggle-json-button"
          />
          <Button
            label="Fermer"
            variant="quiet"
            onPress={onClose}
            block
            testID="export-close-button"
          />
        </View>
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    minHeight: 30,
  },
  feedback: {
    borderWidth: 0,
  },
  jsonInput: {
    borderWidth: 1,
    fontSize: 12,
    lineHeight: 17,
    minHeight: 180,
    maxHeight: 280,
    textAlignVertical: 'top',
  },
});
