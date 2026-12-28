import {
  PROGRAM_ERRORS,
  PRESET_PROGRAM_ID,
  addSession as addSessionOperation,
  addSessionExercises as addSessionExercisesOperation,
  createProgram as createProgramOperation,
  createSession as createSessionOperation,
  defaultAppState,
  deleteProgram as deleteProgramOperation,
  deleteSession as deleteSessionOperation,
  duplicateProgram as duplicateProgramOperation,
  duplicateSession as duplicateSessionOperation,
  isPresetProgramId,
  isPresetSessionFor,
  moveProgram as moveProgramOperation,
  moveSession as moveSessionOperation,
  moveSessionExercise as moveSessionExerciseOperation,
  reconcileProgramSelection,
  reconcileReminderTarget,
  removeSessionExercise as removeSessionExerciseOperation,
  renameProgram as renameProgramOperation,
  renameSession as renameSessionOperation,
  replaceSessionExercise as replaceSessionExerciseOperation,
  saveSession as saveSessionOperation,
  updateSessionExercise as updateSessionExerciseOperation,
  validateReminderSettings,
} from '@/domain';
import type {
  AppState,
  ProgramMoveDirection,
  ProgramOperationResult,
  ReminderSettings,
  SessionExercisePatch,
  SessionId,
  SessionSaveInput,
  ThemePreference,
  WorkoutTarget,
} from '@/domain';
import { beginProgramWorkout, jumpToExercise } from '@/player/engine';
import { buildImportedProgram } from '@/share/shareImport';
import { clearLocalShareImports } from '@/share/shareStore';
import { stateStore, useAppStateStore } from '@/storage';

/** État applicatif observé par les écrans (abonné au magasin global). */
export function useAppState(): AppState {
  return useAppStateStore(stateStore);
}

export function selectSession(session: SessionId): void {
  stateStore.setState((current) => {
    if (current.active) return current;
    const programId = isPresetProgramId(current.selectedProgramId)
      ? current.selectedProgramId
      : PRESET_PROGRAM_ID;
    if (!isPresetSessionFor(programId, session)) return current;
    if (
      current.selectedSession === session &&
      current.selectedProgramId === programId &&
      current.selectedProgramSessionId === null
    ) {
      return current;
    }
    return {
      ...current,
      selectedSession: session,
      selectedProgramId: programId,
      selectedProgramSessionId: null,
    };
  });
}

/**
 * Démarre la séance choisie (prédéfinie `'A'`/`'B'` ou cible programme + séance)
 * dans le magasin, ou reprend la séance active telle quelle (le repos expiré est
 * résolu par le surveillant global), puis renvoie la séance à ouvrir dans le lecteur.
 */
export function startOrResumeWorkout(
  input: SessionId | WorkoutTarget,
  now: number = Date.now()
): string {
  const current = stateStore.getState();
  if (current.active) return current.active.session;
  const target: WorkoutTarget =
    typeof input === 'string' ? { programId: PRESET_PROGRAM_ID, sessionId: input } : input;
  const next = beginProgramWorkout(current, target.programId, target.sessionId, now);
  if (!next || next === current) return target.sessionId;
  stateStore.setState(next);
  return target.sessionId;
}

/**
 * Ouvre directement un exercice de la séance active depuis sa fiche puis renvoie
 * la séance à ouvrir dans le lecteur (`null` si aucun changement n'est possible).
 */
export function goToExercise(index: number): string | null {
  const current = stateStore.getState();
  if (!current.active) return null;
  const next = jumpToExercise(current, index);
  if (next !== current) stateStore.setState(next);
  return next.active?.session ?? null;
}

/**
 * Sélectionne une séance du programme prédéfini ou d'un programme personnalisé.
 * La sélection est verrouillée pendant une séance active.
 */
export function selectProgramSession(programId: string, sessionId: string): ProgramOperationResult {
  const current = stateStore.getState();
  if (current.active) {
    return { ok: false, error: PROGRAM_ERRORS.activeWorkoutLocked };
  }
  if (isPresetProgramId(programId)) {
    if (!isPresetSessionFor(programId, sessionId)) {
      return { ok: false, error: PROGRAM_ERRORS.sessionNotFound };
    }
    stateStore.setState((latest) => {
      if (
        latest.selectedProgramId === programId &&
        latest.selectedProgramSessionId === null &&
        latest.selectedSession === sessionId
      ) {
        return latest;
      }
      return {
        ...latest,
        selectedProgramId: programId,
        selectedProgramSessionId: null,
        selectedSession: sessionId,
      };
    });
    return { ok: true, programs: current.programs };
  }
  const program = current.programs.find((candidate) => candidate.id === programId);
  if (!program) return { ok: false, error: PROGRAM_ERRORS.programNotFound };
  const session = program.sessions.find((candidate) => candidate.id === sessionId);
  if (!session) return { ok: false, error: PROGRAM_ERRORS.sessionNotFound };
  stateStore.setState((latest) => {
    if (latest.selectedProgramId === programId && latest.selectedProgramSessionId === sessionId) {
      return latest;
    }
    return {
      ...latest,
      selectedProgramId: programId,
      selectedProgramSessionId: sessionId,
    };
  });
  return { ok: true, programs: current.programs, program };
}

