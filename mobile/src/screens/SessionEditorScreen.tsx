import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  AccessibilityInfo,
  BackHandler,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  findNodeHandle,
  type TextInputInstance,
} from 'react-native';

import {
  MAX_EXERCISES_PER_SESSION,
  MAX_EXERCISE_REST_SEC,
  MAX_EXERCISE_SETS,
  PRESET_PROGRAM_ID,
  PROGRAM_ERRORS,
  findCatalogExercise,
  getExerciseImage,
  validateExerciseReps,
  validateExerciseRest,
  validateExerciseSets,
  validateSessionName,
} from '@/domain';
import type {
  CustomProgramExercise,
  CustomProgramSession,
  Exercise,
  SessionSaveInput,
} from '@/domain';
import { showToast, useToastMessage } from '@/player/notices';
import { useTheme } from '@/theme';
import {
  AppText,
  Button,
  ExitConfirmDialog,
  IconButton,
  Screen,
  ScreenHeader,
  Surface,
  Toast,
} from '@/ui';

import { createCustomProgramSession, saveCustomProgramSession, useAppState } from './appState';
import { ExercisePickerSheet } from './ExercisePickerSheet';

export interface SessionEditorScreenProps {
  programId: string;
  sessionId: string;
  /**
   * Brouillon de nouvelle séance (proposition du coach IA P5) : préremplit
   * l'éditeur sans rien enregistrer tant que l'utilisateur ne valide pas.
   */
  initialDraft?: SessionSaveInput | null;
  /** Ferme l'écran après enregistrement ou abandon. */
  onClose?: () => void;
}

interface DraftExercise {
  id: string;
  exerciseId: string;
  sets: string;
  reps: string;
  rest: string;
}

interface DraftSession {
  name: string;
  exercises: DraftExercise[];
}

interface FieldErrors {
  sets: string | null;
  reps: string | null;
  rest: string | null;
}

function toDraft(session: CustomProgramSession): DraftSession {
  return {
    name: session.name,
    exercises: session.exercises.map((exercise) => ({
      id: exercise.id,
      exerciseId: exercise.exerciseId,
      sets: String(exercise.sets),
      reps: exercise.reps,
      rest: String(exercise.rest),
    })),
  };
}

function fromSaveInput(input: SessionSaveInput): DraftSession {
  return {
    name: input.name,
    exercises: input.exercises.map((exercise) => ({
      id: exercise.id,
      exerciseId: exercise.exerciseId,
      sets: String(exercise.sets),
      reps: exercise.reps,
      rest: String(exercise.rest),
    })),
  };
}

function draftEquals(a: DraftSession, b: DraftSession): boolean {
  if (a.name !== b.name || a.exercises.length !== b.exercises.length) return false;
  return a.exercises.every((exercise, index) => {
    const other = b.exercises[index];
    return (
      other !== undefined &&
      exercise.id === other.id &&
      exercise.exerciseId === other.exerciseId &&
      exercise.sets === other.sets &&
      exercise.reps === other.reps &&
      exercise.rest === other.rest
    );
  });
}

function parseWholeNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function validateDraftFields(row: DraftExercise): FieldErrors {
  const parsedSets = parseWholeNumber(row.sets);
  const setsResult =
    parsedSets === null
      ? { ok: false as const, error: PROGRAM_ERRORS.exerciseSetsOutOfRange }
      : validateExerciseSets(parsedSets);
  const repsResult = validateExerciseReps(row.reps);
  const parsedRest = parseWholeNumber(row.rest);
  const restResult =
    parsedRest === null
      ? { ok: false as const, error: PROGRAM_ERRORS.exerciseRestOutOfRange }
      : validateExerciseRest(parsedRest);
  return {
    sets: setsResult.ok ? null : setsResult.error,
    reps: repsResult.ok ? null : repsResult.error,
    rest: restResult.ok ? null : restResult.error,
  };
}

function sessionNameError(
  rawName: string,
  sessions: readonly CustomProgramSession[],
  currentSessionId: string
): string | null {
  const validated = validateSessionName(rawName);
  if (!validated.ok) return validated.error;
  const needle = validated.name.toLowerCase();
  const duplicate = sessions.some(
    (session) => session.id !== currentSessionId && session.name.trim().toLowerCase() === needle
  );
  return duplicate ? PROGRAM_ERRORS.sessionNameDuplicate : null;
}

function nextDraftRowId(rows: readonly DraftExercise[]): string {
  const taken = new Set(rows.map((row) => row.id));
  let index = 1;
  while (taken.has(`ex-${index}`)) index += 1;
  return `ex-${index}`;
}

