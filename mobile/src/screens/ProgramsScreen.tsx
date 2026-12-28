import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import {
  MAX_PROGRAM_NAME_LENGTH,
  MAX_USER_PROGRAMS,
  countProgramExercises,
  countProgramSets,
  resolvePrograms,
  suggestProgramName,
} from '@/domain';
import type { ResolvedProgram } from '@/domain';
import { showToast, useToastMessage } from '@/player/notices';
import { shareService as defaultShareService, type ShareService } from '@/share';
import { useTheme } from '@/theme';
import {
  AppText,
  Button,
  ConfirmDialog,
  IconButton,
  PromptDialog,
  Screen,
  Surface,
  Toast,
} from '@/ui';

import {
  createCustomProgram,
  deleteCustomProgram,
  duplicateCustomProgram,
  moveCustomProgram,
  renameCustomProgram,
  useAppState,
} from './appState';

export interface ProgramsScreenProps {
  onOpenProgram?: (programId: string) => void;
  onBack?: () => void;
  /** Ouvre l'écran d'import d'un programme partagé (code ou lien). */
  onImportShared?: () => void;
  /** Service de partage injectable pour les tests (révocation à la suppression). */
  shareService?: ShareService;
}

type PromptState =
  | { mode: 'create'; initialValue: string }
  | { mode: 'rename'; programId: string; initialValue: string };

function pluralize(count: number, singular: string, plural: string): string {
  return `${count} ${count > 1 ? plural : singular}`;
}

function SectionHead({ title, count }: { title: string; count?: string }) {
  const { theme } = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'baseline',
        justifyContent: 'space-between',
        gap: 4,
        marginTop: theme.spacing[26],
        marginHorizontal: theme.spacing[4],
        marginBottom: theme.spacing[12],
      }}>
      <AppText
        variant="title"
        accessibilityRole="header"
        style={{ fontSize: 22, lineHeight: 25, letterSpacing: -0.6 }}>
        {title}
      </AppText>
      {count ? (
        <AppText variant="footnote" color="text3">
          {count}
        </AppText>
      ) : null}
    </View>
  );
}

interface ProgramCardProps {
  program: ResolvedProgram;
  index?: number;
  total?: number;
  onOpen: () => void;
  onDuplicate: () => void;
  onRename?: () => void;
  onDelete?: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
}

interface ProgramMoveButtonProps {
  icon: 'chevron-up' | 'chevron-down';
  label: string;
  accessibilityLabel: string;
  disabled: boolean;
  onPress: () => void;
  testID: string;
}

function ProgramMoveButton({
  icon,
  label,
  accessibilityLabel,
  disabled,
  onPress,
  testID,
}: ProgramMoveButtonProps) {
  const { theme, accessibility } = useTheme();
  const { colors, radii } = theme;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [
        styles.reorderButton,
        {
          borderRadius: radii.sm,
          backgroundColor: colors.surface2,
          borderColor: theme.highContrast ? colors.lineStrong : colors.line,
        },
        disabled && styles.disabled,
        pressed && !accessibility.reduceMotion && styles.pressed,
      ]}>
      <Ionicons
        name={icon}
        size={16}
        color={disabled ? colors.text3 : colors.text2}
        accessible={false}
      />
      <AppText variant="footnote" color="text2" style={{ fontWeight: '700' }}>
        {label}
      </AppText>
    </Pressable>
  );
}

