import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import {
  MAX_SESSIONS_PER_PROGRAM,
  countProgramExercises,
  countProgramSets,
  findCatalogExercise,
  findResolvedProgram,
  presetProgramNote,
  resolveWorkoutSession,
} from '@/domain';
import type { CustomProgramSession, ResolvedProgram } from '@/domain';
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
  ScreenHeader,
  Surface,
  Toast,
} from '@/ui';

import { ShareProgramSheet, type ShareMessageFn } from './ShareProgramSheet';
import {
  addCustomProgramSession,
  deleteCustomProgram,
  deleteCustomProgramSession,
  duplicateCustomProgram,
  duplicateCustomProgramSession,
  moveCustomProgramSession,
  renameCustomProgram,
  selectProgramSession,
  startOrResumeWorkout,
  useAppState,
} from './appState';

export interface ProgramDetailScreenProps {
  programId: string;
  onBack?: () => void;
  /** Ouvre le lecteur pour une séance du programme prédéfini ou personnalisé. */
  onStartSession?: (sessionId: string) => void;
  /** Ouvre l'éditeur de séance d'un programme personnalisé. */
  onEditSession?: (sessionId: string) => void;
  /** Ouvre l'écran Compte depuis la feuille de partage (connexion / consentement). */
  onOpenAccount?: () => void;
  /** Service de partage injectable pour les tests ; instance partagée par défaut. */
  shareService?: ShareService;
  /** Feuille de partage système injectable pour les tests. */
  shareFn?: ShareMessageFn;
}

function pluralize(count: number, singular: string, plural: string): string {
  return `${count} ${count > 1 ? plural : singular}`;
}

interface DangerButtonProps {
  label: string;
  accessibilityLabel: string;
  accessibilityHint?: string;
  onPress: () => void;
  disabled?: boolean;
  testID?: string;
}

function DangerButton({
  label,
  accessibilityLabel,
  accessibilityHint,
  onPress,
  disabled = false,
  testID,
}: DangerButtonProps) {
  const { theme } = useTheme();
  const { colors, radii, spacing, touchTargets } = theme;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [
        styles.dangerButton,
        {
          minHeight: touchTargets.button,
          paddingHorizontal: spacing[16],
          borderRadius: radii.pill,
          backgroundColor: pressed ? colors.surface2 : colors.dangerSoft,
          borderColor: theme.highContrast ? colors.lineStrong : colors.line,
        },
        disabled && styles.dangerButtonDisabled,
      ]}>
      <Ionicons name="trash-outline" size={17} color={colors.danger} accessible={false} />
      <AppText variant="callout" color="danger" style={{ fontWeight: '700' }}>
        {label}
      </AppText>
    </Pressable>
  );
}

function programSummary(program: ResolvedProgram): string {
  return `${pluralize(program.sessions.length, 'séance', 'séances')} · ${pluralize(
    countProgramExercises(program),
    'exercice',
    'exercices'
  )} · ${pluralize(countProgramSets(program), 'série', 'séries')}`;
}

function SessionExercises({ session }: { session: CustomProgramSession }) {
  const { theme } = useTheme();
  const { colors, spacing } = theme;

  if (session.exercises.length === 0) {
    return (
      <View
        style={[
          styles.emptySession,
          {
            marginTop: spacing[12],
            padding: spacing[14],
            borderRadius: theme.radii.lg,
            backgroundColor: colors.surface2,
          },
        ]}>
        <AppText variant="footnote" color="text3" testID={`empty-session-${session.id}`}>
          Séance vide. Les exercices s’ajouteront ici avec l’éditeur de séance.
        </AppText>
      </View>
    );
  }

  return (
    <View style={{ marginTop: spacing[12], gap: spacing[8] }}>
      {session.exercises.map((exercise, index) => {
        const catalogExercise = findCatalogExercise(exercise.exerciseId);
        const name = catalogExercise?.name ?? 'Exercice retiré du catalogue';
        const meta = `${exercise.sets} × ${exercise.reps} · repos ${exercise.rest} s`;
        return (
          <View
            key={exercise.id}
            accessible
            accessibilityLabel={`${index + 1}. ${name}, ${exercise.sets} séries de ${
              exercise.reps
            }, repos ${exercise.rest} secondes`}
            testID={`session-exercise-${session.id}-${exercise.id}`}
            style={styles.exerciseRow}>
            <View
              accessible={false}
              style={[
                styles.exerciseNumber,
                { backgroundColor: colors.surface2, borderRadius: theme.radii.pill },
              ]}>
              <AppText
                variant="footnote"
                color="text3"
                accessible={false}
                style={styles.numberText}>
                {index + 1}
              </AppText>
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <AppText
                variant="callout"
                color={catalogExercise ? 'text' : 'danger'}
                style={{ fontWeight: '700' }}
                accessible={false}>
                {name}
              </AppText>
              <AppText variant="footnote" color="text3" accessible={false} style={{ marginTop: 2 }}>
                {meta}
              </AppText>
            </View>
          </View>
        );
      })}
    </View>
  );
}

