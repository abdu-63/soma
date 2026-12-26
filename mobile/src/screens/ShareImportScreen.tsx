import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, StyleSheet, TextInput, View } from 'react-native';

import { MAX_USER_PROGRAMS } from '@/domain';
import { formatLegalDate } from '@/legal';
import { SHARE_ERRORS, formatShareCode, normalizeShareToken, shareService } from '@/share';
import type { ShareImportPreview, ShareService } from '@/share';
import { useTheme } from '@/theme';
import { AppText, Button, IconButton, Screen, ScreenHeader, Surface } from '@/ui';

import { importSharedProgram, useAppState } from './appState';

export interface ShareImportScreenProps {
  /** Jeton ou lien reçu par deep link / lien universel (optionnel). */
  initialToken?: string | null;
  onClose?: () => void;
  /** Ouvre le programme importé dans « Mes programmes ». */
  onImported?: (programId: string) => void;
  /** Service injectable pour les tests ; instance partagée par défaut. */
  service?: ShareService;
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

function formatIsoDate(value: string | null): string {
  if (!value) return 'Sans expiration';
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? formatLegalDate(timestamp) : '—';
}

function initialInputValue(initialToken?: string | null): string {
  if (!initialToken) return '';
  const normalized = normalizeShareToken(initialToken);
  return normalized ? formatShareCode(normalized) : initialToken.trim();
}

/**
 * Écran d'import d'un programme partagé (P4.2) : saisie d'un code ou lien,
 * résolution via la RPC publique (compte facultatif), aperçu du programme
 * (séances, exercices du catalogue, compteurs, expiration, déjà importé), puis
 * import en copie locale dans « Mes programmes ».
 */
export function ShareImportScreen({
  initialToken,
  onClose,
  onImported,
  service,
  now = Date.now,
}: ShareImportScreenProps) {
  const { theme } = useTheme();
  const { colors, radii, spacing } = theme;
  const activeService = service ?? shareService;
  const state = useAppState();
  const [input, setInput] = useState(() => initialInputValue(initialToken));
  const [resolving, setResolving] = useState(false);
  const [preview, setPreview] = useState<ShareImportPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importedProgram, setImportedProgram] = useState<{ id: string; name: string } | null>(null);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const autoResolvedRef = useRef<string | null>(null);
  const requestIdRef = useRef(0);
  const resolvingRef = useRef(false);
  const importingRef = useRef(false);
  const limitReached = state.programs.length >= MAX_USER_PROGRAMS;

  const cancelPendingResolve = () => {
    requestIdRef.current += 1;
    resolvingRef.current = false;
    setResolving(false);
  };

  const resolveInput = useCallback(
    async (raw: string) => {
      if (resolvingRef.current) return;
      const candidate = raw.trim();
      const requestId = requestIdRef.current + 1;
      requestIdRef.current = requestId;
      setImportError(null);
      setImportedProgram(null);
      setImportNotice(null);
      if (candidate.length === 0) {
        setPreview(null);
        setError(SHARE_ERRORS.malformedLink);
        return;
      }
      resolvingRef.current = true;
      setResolving(true);
      setError(null);
      try {
        const result = await activeService.resolveShare(candidate);
        if (requestId !== requestIdRef.current) return;
        if (result.ok) {
          setPreview(result.preview);
        } else {
          setPreview(null);
          setError(result.error);
        }
      } catch {
        if (requestId !== requestIdRef.current) return;
        setPreview(null);
        setError(SHARE_ERRORS.network);
      } finally {
        if (requestId === requestIdRef.current) {
          resolvingRef.current = false;
          setResolving(false);
        }
      }
    },
    [activeService]
  );

  useEffect(() => {
    if (!initialToken) return;
    let active = true;
    const tokenKey = initialToken;
    void (async () => {
      await Promise.resolve();
      if (!active) return;
      setInput(initialInputValue(tokenKey));
      cancelPendingResolve();
      if (autoResolvedRef.current === tokenKey) return;
      autoResolvedRef.current = tokenKey;
      await resolveInput(tokenKey);
    })();
    return () => {
      active = false;
    };
  }, [initialToken, resolveInput]);

  const handleImport = async () => {
    if (!preview || importingRef.current) return;
    importingRef.current = true;
    setImporting(true);
    setImportError(null);
    const result = importSharedProgram(preview.payload, now());
    if (!result.ok || !result.program) {
      importingRef.current = false;
      setImporting(false);
      setImportError(result.ok ? SHARE_ERRORS.invalidLink : result.error);
      return;
    }
    const program = result.program;
    try {
      await activeService.completeImport(preview, program.id);
    } catch {
      // La copie locale reste valide même si la trace d'import échoue.
    }
    importingRef.current = false;
    setImporting(false);
    setImportedProgram({ id: program.id, name: program.name });
    setPreview((current) => (current ? { ...current, alreadyImported: true } : current));
    const message = `Programme importé dans « Mes programmes » : ${program.name}.`;
    setImportNotice(message);
    announce(message);
  };