function stepValue(raw: string, delta: number, min: number, max: number): string | null {
  const parsed = parseWholeNumber(raw);
  if (parsed === null) return null;
  if (delta > 0 && parsed >= max) return null;
  if (delta < 0 && parsed <= min) return null;
  const next = Math.min(max, Math.max(min, parsed + delta));
  return next === parsed ? null : String(next);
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

function pluralize(count: number, singular: string, plural: string): string {
  return `${count} ${count > 1 ? plural : singular}`;
}

interface CardActionProps {
  icon: 'chevron-up' | 'chevron-down' | 'trash-outline' | 'swap-horizontal-outline';
  label: string;
  accessibilityLabel: string;
  onPress: () => void;
  disabled?: boolean;
  danger?: boolean;
  testID: string;
}

function CardAction({
  icon,
  label,
  accessibilityLabel,
  onPress,
  disabled = false,
  danger = false,
  testID,
}: CardActionProps) {
  const { theme, accessibility } = useTheme();
  const { colors, radii } = theme;
  const tint = disabled ? colors.text3 : danger ? colors.danger : colors.text2;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [
        styles.cardAction,
        {
          borderRadius: radii.sm,
          backgroundColor: danger ? colors.dangerSoft : colors.surface2,
          borderColor: theme.highContrast ? colors.lineStrong : colors.line,
        },
        disabled && styles.disabled,
        pressed && !accessibility.reduceMotion && styles.pressed,
      ]}>
      <Ionicons name={icon} size={15} color={tint} accessible={false} />
      <AppText
        variant="footnote"
        color={danger && !disabled ? 'danger' : 'text2'}
        style={{ fontWeight: '700' }}>
        {label}
      </AppText>
    </Pressable>
  );
}

interface ExerciseRowCardProps {
  row: DraftExercise;
  index: number;
  total: number;
  catalogExercise: Exercise | undefined;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onRemove: () => void;
  onReplace: () => void;
  onFieldChange: (field: 'sets' | 'reps' | 'rest', value: string) => void;
  onRegisterFieldRef: (
    rowId: string,
    field: 'sets' | 'reps' | 'rest',
    input: TextInputInstance | null
  ) => void;
}