interface SessionCardProps {
  program: ResolvedProgram;
  session: CustomProgramSession;
  index: number;
  isSelected: boolean;
  isActive: boolean;
  otherSessionActive: boolean;
  estimateMinutes: number;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onSelect: () => void;
  onStart: () => void;
  onEdit: () => void;
}

function SessionCard({
  program,
  session,
  index,
  isSelected,
  isActive,
  otherSessionActive,
  estimateMinutes,
  onMoveUp,
  onMoveDown,
  onDuplicate,
  onDelete,
  onSelect,
  onStart,
  onEdit,
}: SessionCardProps) {
  const { theme } = useTheme();
  const { colors, radii, spacing } = theme;
  const isPreset = program.kind === 'preset';
  const total = program.sessions.length;
  const exerciseCount = session.exercises.length;
  const isEmpty = exerciseCount === 0;
  const lockedByActive = otherSessionActive;
  const canStart = !isEmpty && !lockedByActive;
  const lockedHint = lockedByActive
    ? 'Termine ou abandonne la séance en cours avant d’en commencer une autre'
    : undefined;

  return (
    <Surface
      padding={18}
      radius="3xl"
      testID={`session-card-${session.id}`}
      style={{ gap: spacing[14] }}>
      <View style={styles.sessionTop}>
        <View
          accessible={false}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={styles.dayBlock}>
          <AppText variant="eyebrow" color="text3">
            {`SÉANCE ${index + 1}`}
          </AppText>
          <AppText color="text" style={styles.dayNumber}>
            {index + 1}
          </AppText>
        </View>
        <View accessible={false} style={[styles.dayDivider, { backgroundColor: colors.line }]} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={styles.titleRow}>
            <AppText variant="headline" accessibilityRole="header" style={{ flexShrink: 1 }}>
              {session.name}
            </AppText>
          </View>
          <View style={styles.metaRow}>
            <View style={styles.metaItem}>
              <Ionicons name="barbell-outline" size={13} color={colors.text3} accessible={false} />
              <AppText variant="footnote" color="text3">
                {pluralize(exerciseCount, 'exercice', 'exercices')}
              </AppText>
            </View>
            {exerciseCount > 0 ? (
              <>
                <AppText
                  variant="footnote"
                  color="text3"
                  accessible={false}
                  style={{ marginHorizontal: 2 }}>
                  ·
                </AppText>
                <View style={styles.metaItem}>
                  <Ionicons name="time-outline" size={13} color={colors.text3} accessible={false} />
                  <AppText variant="footnote" color="text3">{`~${estimateMinutes} min`}</AppText>
                </View>
              </>
            ) : null}
          </View>
        </View>
        {isSelected ? (
          <View
            accessible
            accessibilityLabel={`Séance sélectionnée : ${session.name}`}
            testID={`selected-badge-${session.id}`}
            style={[
              styles.selectedBadge,
              { backgroundColor: colors.accentFill, borderRadius: radii.pill },
            ]}>
            <Ionicons name="checkmark" size={18} color={colors.accentContrast} accessible={false} />
          </View>
        ) : null}
      </View>

      <SessionExercises session={session} />

      {isPreset ? (
        <>
          <Button
            label={isActive ? `Reprendre ${session.name}` : `Commencer ${session.name}`}
            variant={lockedByActive ? 'soft' : 'primary'}
            onPress={onStart}
            disabled={lockedByActive}
            accessibilityHint={lockedHint ?? 'Ouvre le lecteur de séance'}
            testID={`start-session-${session.id}`}
            block
          />
          <Button
            label={isSelected ? 'Séance sélectionnée' : 'Choisir cette séance'}
            variant="soft"
            onPress={onSelect}
            disabled={isSelected}
            accessibilityLabel={
              isSelected ? `${session.name} sélectionnée` : `Choisir la séance ${session.name}`
            }
            testID={`select-session-${session.id}`}
            block
          />
          <Button
            label="Modifier la séance"
            variant="soft"
            disabled
            accessibilityHint="Le programme prédéfini est en lecture seule ; duplique-le pour modifier ses séances"
            testID={`edit-session-${session.id}`}
            block
          />
          <AppText variant="footnote" color="text3">
            Programme prédéfini en lecture seule : duplique-le pour modifier ses séances.
          </AppText>
        </>
      ) : (
        <>
          <Button
            label={isActive ? 'Reprendre la séance' : 'Commencer la séance'}
            variant={canStart ? 'primary' : 'soft'}
            onPress={onStart}
            disabled={isEmpty || lockedByActive}
            accessibilityHint={
              lockedByActive
                ? lockedHint
                : isEmpty
                  ? 'Ajoute au moins un exercice pour pouvoir commencer la séance'
                  : 'Ouvre le lecteur de séance'
            }
            testID={`start-custom-session-${session.id}`}
            block
          />
          {isEmpty ? (
            <AppText variant="footnote" color="text3">
              Ajoute au moins un exercice pour commencer cette séance.
            </AppText>
          ) : null}
          <Button
            label={isSelected ? 'Séance sélectionnée' : 'Choisir cette séance'}
            variant={!canStart && !isSelected ? 'primary' : 'soft'}
            onPress={onSelect}
            disabled={isSelected}
            accessibilityLabel={
              isSelected ? `${session.name} sélectionnée` : `Choisir la séance ${session.name}`
            }
            testID={`select-session-${session.id}`}
            block
          />
          <Button
            label="Modifier la séance"
            variant="soft"
            onPress={onEdit}
            accessibilityLabel={`Modifier la séance ${session.name}`}
            accessibilityHint="Ouvre l’éditeur des exercices, séries, répétitions et repos"
            testID={`edit-session-${session.id}`}
            block
          />
          <View style={styles.sessionActions}>
            <IconButton
              icon="chevron-up"
              accessibilityLabel={`Monter ${session.name}`}
              accessibilityHint="Déplace la séance vers le haut"
              onPress={onMoveUp}
              disabled={index === 0}
              testID={`move-up-session-${session.id}`}
            />
            <IconButton
              icon="chevron-down"
              accessibilityLabel={`Descendre ${session.name}`}
              accessibilityHint="Déplace la séance vers le bas"
              onPress={onMoveDown}
              disabled={index === total - 1}
              testID={`move-down-session-${session.id}`}
            />
            <Button
              label="Dupliquer la séance"
              variant="soft"
              onPress={onDuplicate}
              accessibilityLabel={`Dupliquer ${session.name}`}
              testID={`duplicate-session-${session.id}`}
            />
            <DangerButton
              label="Supprimer la séance"
              onPress={onDelete}
              disabled={total <= 1}
              accessibilityLabel={`Supprimer ${session.name}`}
              accessibilityHint={
                total <= 1 ? 'Un programme doit conserver au moins une séance' : undefined
              }
              testID={`delete-session-${session.id}`}
            />
          </View>
        </>
      )}
    </Surface>
  );
}