/** Revient au programme prédéfini sans changer la séance A/B sélectionnée. */
export function clearProgramSelection(): void {
  stateStore.setState((current) => {
    if (current.active) return current;
    if (
      current.selectedProgramId === PRESET_PROGRAM_ID &&
      current.selectedProgramSessionId === null
    ) {
      return current;
    }
    return {
      ...current,
      selectedProgramId: PRESET_PROGRAM_ID,
      selectedProgramSessionId: null,
      selectedSession: isPresetSessionFor(PRESET_PROGRAM_ID, current.selectedSession)
        ? current.selectedSession
        : 'A',
    };
  });
}

function applyProgramOperation(result: ProgramOperationResult): ProgramOperationResult {
  if (!result.ok) return result;
  stateStore.setState((current) => {
    const selection = reconcileProgramSelection(
      result.programs,
      current.selectedProgramId,
      current.selectedProgramSessionId
    );
    const reminders = reconcileReminderTarget(current.reminders, result.programs);
    return {
      ...current,
      programs: result.programs,
      selectedProgramId: selection.selectedProgramId,
      selectedProgramSessionId: selection.selectedProgramSessionId,
      reminders,
    };
  });
  return result;
}

export function createCustomProgram(
  name: string,
  now: number = Date.now()
): ProgramOperationResult {
  const current = stateStore.getState();
  return applyProgramOperation(createProgramOperation(current.programs, name, now));
}

export function duplicateCustomProgram(
  programId: string,
  now: number = Date.now()
): ProgramOperationResult {
  const current = stateStore.getState();
  return applyProgramOperation(duplicateProgramOperation(current.programs, programId, now));
}

/**
 * Import en copie d'un programme partagé (P4.2) : construit un nouveau
 * programme personnalisé depuis l'instantané validé (nouvel id, nom suffixé en
 * cas de collision, séances/exercices locaux) et l'ajoute à « Mes programmes »
 * sans modifier les programmes existants. Limite de 20 programmes respectée.
 */
export function importSharedProgram(
  payload: unknown,
  now: number = Date.now()
): ProgramOperationResult {
  const current = stateStore.getState();
  return applyProgramOperation(buildImportedProgram(current.programs, payload, now));
}

export function renameCustomProgram(
  programId: string,
  name: string,
  now: number = Date.now()
): ProgramOperationResult {
  const current = stateStore.getState();
  return applyProgramOperation(renameProgramOperation(current.programs, programId, name, now));
}

export function deleteCustomProgram(programId: string): ProgramOperationResult {
  const current = stateStore.getState();
  if (current.active?.programId === programId) {
    return { ok: false, error: PROGRAM_ERRORS.activeWorkoutLocked };
  }
  return applyProgramOperation(deleteProgramOperation(current.programs, programId));
}

/** Déplace un programme personnalisé vers le haut ou le bas dans la liste persistée. */
export function moveCustomProgram(
  programId: string,
  direction: ProgramMoveDirection,
  now: number = Date.now()
): ProgramOperationResult {
  const current = stateStore.getState();
  return applyProgramOperation(moveProgramOperation(current.programs, programId, direction, now));
}

export function addCustomProgramSession(
  programId: string,
  now: number = Date.now()
): ProgramOperationResult {
  const current = stateStore.getState();
  return applyProgramOperation(addSessionOperation(current.programs, programId, now));
}

export function duplicateCustomProgramSession(
  programId: string,
  sessionId: string,
  now: number = Date.now()
): ProgramOperationResult {
  const current = stateStore.getState();
  return applyProgramOperation(
    duplicateSessionOperation(current.programs, programId, sessionId, now)
  );
}

export function deleteCustomProgramSession(
  programId: string,
  sessionId: string,
  now: number = Date.now()
): ProgramOperationResult {
  const current = stateStore.getState();
  if (current.active?.programId === programId && current.active.session === sessionId) {
    return { ok: false, error: PROGRAM_ERRORS.activeWorkoutLocked };
  }
  return applyProgramOperation(deleteSessionOperation(current.programs, programId, sessionId, now));
}

export function moveCustomProgramSession(
  programId: string,
  sessionId: string,
  direction: ProgramMoveDirection,
  now: number = Date.now()
): ProgramOperationResult {
  const current = stateStore.getState();
  return applyProgramOperation(
    moveSessionOperation(current.programs, programId, sessionId, direction, now)
  );
}

/** Édition de séance (P2.3) : renommage, ajout/retrait/remplacement, ordre et réglages. */
export function renameCustomProgramSession(
  programId: string,
  sessionId: string,
  name: string,
  now: number = Date.now()
): ProgramOperationResult {
  const current = stateStore.getState();
  return applyProgramOperation(
    renameSessionOperation(current.programs, programId, sessionId, name, now)
  );
}