function ExerciseRowCard({
  row,
  index,
  total,
  catalogExercise,
  onMoveUp,
  onMoveDown,
  onRemove,
  onReplace,
  onFieldChange,
  onRegisterFieldRef,
}: ExerciseRowCardProps) {
  const { theme } = useTheme();
  const { colors, radii, spacing } = theme;
  const name = catalogExercise?.name ?? 'Exercice retiré du catalogue';
  const errors = validateDraftFields(row);
  const setsNextDown = stepValue(row.sets, -1, 1, MAX_EXERCISE_SETS);
  const setsNextUp = stepValue(row.sets, 1, 1, MAX_EXERCISE_SETS);
  const restNextDown = stepValue(row.rest, -15, 0, MAX_EXERCISE_REST_SEC);
  const restNextUp = stepValue(row.rest, 15, 0, MAX_EXERCISE_REST_SEC);
  const imageSource = catalogExercise ? getExerciseImage(row.exerciseId) : undefined;
  const summary = `${row.sets} × ${row.reps} · repos ${row.rest} s`;

  return (
    <Surface
      padding={14}
      radius="3xl"
      testID={`editor-exercise-${row.id}`}
      style={{ gap: spacing[10] }}>
      <View style={styles.exerciseHead}>
        <View
          accessible={false}
          style={[
            styles.indexBadge,
            { backgroundColor: colors.surface2, borderRadius: radii.pill },
          ]}>
          <AppText
            variant="footnote"
            color="text3"
            style={{ fontWeight: '700' }}
            accessible={false}>
            {index + 1}
          </AppText>
        </View>
        <View
          accessible={false}
          testID={
            imageSource !== undefined
              ? `editor-exercise-image-${row.id}`
              : `editor-exercise-fallback-${row.id}`
          }
          style={[
            styles.thumb,
            {
              borderRadius: radii.md,
              backgroundColor: colors.surface,
              borderColor: theme.highContrast ? colors.lineStrong : colors.line,
            },
          ]}>
          {imageSource !== undefined ? (
            <Image
              source={imageSource}
              style={styles.thumbImage}
              resizeMode="contain"
              accessible={false}
              accessibilityIgnoresInvertColors
            />
          ) : (
            <Ionicons name="barbell-outline" size={24} color={colors.text3} accessible={false} />
          )}
        </View>
        <View style={styles.exerciseCopy}>
          <AppText
            variant="bodyStrong"
            color={catalogExercise ? 'text' : 'danger'}
            style={{ fontSize: 15, lineHeight: 20 }}>
            {name}
          </AppText>
          {catalogExercise ? (
            <AppText variant="footnote" color="text3" style={{ marginTop: 2 }}>
              {catalogExercise.muscles}
            </AppText>
          ) : (
            <AppText
              variant="footnote"
              color="danger"
              testID={`unknown-exercise-${row.id}`}
              style={{ marginTop: 2, fontWeight: '600' }}>
              Retire-le ou remplace-le pour pouvoir enregistrer.
            </AppText>
          )}
          <AppText
            variant="footnote"
            color="text2"
            testID={`exercise-summary-${row.id}`}
            style={{ marginTop: 4 }}>
            {summary}
          </AppText>
        </View>
      </View>

      <View style={styles.actionsRow}>
        <CardAction
          icon="chevron-up"
          label="Monter"
          accessibilityLabel={`Monter Exercice ${index + 1} : ${name}`}
          onPress={onMoveUp}
          disabled={index === 0}
          testID={`move-up-exercise-${row.id}`}
        />
        <CardAction
          icon="chevron-down"
          label="Descendre"
          accessibilityLabel={`Descendre Exercice ${index + 1} : ${name}`}
          onPress={onMoveDown}
          disabled={index === total - 1}
          testID={`move-down-exercise-${row.id}`}
        />
        <CardAction
          icon="swap-horizontal-outline"
          label="Remplacer"
          accessibilityLabel={`Remplacer Exercice ${index + 1} : ${name}`}
          onPress={onReplace}
          testID={`replace-exercise-${row.id}`}
        />
        <CardAction
          icon="trash-outline"
          label="Retirer"
          accessibilityLabel={`Retirer Exercice ${index + 1} : ${name} de la séance`}
          onPress={onRemove}
          danger
          testID={`remove-exercise-${row.id}`}
        />
      </View>

      <View style={styles.settingsRow}>
        <View style={styles.fieldGroup}>
          <AppText variant="footnote" color="text2" style={styles.fieldLabel}>
            Séries
          </AppText>
          <View style={styles.stepperRow}>
            <IconButton
              icon="remove"
              accessibilityLabel={`Diminuer les séries de ${name}`}
              onPress={() => {
                if (setsNextDown !== null) onFieldChange('sets', setsNextDown);
              }}
              disabled={setsNextDown === null}
              testID={`sets-decrement-${row.id}`}
            />
            <TextInput
              ref={(input) => onRegisterFieldRef(row.id, 'sets', input)}
              value={row.sets}
              onChangeText={(value) => onFieldChange('sets', value)}
              keyboardType="number-pad"
              accessibilityLabel={`Séries de ${name}`}
              accessibilityHint={errors.sets ?? undefined}
              testID={`sets-input-${row.id}`}
              style={[
                styles.fieldInput,
                styles.numberInput,
                {
                  borderRadius: radii.sm,
                  backgroundColor: colors.surface2,
                  borderColor: errors.sets ? colors.danger : colors.lineStrong,
                  color: colors.text,
                },
              ]}
            />
            <IconButton
              icon="add"
              accessibilityLabel={`Augmenter les séries de ${name}`}
              onPress={() => {
                if (setsNextUp !== null) onFieldChange('sets', setsNextUp);
              }}
              disabled={setsNextUp === null}
              testID={`sets-increment-${row.id}`}
            />
          </View>
          {errors.sets ? (
            <AppText
              variant="footnote"
              color="danger"
              accessibilityLiveRegion="polite"
              testID={`sets-error-${row.id}`}
              style={styles.fieldError}>
              {errors.sets}
            </AppText>
          ) : null}
        </View>

        <View style={[styles.fieldGroup, styles.repsGroup]}>
          <AppText variant="footnote" color="text2" style={styles.fieldLabel}>
            Répétitions ou durée
          </AppText>
          <TextInput
            ref={(input) => onRegisterFieldRef(row.id, 'reps', input)}
            value={row.reps}
            onChangeText={(value) => onFieldChange('reps', value)}
            placeholder="8-12, 40 s, max…"
            placeholderTextColor={colors.text3}
            selectionColor={colors.accent}
            accessibilityLabel={`Répétitions de ${name}`}
            accessibilityHint={errors.reps ?? undefined}
            testID={`reps-input-${row.id}`}
            style={[
              styles.fieldInput,
              styles.repsInput,
              {
                borderRadius: radii.sm,
                backgroundColor: colors.surface2,
                borderColor: errors.reps ? colors.danger : colors.lineStrong,
                color: colors.text,
              },
            ]}
          />
          {errors.reps ? (
            <AppText
              variant="footnote"
              color="danger"
              accessibilityLiveRegion="polite"
              testID={`reps-error-${row.id}`}
              style={styles.fieldError}>
              {errors.reps}
            </AppText>
          ) : null}
        </View>

        <View style={styles.fieldGroup}>
          <AppText variant="footnote" color="text2" style={styles.fieldLabel}>
            Repos (s)
          </AppText>
          <View style={styles.stepperRow}>
            <IconButton
              icon="remove"
              accessibilityLabel={`Diminuer le repos de ${name} de 15 secondes`}
              onPress={() => {
                if (restNextDown !== null) onFieldChange('rest', restNextDown);
              }}
              disabled={restNextDown === null}
              testID={`rest-decrement-${row.id}`}
            />
            <TextInput
              ref={(input) => onRegisterFieldRef(row.id, 'rest', input)}
              value={row.rest}
              onChangeText={(value) => onFieldChange('rest', value)}
              keyboardType="number-pad"
              accessibilityLabel={`Repos de ${name} en secondes`}
              accessibilityHint={errors.rest ?? undefined}
              testID={`rest-input-${row.id}`}
              style={[
                styles.fieldInput,
                styles.numberInput,
                {
                  borderRadius: radii.sm,
                  backgroundColor: colors.surface2,
                  borderColor: errors.rest ? colors.danger : colors.lineStrong,
                  color: colors.text,
                },
              ]}
            />
            <IconButton
              icon="add"
              accessibilityLabel={`Augmenter le repos de ${name} de 15 secondes`}
              onPress={() => {
                if (restNextUp !== null) onFieldChange('rest', restNextUp);
              }}
              disabled={restNextUp === null}
              testID={`rest-increment-${row.id}`}
            />
          </View>
          {errors.rest ? (
            <AppText
              variant="footnote"
              color="danger"
              accessibilityLiveRegion="polite"
              testID={`rest-error-${row.id}`}
              style={styles.fieldError}>
              {errors.rest}
            </AppText>
          ) : null}
        </View>
      </View>
    </Surface>
  );
}