export function ProgramDetailScreen({
  programId,
  onBack,
  onStartSession,
  onEditSession,
  onOpenAccount,
  shareService,
  shareFn,
}: ProgramDetailScreenProps) {
  const { theme } = useTheme();
  const { colors, spacing } = theme;
  const state = useAppState();
  const toastMessage = useToastMessage();
  const [renameOpen, setRenameOpen] = useState(false);
  const [deleteProgramOpen, setDeleteProgramOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [deleteSessionTarget, setDeleteSessionTarget] = useState<{
    id: string;
    name: string;
  } | null>(null);

  const program = findResolvedProgram(programId, state.programs);

  if (!program) {
    return (
      <>
        <Screen testID="screen-program-detail">
          {onBack ? (
            <View style={{ alignItems: 'flex-start', marginBottom: spacing[8] }}>
              <IconButton
                icon="arrow-back"
                accessibilityLabel="Retour"
                onPress={onBack}
                testID="program-detail-back-button"
              />
            </View>
          ) : null}
          <ScreenHeader eyebrow="Soma" title="Programme" icon="albums-outline" />
          <Surface
            padding={20}
            radius="4xl"
            style={{ alignItems: 'center', marginTop: spacing[20] }}
            testID="program-not-found">
            <Ionicons
              name="alert-circle-outline"
              size={26}
              color={colors.text3}
              accessible={false}
            />
            <AppText
              variant="bodyStrong"
              align="center"
              style={{ marginTop: spacing[10], fontWeight: '700' }}>
              Programme introuvable
            </AppText>
            <AppText variant="footnote" color="text3" align="center" style={{ marginTop: 4 }}>
              Ce programme n’existe plus ou a été supprimé.
            </AppText>
            {onBack ? (
              <Button
                label="Retour aux programmes"
                variant="soft"
                onPress={onBack}
                testID="program-not-found-back"
                block
                style={{ marginTop: spacing[16] }}
              />
            ) : null}
          </Surface>
        </Screen>
        <Toast message={toastMessage} />
      </>
    );
  }

  const isPreset = program.kind === 'preset';
  const canAddSession = program.sessions.length < MAX_SESSIONS_PER_PROGRAM;

  const handleRename = (value: string): string | null => {
    const result = renameCustomProgram(program.id, value);
    if (!result.ok) return result.error;
    setRenameOpen(false);
    showToast('Programme renommé');
    return null;
  };

  const handleDuplicateProgram = () => {
    const result = duplicateCustomProgram(program.id);
    if (!result.ok) {
      showToast(result.error);
      return;
    }
    showToast('Programme dupliqué');
  };

  const handleDeleteProgram = () => {
    const deletedProgramId = program.id;
    const result = deleteCustomProgram(deletedProgramId);
    setDeleteProgramOpen(false);
    if (!result.ok) {
      showToast(result.error);
      return;
    }
    showToast('Programme supprimé');
    onBack?.();
    // Best-effort : révoque les liens de partage actifs du programme supprimé.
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

  const handleAddSession = () => {
    const result = addCustomProgramSession(program.id);
    if (!result.ok) {
      showToast(result.error);
      return;
    }
    showToast('Séance ajoutée');
  };

  const handleDuplicateSession = (session: CustomProgramSession) => {
    const result = duplicateCustomProgramSession(program.id, session.id);
    if (!result.ok) {
      showToast(result.error);
      return;
    }
    showToast('Séance dupliquée');
  };

  const handleDeleteSession = () => {
    if (!deleteSessionTarget) return;
    const result = deleteCustomProgramSession(program.id, deleteSessionTarget.id);
    setDeleteSessionTarget(null);
    if (!result.ok) {
      showToast(result.error);
      return;
    }
    showToast('Séance supprimée');
  };

  const handleMoveSession = (session: CustomProgramSession, direction: 'up' | 'down') => {
    const result = moveCustomProgramSession(program.id, session.id, direction);
    if (!result.ok) {
      showToast(result.error);
      return;
    }
    showToast('Ordre des séances mis à jour');
  };

  const handleSelectSession = (session: CustomProgramSession) => {
    const result = selectProgramSession(program.id, session.id);
    if (!result.ok) {
      showToast(result.error);
      return;
    }
    showToast('Séance sélectionnée pour Séances');
  };

  const handleStartSession = (session: CustomProgramSession) => {
    if (session.exercises.length === 0) return;
    if (
      state.active &&
      (state.active.programId !== program.id || state.active.session !== session.id)
    ) {
      return;
    }
    const target = startOrResumeWorkout({ programId: program.id, sessionId: session.id });
    onStartSession?.(target);
  };

  const activeHere = state.active && state.active.programId === program.id ? state.active : null;
  const sessionTotal = program.sessions.length;
  const selectedSessionIndex = program.sessions.findIndex((session) =>
    isPreset
      ? state.selectedProgramId === program.id && state.selectedSession === session.id
      : state.selectedProgramId === program.id && state.selectedProgramSessionId === session.id
  );
  const selectedSessionNumber = selectedSessionIndex >= 0 ? selectedSessionIndex + 1 : 0;
  const progressPercent =
    sessionTotal > 0 && selectedSessionNumber > 0
      ? Math.round((selectedSessionNumber / sessionTotal) * 100)
      : 0;
  const progressLabel =
    selectedSessionNumber > 0
      ? `Séance sélectionnée : ${selectedSessionNumber} sur ${sessionTotal}`
      : `Aucune séance sélectionnée sur ${sessionTotal}`;

  return (
    <>
      <Screen testID="screen-program-detail">
        {onBack ? (
          <View style={{ alignItems: 'flex-start', marginBottom: spacing[8] }}>
            <IconButton
              icon="arrow-back"
              accessibilityLabel="Retour"
              onPress={onBack}
              testID="program-detail-back-button"
            />
          </View>
        ) : null}
        <ScreenHeader
          eyebrow={isPreset ? 'Programme prédéfini' : 'Programme personnalisé'}
          title={program.name}
          icon="albums-outline"
        />
        <AppText
          variant="callout"
          color="text2"
          testID="program-summary"
          style={{ marginTop: spacing[12], marginHorizontal: spacing[4] }}>
          {programSummary(program)}
        </AppText>
        {isPreset && presetProgramNote(program.id) ? (
          <AppText
            variant="footnote"
            color="text3"
            testID="program-note"
            style={{ marginTop: spacing[6], marginHorizontal: spacing[4] }}>
            {presetProgramNote(program.id)}
          </AppText>
        ) : null}
        <View
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={progressLabel}
          accessibilityValue={{ min: 0, max: sessionTotal, now: selectedSessionNumber }}
          testID="program-progress"
          style={[
            styles.progressTrack,
            {
              marginTop: spacing[12],
              marginHorizontal: spacing[4],
              backgroundColor: colors.line,
              borderRadius: theme.radii.pill,
            },
          ]}>
          <View
            style={[
              styles.progressFill,
              {
                width: `${progressPercent}%`,
                backgroundColor: colors.accentFill,
                borderRadius: theme.radii.pill,
              },
            ]}
          />
        </View>

        <View style={[styles.programActions, { marginTop: spacing[14] }]}>
          {!isPreset ? (
            <Button
              label="Renommer"
              variant="soft"
              onPress={() => setRenameOpen(true)}
              accessibilityLabel={`Renommer ${program.name}`}
              testID="rename-program-detail-button"
            />
          ) : null}
          <Button
            label="Dupliquer"
            variant="soft"
            onPress={handleDuplicateProgram}
            accessibilityLabel={`Dupliquer ${program.name}`}
            testID="duplicate-program-detail-button"
          />
          <Button
            label="Partager"
            variant="soft"
            icon={
              <Ionicons name="share-outline" size={16} color={colors.text} accessible={false} />
            }
            onPress={() => setShareOpen(true)}
            accessibilityLabel={`Partager ${program.name}`}
            accessibilityHint="Ouvre la feuille de partage et la liste des liens émis"
            testID="share-program-button"
          />
          {!isPreset ? (
            <DangerButton
              label="Supprimer"
              accessibilityLabel={`Supprimer ${program.name}`}
              accessibilityHint="Ouvre une confirmation avant de supprimer le programme"
              onPress={() => setDeleteProgramOpen(true)}
              testID="delete-program-detail-button"
            />
          ) : null}
        </View>

        <View
          style={{
            flexDirection: 'row',
            alignItems: 'baseline',
            justifyContent: 'space-between',
            gap: 8,
            marginTop: spacing[24],
            marginHorizontal: spacing[4],
            marginBottom: spacing[12],
          }}>
          <AppText
            variant="title"
            accessibilityRole="header"
            style={{ fontSize: 22, lineHeight: 25, letterSpacing: -0.6 }}>
            Séances
          </AppText>
          <AppText variant="footnote" color="text3">
            {pluralize(program.sessions.length, 'séance', 'séances')}
          </AppText>
        </View>

        <View style={{ gap: spacing[14] }}>
          {program.sessions.map((session, index) => {
            const isSelected = isPreset
              ? state.selectedProgramId === program.id && state.selectedSession === session.id
              : state.selectedProgramId === program.id &&
                state.selectedProgramSessionId === session.id;
            const isActive = activeHere?.session === session.id;
            const otherSessionActive = state.active !== null && activeHere?.session !== session.id;
            const estimated = resolveWorkoutSession(program.id, session.id, state.programs);
            return (
              <SessionCard
                key={session.id}
                program={program}
                session={session}
                index={index}
                isSelected={isSelected}
                isActive={isActive}
                otherSessionActive={otherSessionActive}
                estimateMinutes={estimated?.estimateMinutes ?? 0}
                onMoveUp={() => handleMoveSession(session, 'up')}
                onMoveDown={() => handleMoveSession(session, 'down')}
                onDuplicate={() => handleDuplicateSession(session)}
                onDelete={() => setDeleteSessionTarget({ id: session.id, name: session.name })}
                onSelect={() => handleSelectSession(session)}
                onStart={() => handleStartSession(session)}
                onEdit={() => onEditSession?.(session.id)}
              />
            );
          })}
        </View>

        {!isPreset ? (
          <>
            <Button
              label="Ajouter une séance"
              variant="soft"
              onPress={handleAddSession}
              disabled={!canAddSession}
              testID="add-session-button"
              block
              style={{ marginTop: spacing[16] }}
            />
            {!canAddSession ? (
              <AppText
                variant="footnote"
                color="text3"
                align="center"
                style={{ marginTop: spacing[8] }}>
                Limite de {MAX_SESSIONS_PER_PROGRAM} séances par programme atteinte.
              </AppText>
            ) : null}
          </>
        ) : null}

        <View style={{ height: spacing[20] }} />
      </Screen>

      {!isPreset ? (
        <>
          <PromptDialog
            visible={renameOpen}
            title="Renommer le programme"
            inputLabel="Nom du programme"
            initialValue={program.name}
            confirmLabel="Enregistrer"
            onCancel={() => setRenameOpen(false)}
            onConfirm={handleRename}
            testID="rename-program-dialog"
          />

          <ConfirmDialog
            visible={deleteProgramOpen}
            title={`Supprimer « ${program.name} » ?`}
            description="Le programme et toutes ses séances seront supprimés définitivement. Cette action est irréversible."
            confirmLabel="Supprimer"
            cancelLabel="Annuler"
            onCancel={() => setDeleteProgramOpen(false)}
            onConfirm={handleDeleteProgram}
            testID="delete-program-dialog"
          />

          <ConfirmDialog
            visible={deleteSessionTarget !== null}
            title={deleteSessionTarget ? `Supprimer « ${deleteSessionTarget.name} » ?` : ''}
            description="Cette séance et ses exercices seront supprimés définitivement. Cette action est irréversible."
            confirmLabel="Supprimer"
            cancelLabel="Annuler"
            onCancel={() => setDeleteSessionTarget(null)}
            onConfirm={handleDeleteSession}
            testID="delete-session-dialog"
          />
        </>
      ) : null}

      <ShareProgramSheet
        visible={shareOpen}
        onClose={() => setShareOpen(false)}
        program={program}
        service={shareService}
        onOpenAccount={onOpenAccount}
        shareFn={shareFn}
      />

      <Toast message={toastMessage} />
    </>
  );
}

const styles = StyleSheet.create({
  progressTrack: {
    height: 4,
    overflow: 'hidden',
  },
  progressFill: {
    height: 4,
  },
  programActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginHorizontal: 4,
  },
  dangerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
  },
  dangerButtonDisabled: {
    opacity: 0.45,
  },
  sessionTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  dayBlock: {
    alignItems: 'center',
    minWidth: 44,
  },
  dayNumber: {
    fontSize: 36,
    lineHeight: 38,
    fontWeight: '800',
    letterSpacing: -1,
    fontVariant: ['tabular-nums'],
  },
  dayDivider: {
    width: 1,
    alignSelf: 'stretch',
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 10,
    marginTop: 4,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  titleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  selectedBadge: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptySession: {
    borderWidth: 0,
  },
  exerciseRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  exerciseNumber: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  numberText: {
    fontWeight: '700',
    fontSize: 11,
  },
  sessionActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
});