  const handleReset = () => {
    cancelPendingResolve();
    setInput('');
    setPreview(null);
    setError(null);
    setImportError(null);
    setImportedProgram(null);
    setImportNotice(null);
  };

  const fieldBorder = theme.highContrast ? colors.lineStrong : colors.line;

  return (
    <Screen testID="screen-share-import">
      {onClose ? (
        <View style={{ alignItems: 'flex-start', marginBottom: spacing[8] }}>
          <IconButton
            icon="arrow-back"
            accessibilityLabel="Retour"
            onPress={onClose}
            testID="share-import-back-button"
          />
        </View>
      ) : null}
      <ScreenHeader eyebrow="Soma" title="Importer un partage" icon="download-outline" />
      <AppText
        variant="callout"
        color="text2"
        style={{ marginTop: spacing[12], marginHorizontal: spacing[4], lineHeight: 20 }}>
        Colle un lien de partage ou saisis le code reçu. L’import crée une copie dans « Mes
        programmes », sans compte obligatoire.
      </AppText>

      <Surface padding={16} radius="3xl" style={{ marginTop: spacing[16], gap: spacing[10] }}>
        <AppText variant="subhead" color="text2">
          Code ou lien de partage
        </AppText>
        <TextInput
          value={input}
          onChangeText={(value) => {
            cancelPendingResolve();
            setInput(value);
            if (error) setError(null);
          }}
          autoCapitalize="characters"
          autoCorrect={false}
          placeholder="XXXX-XXXX-… ou lien"
          placeholderTextColor={colors.text3}
          accessibilityLabel="Code ou lien de partage"
          testID="share-import-input"
          returnKeyType="done"
          onSubmitEditing={() => {
            void resolveInput(input);
          }}
          style={[
            styles.input,
            {
              paddingHorizontal: spacing[12],
              paddingVertical: spacing[10],
              borderRadius: radii.lg,
              borderColor: fieldBorder,
              backgroundColor: colors.surface2,
              color: colors.text,
            },
          ]}
        />
        <Button
          label={resolving ? 'Recherche du programme…' : 'Voir le programme'}
          onPress={() => {
            void resolveInput(input);
          }}
          disabled={resolving || input.trim().length === 0}
          block
          testID="resolve-share-button"
        />
      </Surface>

      {error ? (
        <Surface
          padding={14}
          radius="2xl"
          tone="muted"
          testID="share-import-error"
          style={{ marginTop: spacing[12] }}>
          <AppText variant="callout" color="danger" style={{ fontWeight: '600' }}>
            {error}
          </AppText>
        </Surface>
      ) : null}

      {preview ? (
        <>
          <Surface
            padding={18}
            radius="3xl"
            testID="share-import-preview"
            style={{ marginTop: spacing[14], gap: spacing[10] }}>
            <AppText variant="eyebrow" color="text3">
              Programme partagé
            </AppText>
            <AppText
              variant="headline"
              accessibilityRole="header"
              testID="share-preview-name"
              style={{ fontSize: 22, lineHeight: 26, fontWeight: '800' }}>
              {preview.programName}
            </AppText>
            <AppText variant="footnote" color="text3" testID="share-preview-meta">
              {`${preview.details.sessionCount} ${
                preview.details.sessionCount > 1 ? 'séances' : 'séance'
              } · ${preview.details.exerciseCount} ${
                preview.details.exerciseCount > 1 ? 'exercices' : 'exercice'
              } · ${preview.details.setCount} ${preview.details.setCount > 1 ? 'séries' : 'série'}`}
            </AppText>
            <AppText variant="footnote" color="text3" testID="share-preview-dates">
              {`Partagé le ${formatIsoDate(preview.createdAt)} · ${
                preview.expiresAt
                  ? `expire le ${formatIsoDate(preview.expiresAt)}`
                  : 'sans expiration'
              }`}
            </AppText>
            {preview.alreadyImported ? (
              <Surface padding={10} radius="xl" tone="muted" testID="share-import-already">
                <AppText variant="footnote" color="text2" style={{ lineHeight: 18 }}>
                  Tu as déjà importé ce programme. Tu peux l’importer à nouveau en copie.
                </AppText>
              </Surface>
            ) : null}
            {preview.details.retiredExerciseCount > 0 ? (
              <Surface padding={10} radius="xl" tone="muted" testID="share-preview-retired">
                <AppText variant="footnote" color="text2" style={{ lineHeight: 18 }}>
                  {`${preview.details.retiredExerciseCount} ${
                    preview.details.retiredExerciseCount > 1
                      ? 'exercices ne sont plus'
                      : 'exercice n’est plus'
                  } dans ton catalogue : il sera importé comme « Exercice retiré du catalogue » (tu pourras le remplacer ou le retirer).`}
                </AppText>
              </Surface>
            ) : null}

            <View style={{ gap: spacing[12] }}>
              {preview.details.sessions.map((session, sessionIndex) => (
                <View
                  key={`${session.name}-${sessionIndex}`}
                  testID={`share-preview-session-${sessionIndex}`}>
                  <AppText variant="bodyStrong" style={{ fontSize: 15, fontWeight: '700' }}>
                    {session.name}
                  </AppText>
                  {session.exercises.length === 0 ? (
                    <AppText variant="footnote" color="text3" style={{ marginTop: 4 }}>
                      Séance vide.
                    </AppText>
                  ) : (
                    <View style={{ marginTop: spacing[6], gap: spacing[6] }}>
                      {session.exercises.map((exercise, exerciseIndex) => (
                        <View
                          key={`${exercise.exerciseId}-${exerciseIndex}`}
                          testID={`share-preview-exercise-${sessionIndex}-${exerciseIndex}`}
                          style={styles.exerciseRow}>
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <AppText
                              variant="callout"
                              color={exercise.inCatalog ? 'text' : 'danger'}
                              style={{ fontWeight: '600' }}>
                              {exercise.name}
                            </AppText>
                            <AppText variant="footnote" color="text3" style={{ marginTop: 2 }}>
                              {`${exercise.sets} × ${exercise.reps} · repos ${exercise.rest} s`}
                            </AppText>
                          </View>
                        </View>
                      ))}
                    </View>
                  )}
                </View>
              ))}
            </View>

            <AppText variant="footnote" color="text3" style={{ lineHeight: 18 }}>
              Aucune donnée personnelle n’est incluse dans le lien. L’import crée une copie
              modifiable dans « Mes programmes » : elle reste utilisable même si le lien est révoqué
              ensuite.
            </AppText>
          </Surface>

          {limitReached ? (
            <AppText
              variant="footnote"
              color="danger"
              testID="share-import-limit"
              style={{ marginTop: spacing[10], marginHorizontal: spacing[4], lineHeight: 18 }}>
              Limite de {MAX_USER_PROGRAMS} programmes personnalisés atteinte. Supprime un programme
              avant d’importer cette copie.
            </AppText>
          ) : null}

          {importError ? (
            <Surface
              padding={14}
              radius="2xl"
              tone="muted"
              testID="share-import-error-limit"
              style={{ marginTop: spacing[10] }}>
              <AppText variant="callout" color="danger" style={{ fontWeight: '600' }}>
                {importError}
              </AppText>
            </Surface>
          ) : null}

          {importedProgram ? (
            <Surface
              padding={16}
              radius="3xl"
              testID="share-import-success"
              style={{ marginTop: spacing[12], gap: spacing[10] }}>
              <AppText variant="callout" style={{ fontWeight: '700' }}>
                {importNotice ?? 'Programme importé.'}
              </AppText>
              <AppText variant="footnote" color="text2" style={{ lineHeight: 18 }}>
                Ta copie est enregistrée dans « Mes programmes ». Le lien d’origine et les autres
                copies ne sont pas modifiés.
              </AppText>
              {onImported ? (
                <Button
                  label="Voir le programme"
                  onPress={() => onImported(importedProgram.id)}
                  block
                  testID="share-import-open-program"
                />
              ) : null}
              <Button
                label="Importer un autre lien"
                variant="soft"
                onPress={handleReset}
                block
                testID="share-import-reset-button"
              />
            </Surface>
          ) : (
            <Button
              label={
                importing
                  ? 'Import en cours…'
                  : preview.alreadyImported
                    ? 'Importer à nouveau en copie'
                    : 'Importer dans mes programmes'
              }
              onPress={() => {
                void handleImport();
              }}
              disabled={importing || limitReached}
              accessibilityHint="Ajoute une copie de ce programme dans Mes programmes"
              block
              testID="import-share-button"
              style={{ marginTop: spacing[12] }}
            />
          )}
        </>
      ) : null}

      <View style={{ height: spacing[20] }} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  input: {
    borderWidth: 1,
    fontSize: 15,
    minHeight: 46,
  },
  exerciseRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
});