/** Écran d'édition d'une séance personnalisée : nom, exercices, séries, reps et repos. */
export function SessionEditorScreen({
  programId,
  sessionId,
  initialDraft,
  onClose,
}: SessionEditorScreenProps) {
  const { theme, accessibility } = useTheme();
  const { colors, radii, spacing } = theme;
  const state = useAppState();
  const toastMessage = useToastMessage();
  const program = state.programs.find((candidate) => candidate.id === programId) ?? null;
  const session = program?.sessions.find((candidate) => candidate.id === sessionId) ?? null;
  const creating =
    program !== null && session === null && initialDraft !== undefined && initialDraft !== null;
  const initialDraftState = creating
    ? initialDraft
      ? fromSaveInput(initialDraft)
      : null
    : session
      ? toDraft(session)
      : null;
  const [draft, setDraft] = useState<DraftSession | null>(() => initialDraftState);
  const [baselineDraft, setBaselineDraft] = useState<DraftSession | null>(() => initialDraftState);
  const [nameTouched, setNameTouched] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [replaceTarget, setReplaceTarget] = useState<{
    rowId: string;
    currentExerciseId: string;
  } | null>(null);
  const [exitDialogOpen, setExitDialogOpen] = useState(false);
  const [lastRemoved, setLastRemoved] = useState<{ row: DraftExercise; index: number } | null>(
    null
  );
  const nameInputRef = useRef<TextInputInstance>(null);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const addExerciseButtonRef = useRef<ComponentRef<typeof Pressable>>(null);
  const fieldRefs = useRef(
    new Map<string, Partial<Record<'sets' | 'reps' | 'rest', TextInputInstance>>>()
  );
  const rowOffsets = useRef(new Map<string, number>());
  const cardsContainerY = useRef(0);
  const pickerWasOpen = useRef(false);
  const canEdit = program !== null && (session !== null || creating) && draft !== null;
  const dirty = draft !== null && baselineDraft !== null && !draftEquals(draft, baselineDraft);
  const nameError =
    draft !== null && program !== null
      ? sessionNameError(draft.name, program.sessions, creating ? '' : sessionId)
      : null;

  useEffect(() => {
    if (!canEdit) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (exitDialogOpen) {
        setExitDialogOpen(false);
        return true;
      }
      if (dirty) {
        setExitDialogOpen(true);
        return true;
      }
      onClose?.();
      return true;
    });
    return () => subscription.remove();
  }, [canEdit, dirty, exitDialogOpen, onClose]);

  useEffect(() => {
    if (pickerOpen) {
      pickerWasOpen.current = true;
      return;
    }
    if (!pickerWasOpen.current) return;
    pickerWasOpen.current = false;
    const target = addExerciseButtonRef.current;
    if (!target) return;
    try {
      const handle = findNodeHandle(target);
      if (handle != null && typeof AccessibilityInfo.setAccessibilityFocus === 'function') {
        AccessibilityInfo.setAccessibilityFocus(handle);
        return;
      }
      (target as { focus?: () => void }).focus?.();
    } catch {
      // Focus d'accessibilité indisponible dans cet environnement.
    }
  }, [pickerOpen]);

  const registerFieldRef = (
    rowId: string,
    field: 'sets' | 'reps' | 'rest',
    input: TextInputInstance | null
  ) => {
    const entry = fieldRefs.current.get(rowId) ?? {};
    if (input) entry[field] = input;
    else delete entry[field];
    if (Object.keys(entry).length === 0) fieldRefs.current.delete(rowId);
    else fieldRefs.current.set(rowId, entry);
  };

  const focusInvalidField = (rowId: string, field: 'sets' | 'reps' | 'rest', message: string) => {
    const input = fieldRefs.current.get(rowId)?.[field];
    try {
      input?.focus();
    } catch {
      // Focus clavier indisponible dans cet environnement.
    }
    const rowY = rowOffsets.current.get(rowId);
    if (rowY !== undefined) {
      const y = Math.max(0, cardsContainerY.current + rowY - 24);
      try {
        scrollRef.current?.scrollTo({ y, animated: !accessibility.reduceMotion });
      } catch {
        // Défilement indisponible dans cet environnement.
      }
    }
    announce(message);
  };

  const updateDraft = (updater: (current: DraftSession) => DraftSession) => {
    setSubmitError(null);
    setDraft((current) => (current ? updater(current) : current));
  };

  const handleFieldChange = (rowId: string, field: 'sets' | 'reps' | 'rest', value: string) => {
    updateDraft((current) => ({
      ...current,
      exercises: current.exercises.map((row) =>
        row.id === rowId ? { ...row, [field]: value } : row
      ),
    }));
  };

  const handleMove = (rowId: string, direction: 'up' | 'down') => {
    updateDraft((current) => {
      const index = current.exercises.findIndex((row) => row.id === rowId);
      if (index < 0) return current;
      const targetIndex = direction === 'up' ? index - 1 : index + 1;
      if (targetIndex < 0 || targetIndex >= current.exercises.length) return current;
      const exercises = [...current.exercises];
      const [moved] = exercises.splice(index, 1);
      if (!moved) return current;
      exercises.splice(targetIndex, 0, moved);
      return { ...current, exercises };
    });
  };

  const handleRemove = (rowId: string) => {
    if (!draft) return;
    const rowIndex = draft.exercises.findIndex((row) => row.id === rowId);
    const removed = draft.exercises[rowIndex];
    if (rowIndex < 0 || !removed) return;
    setLastRemoved({ row: removed, index: rowIndex });
    setSubmitError(null);
    setDraft({
      ...draft,
      exercises: draft.exercises.filter((candidate) => candidate.id !== rowId),
    });
  };

  const handleUndoRemove = () => {
    if (!lastRemoved) return;
    updateDraft((current) => {
      const exercises = [...current.exercises];
      const index = Math.min(lastRemoved.index, exercises.length);
      exercises.splice(index, 0, lastRemoved.row);
      return { ...current, exercises };
    });
    setLastRemoved(null);
  };

  const handleAddExercises = (exerciseIds: string[]): boolean => {
    if (!draft) return false;
    const knownIds = new Set(draft.exercises.map((row) => row.exerciseId));
    const additions: DraftExercise[] = [];
    for (const exerciseId of exerciseIds) {
      if (knownIds.has(exerciseId)) continue;
      const catalogExercise = findCatalogExercise(exerciseId);
      if (!catalogExercise) continue;
      knownIds.add(exerciseId);
      additions.push({
        id: nextDraftRowId([...draft.exercises, ...additions]),
        exerciseId,
        sets: String(catalogExercise.sets),
        reps: catalogExercise.reps,
        rest: String(catalogExercise.rest),
      });
    }
    if (additions.length === 0) return false;
    if (draft.exercises.length + additions.length > MAX_EXERCISES_PER_SESSION) {
      showToast(PROGRAM_ERRORS.maxExercises);
      return false;
    }
    updateDraft((current) => ({
      ...current,
      exercises: [...current.exercises, ...additions],
    }));
    setLastRemoved(null);
    return true;
  };

  const handleReplaceExercise = (rowId: string, exerciseId: string): boolean => {
    if (!draft) return false;
    if (!findCatalogExercise(exerciseId)) {
      showToast(PROGRAM_ERRORS.exerciseCatalogNotFound);
      return false;
    }
    const duplicate = draft.exercises.some(
      (row) => row.id !== rowId && row.exerciseId === exerciseId
    );
    if (duplicate) {
      showToast(PROGRAM_ERRORS.exerciseAlreadyInSession);
      return false;
    }
    updateDraft((current) => ({
      ...current,
      exercises: current.exercises.map((row) => (row.id === rowId ? { ...row, exerciseId } : row)),
    }));
    return true;
  };

  const handleSave = (): boolean => {
    if (!draft || !program || (!session && !creating)) return false;
    setNameTouched(true);
    const nextNameError = sessionNameError(draft.name, program.sessions, creating ? '' : sessionId);
    if (nextNameError) {
      setSubmitError(nextNameError);
      nameInputRef.current?.focus();
      announce(nextNameError);
      return false;
    }
    const validatedName = validateSessionName(draft.name);
    if (!validatedName.ok) {
      setSubmitError(validatedName.error);
      nameInputRef.current?.focus();
      announce(validatedName.error);
      return false;
    }

    const exercises: CustomProgramExercise[] = [];
    for (const row of draft.exercises) {
      if (!findCatalogExercise(row.exerciseId)) {
        setSubmitError(PROGRAM_ERRORS.exerciseCatalogNotFound);
        announce(PROGRAM_ERRORS.exerciseCatalogNotFound);
        return false;
      }
      const errors = validateDraftFields(row);
      const firstError = errors.sets ?? errors.reps ?? errors.rest;
      if (firstError) {
        const invalidField = errors.sets ? 'sets' : errors.reps ? 'reps' : 'rest';
        setSubmitError(firstError);
        focusInvalidField(row.id, invalidField, firstError);
        return false;
      }
      const sets = parseWholeNumber(row.sets);
      const rest = parseWholeNumber(row.rest);
      const reps = validateExerciseReps(row.reps);
      if (sets === null || rest === null || !reps.ok) {
        setSubmitError(PROGRAM_ERRORS.sessionExerciseInvalidId);
        return false;
      }
      exercises.push({
        id: row.id,
        exerciseId: row.exerciseId,
        sets,
        reps: reps.reps,
        rest,
      });
    }

    const result = creating
      ? createCustomProgramSession(programId, {
          name: validatedName.name,
          exercises,
        })
      : saveCustomProgramSession(programId, sessionId, {
          name: validatedName.name,
          exercises,
        });
    if (!result.ok) {
      setSubmitError(result.error);
      announce(result.error);
      return false;
    }
    const savedDraft: DraftSession = {
      name: validatedName.name,
      exercises: exercises.map((row) => ({
        id: row.id,
        exerciseId: row.exerciseId,
        sets: String(row.sets),
        reps: row.reps,
        rest: String(row.rest),
      })),
    };
    setBaselineDraft(savedDraft);
    setDraft(savedDraft);
    setSubmitError(null);
    showToast('Séance enregistrée');
    onClose?.();
    return true;
  };

  const requestExit = () => {
    if (dirty) setExitDialogOpen(true);
    else onClose?.();
  };

  if (programId === PRESET_PROGRAM_ID) {
    return (
      <>
        <Screen testID="screen-session-editor">
          <ScreenHeader
            eyebrow="Programme prédéfini"
            title="Lecture seule"
            icon="lock-closed-outline"
          />
          <Surface
            padding={20}
            radius="4xl"
            testID="session-editor-readonly"
            style={{ marginTop: spacing[16], alignItems: 'center' }}>
            <AppText variant="bodyStrong" align="center" style={{ fontWeight: '700' }}>
              Le programme « Full body maison » ne peut pas être modifié.
            </AppText>
            <AppText variant="footnote" color="text3" align="center" style={{ marginTop: 6 }}>
              Duplique-le depuis sa fiche pour créer une copie personnalisable.
            </AppText>
            {onClose ? (
              <Button
                label="Retour"
                variant="soft"
                onPress={onClose}
                testID="session-editor-back"
                block
                style={{ marginTop: spacing[14] }}
              />
            ) : null}
          </Surface>
        </Screen>
        <Toast message={toastMessage} />
      </>
    );
  }

  if (!program || (!session && !creating) || !draft) {
    return (
      <>
        <Screen testID="screen-session-editor">
          <ScreenHeader
            eyebrow="Programme"
            title="Séance introuvable"
            icon="alert-circle-outline"
          />
          <Surface
            padding={20}
            radius="4xl"
            testID="session-editor-not-found"
            style={{ marginTop: spacing[16], alignItems: 'center' }}>
            <AppText variant="bodyStrong" align="center" style={{ fontWeight: '700' }}>
              Cette séance n’existe plus ou a été supprimée.
            </AppText>
            {onClose ? (
              <Button
                label="Retour"
                variant="soft"
                onPress={onClose}
                testID="session-editor-back"
                block
                style={{ marginTop: spacing[14] }}
              />
            ) : null}
          </Surface>
        </Screen>
        <Toast message={toastMessage} />
      </>
    );
  }

  const totalSets = draft.exercises.reduce(
    (sum, row) => sum + (parseWholeNumber(row.sets) ?? 0),
    0
  );
  const canAddExercise = draft.exercises.length < MAX_EXERCISES_PER_SESSION;
  const existingExerciseIds = draft.exercises.map((row) => row.exerciseId);
  const nameVisibleError = nameTouched ? nameError : null;

  return (
    <>
      <Screen testID="screen-session-editor" scrollRef={scrollRef}>
        <View style={styles.topBar}>
          <Button
            label="Annuler"
            variant="quiet"
            onPress={requestExit}
            accessibilityLabel="Annuler la modification de la séance"
            testID="cancel-session-edit"
          />
          <Button
            label="Enregistrer"
            variant="primary"
            onPress={() => {
              handleSave();
            }}
            accessibilityLabel="Enregistrer la séance"
            testID="save-session-button"
          />
        </View>
        <ScreenHeader
          eyebrow={program.name}
          title={creating ? 'Nouvelle séance' : 'Modifier la séance'}
          icon={creating ? 'sparkles-outline' : 'create-outline'}
        />

        <View style={{ marginTop: spacing[14], paddingHorizontal: spacing[4] }}>
          <AppText variant="subhead" color="text2" style={{ marginBottom: spacing[4] }}>
            Nom de la séance
          </AppText>
          <TextInput
            ref={nameInputRef}
            value={draft.name}
            onChangeText={(value) => {
              setNameTouched(true);
              updateDraft((current) => ({ ...current, name: value }));
            }}
            autoCapitalize="sentences"
            autoCorrect={false}
            accessibilityLabel="Nom de la séance"
            accessibilityHint={nameVisibleError ?? undefined}
            testID="session-name-input"
            style={[
              styles.nameInput,
              {
                minHeight: 48,
                paddingHorizontal: spacing[14],
                borderRadius: radii.lg,
                backgroundColor: colors.surface2,
                borderColor: nameVisibleError ? colors.danger : colors.lineStrong,
                color: colors.text,
              },
            ]}
          />
          {nameVisibleError ? (
            <AppText
              variant="footnote"
              color="danger"
              accessibilityLiveRegion="polite"
              testID="session-name-error"
              style={{ marginTop: spacing[6], fontWeight: '600' }}>
              {nameVisibleError}
            </AppText>
          ) : null}
          <AppText
            variant="footnote"
            color="text3"
            testID="session-editor-summary"
            style={{ marginTop: spacing[8] }}>
            {`${pluralize(draft.exercises.length, 'exercice', 'exercices')} · ${pluralize(
              totalSets,
              'série',
              'séries'
            )}`}
          </AppText>
        </View>

        {submitError ? (
          <Surface
            tone="muted"
            padding={12}
            radius="2xl"
            style={{
              marginTop: spacing[10],
              backgroundColor: colors.dangerSoft,
              borderColor: colors.danger,
            }}>
            <AppText
              variant="footnote"
              color="danger"
              accessibilityLiveRegion="polite"
              testID="session-editor-error"
              style={{ fontWeight: '700' }}>
              {submitError}
            </AppText>
          </Surface>
        ) : null}

        <View
          onLayout={(event) => {
            cardsContainerY.current = event.nativeEvent.layout.y;
          }}
          style={{ marginTop: spacing[16], gap: spacing[12] }}>
          {draft.exercises.length === 0 ? (
            <Surface tone="muted" padding={16} radius="3xl" testID="session-editor-empty">
              <AppText variant="bodyStrong" align="center" style={{ fontWeight: '700' }}>
                Séance vide
              </AppText>
              <AppText variant="footnote" color="text3" align="center" style={{ marginTop: 4 }}>
                Ajoute un premier exercice depuis la bibliothèque.
              </AppText>
            </Surface>
          ) : (
            draft.exercises.map((row, index) => (
              <View
                key={row.id}
                onLayout={(event) => {
                  rowOffsets.current.set(row.id, event.nativeEvent.layout.y);
                }}>
                <ExerciseRowCard
                  row={row}
                  index={index}
                  total={draft.exercises.length}
                  catalogExercise={findCatalogExercise(row.exerciseId)}
                  onMoveUp={() => handleMove(row.id, 'up')}
                  onMoveDown={() => handleMove(row.id, 'down')}
                  onRemove={() => handleRemove(row.id)}
                  onReplace={() => {
                    setReplaceTarget({ rowId: row.id, currentExerciseId: row.exerciseId });
                    setPickerOpen(true);
                  }}
                  onFieldChange={(field, value) => handleFieldChange(row.id, field, value)}
                  onRegisterFieldRef={registerFieldRef}
                />
              </View>
            ))
          )}

          {lastRemoved ? (
            <Surface
              tone="muted"
              padding={12}
              radius="2xl"
              testID="removed-exercise-banner"
              style={styles.undoBanner}>
              <AppText variant="footnote" color="text2" style={{ flex: 1 }}>
                Exercice retiré de la séance.
              </AppText>
              <Button
                label="Annuler"
                variant="soft"
                onPress={handleUndoRemove}
                accessibilityLabel="Rétablir l’exercice retiré"
                testID="undo-remove-exercise"
              />
            </Surface>
          ) : null}
        </View>

        <Button
          buttonRef={addExerciseButtonRef}
          label="Ajouter un exercice"
          variant="soft"
          onPress={() => {
            setReplaceTarget(null);
            setPickerOpen(true);
          }}
          disabled={!canAddExercise}
          accessibilityHint={
            canAddExercise
              ? 'Ouvre la bibliothèque pour sélectionner des exercices'
              : `La limite de ${MAX_EXERCISES_PER_SESSION} exercices par séance est atteinte`
          }
          testID="add-exercise-button"
          block
          style={{ marginTop: spacing[16] }}
        />
        {!canAddExercise ? (
          <AppText
            variant="footnote"
            color="text3"
            align="center"
            testID="max-exercises-note"
            style={{ marginTop: spacing[8] }}>
            Limite de {MAX_EXERCISES_PER_SESSION} exercices par séance atteinte.
          </AppText>
        ) : null}

        <View style={{ height: spacing[20] }} />
      </Screen>

      <ExercisePickerSheet
        visible={pickerOpen}
        existingExerciseIds={existingExerciseIds}
        remainingSlots={MAX_EXERCISES_PER_SESSION - draft.exercises.length}
        onAdd={handleAddExercises}
        onReplace={
          replaceTarget
            ? (rowId, exerciseId) => handleReplaceExercise(rowId, exerciseId)
            : undefined
        }
        replaceRowId={replaceTarget?.rowId ?? null}
        currentExerciseId={replaceTarget?.currentExerciseId ?? null}
        onClose={() => {
          setPickerOpen(false);
          setReplaceTarget(null);
        }}
      />

      <ExitConfirmDialog
        visible={exitDialogOpen}
        title="Modifications non enregistrées"
        description="Enregistre cette séance avant de quitter, ou abandonne tes modifications."
        saveLabel="Enregistrer"
        discardLabel="Abandonner"
        continueLabel="Continuer l’édition"
        onSave={() => {
          setExitDialogOpen(false);
          handleSave();
        }}
        onDiscard={() => {
          setExitDialogOpen(false);
          onClose?.();
        }}
        onContinue={() => setExitDialogOpen(false)}
        testID="exit-confirm-dialog"
      />

      <Toast message={toastMessage} />
    </>
  );
}