export function addCustomProgramSessionExercises(
  programId: string,
  sessionId: string,
  exerciseIds: readonly string[],
  now: number = Date.now()
): ProgramOperationResult {
  const current = stateStore.getState();
  return applyProgramOperation(
    addSessionExercisesOperation(current.programs, programId, sessionId, exerciseIds, now)
  );
}

export function removeCustomProgramSessionExercise(
  programId: string,
  sessionId: string,
  exerciseRowId: string,
  now: number = Date.now()
): ProgramOperationResult {
  const current = stateStore.getState();
  return applyProgramOperation(
    removeSessionExerciseOperation(current.programs, programId, sessionId, exerciseRowId, now)
  );
}

export function moveCustomProgramSessionExercise(
  programId: string,
  sessionId: string,
  exerciseRowId: string,
  direction: ProgramMoveDirection,
  now: number = Date.now()
): ProgramOperationResult {
  const current = stateStore.getState();
  return applyProgramOperation(
    moveSessionExerciseOperation(
      current.programs,
      programId,
      sessionId,
      exerciseRowId,
      direction,
      now
    )
  );
}

export function updateCustomProgramSessionExercise(
  programId: string,
  sessionId: string,
  exerciseRowId: string,
  patch: SessionExercisePatch,
  now: number = Date.now()
): ProgramOperationResult {
  const current = stateStore.getState();
  return applyProgramOperation(
    updateSessionExerciseOperation(
      current.programs,
      programId,
      sessionId,
      exerciseRowId,
      patch,
      now
    )
  );
}

export function replaceCustomProgramSessionExercise(
  programId: string,
  sessionId: string,
  exerciseRowId: string,
  exerciseId: string,
  now: number = Date.now()
): ProgramOperationResult {
  const current = stateStore.getState();
  return applyProgramOperation(
    replaceSessionExerciseOperation(
      current.programs,
      programId,
      sessionId,
      exerciseRowId,
      exerciseId,
      now
    )
  );
}

/** Crée une nouvelle séance (brouillon validé) dans un programme personnalisé. */
export function createCustomProgramSession(
  programId: string,
  edited: SessionSaveInput,
  now: number = Date.now()
): ProgramOperationResult {
  const current = stateStore.getState();
  return applyProgramOperation(createSessionOperation(current.programs, programId, edited, now));
}

/** Enregistre atomiquement une séance éditée (nom + lignes) dans son programme. */
export function saveCustomProgramSession(
  programId: string,
  sessionId: string,
  edited: SessionSaveInput,
  now: number = Date.now()
): ProgramOperationResult {
  const current = stateStore.getState();
  return applyProgramOperation(
    saveSessionOperation(current.programs, programId, sessionId, edited, now)
  );
}

export function setThemePreference(theme: ThemePreference): void {
  stateStore.setState((current) =>
    current.settings.theme === theme
      ? current
      : { ...current, settings: { ...current.settings, theme } }
  );
}

export function setSoundEnabled(sound: boolean): void {
  stateStore.setState((current) =>
    current.settings.sound === sound
      ? current
      : { ...current, settings: { ...current.settings, sound } }
  );
}

export type ReminderUpdateResult =
  { ok: true; reminders: ReminderSettings } | { ok: false; error: string };

/**
 * Met à jour les réglages de rappels avec validation (heure HH:MM, au moins
 * un jour si activé, fuseau IANA, cible existante). Les erreurs sont renvoyées
 * à l'UI sans modifier l'état.
 */
export function updateReminderSettings(patch: Partial<ReminderSettings>): ReminderUpdateResult {
  const current = stateStore.getState();
  const candidate: ReminderSettings = { ...current.reminders, ...patch };
  if (
    patch.programId !== undefined &&
    patch.sessionId === undefined &&
    patch.programId !== current.reminders.programId
  ) {
    candidate.sessionId = null;
  }
  const validated = validateReminderSettings(candidate, current.programs);
  if (!validated.ok) return validated;
  const next = validated.reminders;
  const unchanged =
    next.enabled === current.reminders.enabled &&
    next.time === current.reminders.time &&
    next.timezone === current.reminders.timezone &&
    next.programId === current.reminders.programId &&
    next.sessionId === current.reminders.sessionId &&
    next.days.length === current.reminders.days.length &&
    next.days.every((day, index) => day === current.reminders.days[index]);
  if (unchanged) return { ok: true, reminders: current.reminders };
  stateStore.setState((latest) => ({ ...latest, reminders: next }));
  return { ok: true, reminders: next };
}

/**
 * Efface le dépôt local (historique, programmes, séance active, sélections) et
 * les traces locales d'import de partages (`soma.share.imports.v1`) puis remet
 * le magasin dans son état par défaut en gardant les réglages (thème, son) et la
 * preuve locale de consentement (`soma.consent.v1`, séparée). À appeler via
 * `SyncEngine.runLocalOnlyReset` pour ne générer aucune opération de synchro.
 */
export async function clearAllData(): Promise<void> {
  const { settings } = stateStore.getState();
  const clearing = stateStore.clear();
  stateStore.setState({ ...defaultAppState(), settings });
  await Promise.all([clearing, clearLocalShareImports()]);
}