function ProgramCard({
  program,
  index = 0,
  total = 1,
  onOpen,
  onDuplicate,
  onRename,
  onDelete,
  onMoveUp,
  onMoveDown,
}: ProgramCardProps) {
  const { theme } = useTheme();
  const { colors, radii, spacing } = theme;
  const exerciseCount = countProgramExercises(program);
  const setCount = countProgramSets(program);
  const isPreset = program.kind === 'preset';
  const kindLabel = isPreset ? 'Prédéfini' : 'Personnalisé';
  const meta = `${pluralize(program.sessions.length, 'séance', 'séances')} · ${pluralize(
    exerciseCount,
    'exercice',
    'exercices'
  )} · ${pluralize(setCount, 'série', 'séries')}`;

  return (
    <Surface
      padding={0}
      radius="3xl"
      testID={`program-card-${program.id}`}
      style={{ overflow: 'hidden' }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Ouvrir ${program.name}, ${kindLabel}, ${meta}`}
        accessibilityHint={meta}
        onPress={onOpen}
        testID={`open-program-${program.id}`}
        style={({ pressed }) => [
          styles.cardMain,
          {
            padding: 18,
            backgroundColor: pressed ? colors.surface2 : 'transparent',
          },
        ]}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={styles.titleRow}>
            <AppText variant="headline" style={styles.title} accessible={false}>
              {program.name}
            </AppText>
            <View
              style={[
                styles.badge,
                {
                  backgroundColor: colors.surface2,
                  borderRadius: radii.pill,
                },
              ]}>
              <AppText variant="chip" color="text2" accessible={false}>
                {kindLabel}
              </AppText>
            </View>
          </View>
          <AppText
            variant="footnote"
            color="text3"
            style={{ marginTop: spacing[6] }}
            accessible={false}>
            {meta}
          </AppText>
        </View>
        <View
          accessible={false}
          style={[
            styles.openPill,
            { backgroundColor: colors.accentFill, borderRadius: radii.pill },
          ]}>
          <AppText variant="chip" color="accentContrast">
            Ouvrir
          </AppText>
        </View>
      </Pressable>

      <View
        style={[
          styles.footer,
          {
            borderTopWidth: 1,
            borderTopColor: colors.line,
            paddingHorizontal: spacing[10],
            paddingVertical: spacing[8],
          },
        ]}>
        {!isPreset && onMoveUp && onMoveDown ? (
          <View style={styles.reorderRow}>
            <ProgramMoveButton
              icon="chevron-up"
              label="Monter"
              accessibilityLabel={`Monter ${program.name}`}
              disabled={index === 0}
              onPress={onMoveUp}
              testID={`move-up-program-${program.id}`}
            />
            <ProgramMoveButton
              icon="chevron-down"
              label="Descendre"
              accessibilityLabel={`Descendre ${program.name}`}
              disabled={index === total - 1}
              onPress={onMoveDown}
              testID={`move-down-program-${program.id}`}
            />
          </View>
        ) : null}
        <View style={styles.actions}>
          <IconButton
            icon="copy-outline"
            accessibilityLabel={`Dupliquer ${program.name}`}
            accessibilityHint="Crée une copie modifiable de ce programme"
            onPress={onDuplicate}
            testID={`duplicate-program-${program.id}`}
          />
          {!isPreset && onRename && onDelete ? (
            <>
              <IconButton
                icon="pencil-outline"
                accessibilityLabel={`Renommer ${program.name}`}
                onPress={onRename}
                testID={`rename-program-${program.id}`}
              />
              <IconButton
                icon="trash-outline"
                tone="danger"
                accessibilityLabel={`Supprimer ${program.name}`}
                onPress={onDelete}
                testID={`delete-program-${program.id}`}
              />
            </>
          ) : null}
        </View>
      </View>
    </Surface>
  );
}

export function ProgramsScreen({
  onOpenProgram,
  onBack,
  onImportShared,
  shareService,
}: ProgramsScreenProps = {}) {
  const { theme, accessibility } = useTheme();
  const { colors, spacing } = theme;
  const state = useAppState();
  const toastMessage = useToastMessage();
  const [prompt, setPrompt] = useState<PromptState | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ResolvedProgram | null>(null);

  const programs = resolvePrograms(state.programs);
  const presetPrograms = programs.filter((program) => program.kind === 'preset');
  const customPrograms = programs.filter((program) => program.kind !== 'preset');
  const canCreate = state.programs.length < MAX_USER_PROGRAMS;
  const customCount = customPrograms.length
    ? pluralize(customPrograms.length, 'programme', 'programmes')
    : '';

  const handleCreate = (value: string): string | null => {
    const result = createCustomProgram(value);
    if (!result.ok) return result.error;
    setPrompt(null);
    showToast('Programme créé');
    return null;
  };

  const handleRename = (value: string): string | null => {
    if (!prompt || prompt.mode !== 'rename') return null;
    const result = renameCustomProgram(prompt.programId, value);
    if (!result.ok) return result.error;
    setPrompt(null);
    showToast('Programme renommé');
    return null;
  };

  const handleDuplicate = (program: ResolvedProgram) => {
    const result = duplicateCustomProgram(program.id);
    if (!result.ok) {
      showToast(result.error);
      return;
    }
    showToast('Programme dupliqué');
  };

  const handleDelete = () => {
    if (!deleteTarget) return;
    const deletedProgramId = deleteTarget.id;
    const result = deleteCustomProgram(deletedProgramId);
    setDeleteTarget(null);
    if (!result.ok) {
      showToast(result.error);
      return;
    }
    showToast('Programme supprimé');
    void (async () => {
      try {
        const revocation = await (shareService ?? defaultShareService).revokeProgramShares(
          deletedProgramId
        );
        if (revocation.ok && revocation.revoked > 0) {
          showToast(
            `Programme supprimé · ${revocation.revoked} lien${
              revocation.revoked > 1 ? 's' : ''
            } de partage révoqué${revocation.revoked > 1 ? 's' : ''}`
          );
        }
      } catch {
        // La suppression locale reste valide si la révocation distante échoue.
      }
    })();
  };

  const handleMove = (program: ResolvedProgram, direction: 'up' | 'down') => {
    const result = moveCustomProgram(program.id, direction);
    if (!result.ok) {
      showToast(result.error);
      return;
    }
    showToast('Ordre des programmes mis à jour');
  };

  return (
    <>
      <Screen testID="screen-programs">
        {onBack ? (
          <View style={{ alignItems: 'flex-start', marginBottom: spacing[8] }}>
            <IconButton
              icon="arrow-back"
              accessibilityLabel="Retour"
              onPress={onBack}
              testID="programs-back-button"
            />
          </View>
        ) : null}
        <View style={[styles.header, { paddingHorizontal: spacing[4], paddingTop: spacing[4] }]}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <AppText variant="eyebrow" color="text3">
              Soma
            </AppText>
            <AppText
              variant="pageTitle"
              accessibilityRole="header"
              style={{ marginTop: spacing[2] }}>
              Programmes
            </AppText>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Créer un programme"
            accessibilityHint="Ouvre le dialogue de création d’un programme"
            accessibilityState={{ disabled: !canCreate }}
            disabled={!canCreate}
            onPress={() =>
              setPrompt({ mode: 'create', initialValue: suggestProgramName(state.programs) })
            }
            testID="create-program-button"
            style={({ pressed }) => [
              styles.headerButton,
              {
                backgroundColor: pressed ? colors.surface2 : colors.surface,
                borderColor: theme.highContrast ? colors.lineStrong : colors.line,
                marginBottom: spacing[2],
              },
              theme.shadows.sm,
              !canCreate && styles.disabled,
              pressed && !accessibility.reduceMotion && styles.headerButtonPressed,
              pressed && accessibility.reduceMotion && styles.pressedReduced,
            ]}>
            <Ionicons name="add" size={24} color={colors.text} accessible={false} />
          </Pressable>
        </View>
        <AppText
          variant="callout"
          color="text2"
          style={{ marginTop: spacing[12], marginHorizontal: spacing[4] }}>
          Organise tes séances. Sans compte, tout reste sur ton appareil ; avec un compte
          consentant, tes programmes sont synchronisés.
        </AppText>
        <Button
          label="Importer un programme partagé"
          variant="soft"
          icon={
            <Ionicons name="download-outline" size={17} color={colors.text} accessible={false} />
          }
          onPress={onImportShared}
          accessibilityHint="Ouvre la saisie d’un code ou d’un lien de partage"
          testID="import-shared-program-button"
          block
          style={{ marginTop: spacing[12], marginHorizontal: spacing[4] }}
        />

        <SectionHead title="Programmes prédéfinis" count={`${presetPrograms.length} programmes`} />
        <View style={{ gap: spacing[12] }}>
          {presetPrograms.map((program) => (
            <ProgramCard
              key={program.id}
              program={program}
              onOpen={() => onOpenProgram?.(program.id)}
              onDuplicate={() => handleDuplicate(program)}
            />
          ))}
        </View>

        <SectionHead title="Mes programmes" count={customCount} />
        {customPrograms.length === 0 ? (
          <Surface
            padding={20}
            radius="4xl"
            testID="custom-programs-empty"
            style={{ alignItems: 'center' }}>
            <View
              accessible={false}
              style={[styles.emptyIcon, { backgroundColor: colors.surface2 }]}>
              <Ionicons name="albums-outline" size={22} color={colors.text3} accessible={false} />
            </View>
            <AppText
              variant="bodyStrong"
              align="center"
              style={{ marginTop: spacing[12], fontSize: 15, fontWeight: '700' }}>
              Aucun programme personnalisé
            </AppText>
            <AppText
              variant="footnote"
              color="text3"
              align="center"
              style={{ marginTop: spacing[4], lineHeight: 20, maxWidth: 270 }}>
              Crée ton premier programme ou duplique un programme prédéfini pour repartir de sa
              structure.
            </AppText>
            <Button
              label="Créer un programme"
              onPress={() =>
                setPrompt({ mode: 'create', initialValue: suggestProgramName(state.programs) })
              }
              disabled={!canCreate}
              block
              style={{ marginTop: spacing[16] }}
            />
            {!canCreate ? (
              <AppText variant="footnote" color="text3" style={{ marginTop: spacing[8] }}>
                Limite de {MAX_USER_PROGRAMS} programmes personnalisés atteinte.
              </AppText>
            ) : null}
          </Surface>
        ) : (
          <>
            <View style={{ gap: spacing[12] }}>
              {customPrograms.map((program, index) => (
                <ProgramCard
                  key={program.id}
                  program={program}
                  index={index}
                  total={customPrograms.length}
                  onOpen={() => onOpenProgram?.(program.id)}
                  onDuplicate={() => handleDuplicate(program)}
                  onRename={() =>
                    setPrompt({
                      mode: 'rename',
                      programId: program.id,
                      initialValue: program.name,
                    })
                  }
                  onDelete={() => setDeleteTarget(program)}
                  onMoveUp={() => handleMove(program, 'up')}
                  onMoveDown={() => handleMove(program, 'down')}
                />
              ))}
            </View>
            {!canCreate ? (
              <AppText
                variant="footnote"
                color="text3"
                align="center"
                style={{ marginTop: spacing[8] }}>
                Limite de {MAX_USER_PROGRAMS} programmes personnalisés atteinte.
              </AppText>
            ) : null}
          </>
        )}

        <View style={{ height: spacing[20] }} />
      </Screen>

      <PromptDialog
        visible={prompt?.mode === 'create'}
        title="Nouveau programme"
        description={`Choisis un nom de ${MAX_PROGRAM_NAME_LENGTH} caractères maximum.`}
        inputLabel="Nom du programme"
        initialValue={prompt?.mode === 'create' ? prompt.initialValue : ''}
        confirmLabel="Créer"
        placeholder="Nom du programme"
        onCancel={() => setPrompt(null)}
        onConfirm={handleCreate}
        testID="create-program-dialog"
      />

      <PromptDialog
        visible={prompt?.mode === 'rename'}
        title="Renommer le programme"
        description={`Choisis un nom de ${MAX_PROGRAM_NAME_LENGTH} caractères maximum.`}
        inputLabel="Nom du programme"
        initialValue={prompt?.mode === 'rename' ? prompt.initialValue : ''}
        confirmLabel="Enregistrer"
        onCancel={() => setPrompt(null)}
        onConfirm={handleRename}
        testID="rename-program-dialog"
      />

      <ConfirmDialog
        visible={deleteTarget !== null}
        title={deleteTarget ? `Supprimer « ${deleteTarget.name} » ?` : ''}
        description="Le programme et toutes ses séances seront supprimés définitivement. Cette action est irréversible."
        confirmLabel="Supprimer"
        cancelLabel="Annuler"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        testID="delete-program-dialog"
      />

      <Toast message={toastMessage} />
    </>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 16,
  },
  headerButton: {
    flexShrink: 0,
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerButtonPressed: {
    transform: [{ scale: 0.94 }],
  },
  cardMain: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  titleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    flexShrink: 1,
    fontSize: 20,
    lineHeight: 24,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  badge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  openPill: {
    minHeight: 32,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footer: {
    gap: 8,
  },
  reorderRow: {
    flexDirection: 'row',
    gap: 8,
  },
  reorderButton: {
    minHeight: 44,
    minWidth: 44,
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 10,
    borderWidth: 1,
  },
  disabled: {
    opacity: 0.4,
  },
  pressed: {
    opacity: 0.78,
  },
  pressedReduced: {
    opacity: 0.72,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
  },
  emptyIcon: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