const styles = StyleSheet.create({
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 10,
  },
  nameInput: {
    borderWidth: 1,
    fontSize: 16,
    lineHeight: 22,
  },
  exerciseHead: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  indexBadge: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
  },
  thumb: {
    width: 48,
    height: 48,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  thumbImage: {
    width: '100%',
    height: '100%',
  },
  exerciseCopy: {
    flex: 1,
    minWidth: 0,
  },
  actionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  cardAction: {
    minHeight: 44,
    minWidth: 44,
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 8,
    borderWidth: 1,
  },
  disabled: {
    opacity: 0.4,
  },
  pressed: {
    opacity: 0.78,
  },
  settingsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  fieldGroup: {
    minWidth: 140,
    flexGrow: 1,
    flexBasis: 140,
  },
  repsGroup: {
    flexBasis: 180,
  },
  fieldLabel: {
    fontWeight: '700',
    marginBottom: 4,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  fieldInput: {
    borderWidth: 1,
    fontSize: 16,
    lineHeight: 20,
    minHeight: 44,
    paddingHorizontal: 8,
  },
  numberInput: {
    width: 54,
    textAlign: 'center',
  },
  repsInput: {
    width: '100%',
    textAlign: 'left',
    paddingHorizontal: 12,
  },
  fieldError: {
    marginTop: 4,
    fontWeight: '600',
  },
  undoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flexWrap: 'wrap',
  },
});
