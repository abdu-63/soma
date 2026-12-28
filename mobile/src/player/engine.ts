import {
  MAX_HISTORY,
  clamp,
  PRESET_PROGRAM_ID,
  countDone,
  exerciseFinished,
  holdElapsedMs,
  isPresetProgramId,
  isPresetSessionFor,
  nextExerciseIndex,
  resolveWorkoutSession,
  sessionFinished,
  suggestNextSession,
  timedTargetSec,
  totalSetsOf,
} from '@/domain';
import type { ActiveWorkout, AppState, SessionId, WorkoutLog } from '@/domain';

export type SessionOutcome = 'none' | 'completion' | 'abandon';

export interface SessionResult {
  state: AppState;
  outcome: SessionOutcome;
  log: WorkoutLog | null;
}

export interface SetResult extends SessionResult {
  changed: boolean;
  validated: boolean;
}

export interface SkipResult extends SessionResult {
  changed: boolean;
}

export interface RestResult {
  state: AppState;
  resolved: boolean;
}

export interface RestAdjustResult {
  state: AppState;
  expired: boolean;
}

function cloneActive(active: ActiveWorkout): ActiveWorkout {
  return {
    ...active,
    exercises: active.exercises.map((exercise) => ({
      ...exercise,
      muscleGroups: [...exercise.muscleGroups],
    })),
    done: active.done.map((sets) => [...sets]),
    skipped: [...active.skipped],
    rest: active.rest ? { ...active.rest } : null,
    hold: active.hold ? { ...active.hold } : null,
  };
}

/**
 * Crée la séance active vierge d'un programme et d'une séance donnés.
 * Renvoie `null` si la séance est introuvable ou vide ; `state` inchangé si
 * une séance est déjà active.
 */
export function beginProgramWorkout(
  state: AppState,
  programId: string,
  sessionId: string,
  now: number = Date.now()
): AppState | null {
  if (state.active) return state;
  const resolved = resolveWorkoutSession(programId, sessionId, state.programs);
  if (!resolved || resolved.exercises.length === 0) return null;
  const active: ActiveWorkout = {
    programId: resolved.programId,
    programName: resolved.programName,
    session: resolved.sessionId,
    sessionName: resolved.sessionName,
    exercises: resolved.exercises,
    startedAt: now,
    currentIndex: 0,
    done: resolved.exercises.map((exercise) => Array<boolean>(exercise.sets).fill(false)),
    skipped: resolved.exercises.map(() => false),
    rest: null,
    hold: null,
  };
  if (resolved.kind === 'preset') {
    return {
      ...state,
      selectedSession: resolved.sessionId as SessionId,
      selectedProgramId: resolved.programId,
      selectedProgramSessionId: null,
      active,
    };
  }
  return {
    ...state,
    selectedProgramId: resolved.programId,
    selectedProgramSessionId: resolved.sessionId,
    active,
  };
}

/** Crée la séance active vierge d'une séance prédéfinie (compatibilité A/B). */
export function beginWorkout(
  state: AppState,
  session: SessionId,
  now: number = Date.now()
): AppState {
  return beginProgramWorkout(state, PRESET_PROGRAM_ID, session, now) ?? state;
}

/**
 * Termine le repos courant et avance vers l'exercice prévu si l'exercice d'origine
 * est entièrement validé (miroir de `resolveRest` côté PWA, sans effet de bord).
 */
export function resolveRest(state: AppState): RestResult {
  const active = state.active;
  if (!active || !active.rest) return { state, resolved: false };
  const rest = active.rest;
  const nextActive = cloneActive(active);
  nextActive.rest = null;
  if (nextActive.currentIndex === rest.origin && exerciseFinished(nextActive, rest.origin)) {
    nextActive.currentIndex = rest.advanceTo;
  }
  return { state: { ...state, active: nextActive }, resolved: true };
}

/** Décale le repos de `deltaSec` secondes, ou le résout s'il tombe à zéro ou moins. */
export function adjustRest(
  state: AppState,
  deltaSec: number,
  now: number = Date.now()
): RestAdjustResult {
  const active = state.active;
  if (!active || !active.rest) return { state, expired: false };
  const nextActive = cloneActive(active);
  const rest = nextActive.rest;
  if (!rest) return { state, expired: false };
  rest.endsAt += deltaSec * 1000;
  rest.totalMs = Math.max(1000, rest.totalMs + deltaSec * 1000);
  if (rest.endsAt - now <= 0) {
    const resolved = resolveRest({ ...state, active: nextActive });
    return { state: resolved.state, expired: true };
  }
  return { state: { ...state, active: nextActive }, expired: false };
}

/** Enregistre la séance dans l'historique, ou l'abandonne si aucune série n'est validée. */
export function completeSession(state: AppState, now: number = Date.now()): SessionResult {
  const active = state.active;
  if (!active) return { state, outcome: 'none', log: null };

  const setsDone = countDone(active);
  if (setsDone === 0) {
    return { state: { ...state, active: null }, outcome: 'abandon', log: null };
  }

  const exercises = active.exercises;
  const log: WorkoutLog = {
    id: `s${now}`,
    programId: active.programId,
    programName: active.programName,
    session: active.session,
    sessionName: active.sessionName,
    startedAt: active.startedAt,
    finishedAt: now,
    durationSec: clamp(Math.round((now - active.startedAt) / 1000), 1, 4 * 3600),
    setsDone,
    setsTotal: totalSetsOf({ exercises }),
    exercisesDone: exercises.filter((_, index) => active.done[index]?.every(Boolean)).length,
    exercisesTotal: exercises.length,
    skipped: active.skipped.filter(Boolean).length,
  };
  const suggestion = suggestNextSession(log, state.programs);
  const selection = isPresetProgramId(suggestion.programId)
    ? {
        selectedSession: isPresetSessionFor(suggestion.programId, suggestion.sessionId)
          ? suggestion.sessionId
          : state.selectedSession,
        selectedProgramId: suggestion.programId,
        selectedProgramSessionId: null,
      }
    : {
        selectedSession: state.selectedSession,
        selectedProgramId: suggestion.programId,
        selectedProgramSessionId: suggestion.sessionId,
      };
  return {
    state: {
      ...state,
      ...selection,
      active: null,
      history: [log, ...state.history].slice(0, MAX_HISTORY),
    },
    outcome: 'completion',
    log,
  };
}

function finishValidatedSet(state: AppState, exIdx: number, now: number): SetResult {
  const active = state.active;
  if (!active) {
    return {
      state,
      outcome: 'none',
      log: null,
      changed: false,
      validated: false,
    };
  }
  const nextActive = cloneActive(active);
  nextActive.hold = null;
  if (sessionFinished(nextActive)) {
    const completed = completeSession({ ...state, active: nextActive }, now);
    return {
      ...completed,
      changed: true,
      validated: true,
    };
  }
  const exercise = nextActive.exercises[exIdx];
  if (!exercise) {
    return {
      state,
      outcome: 'none',
      log: null,
      changed: false,
      validated: false,
    };
  }
  const exerciseDone = nextActive.done[exIdx].every(Boolean);
  const advanceTo = exerciseDone ? nextExerciseIndex(nextActive, exIdx) : exIdx;
  if (exercise.rest > 0) {
    nextActive.rest = {
      endsAt: now + exercise.rest * 1000,
      totalMs: exercise.rest * 1000,
      origin: exIdx,
      advanceTo,
    };
  } else if (exerciseDone) {
    // Repos 0 s : on enchaîne directement sur l'exercice suivant sans feuille de repos.
    nextActive.rest = null;
    nextActive.currentIndex = advanceTo;
  } else {
    nextActive.rest = null;
  }
  return {
    state: { ...state, active: nextActive },
    outcome: 'none',
    log: null,
    changed: true,
    validated: true,
  };
}

/** Valide la première série non validée de l'exercice courant. */
export function completeNextSet(state: AppState, now: number = Date.now()): SetResult {
  const noop: SetResult = {
    state,
    outcome: 'none',
    log: null,
    changed: false,
    validated: false,
  };
  const active = state.active;
  if (!active || active.rest) return noop;
  const exIdx = active.currentIndex;
  const doneArr = active.done[exIdx];
  if (!doneArr) return noop;
  const setIdx = doneArr.indexOf(false);
  if (setIdx < 0) return noop;
  const nextActive = cloneActive(active);
  nextActive.done[exIdx][setIdx] = true;
  return finishValidatedSet({ ...state, active: nextActive }, exIdx, now);
}

/** Bascule une série de l'exercice courant (validation ou correction). */
export function toggleSetAt(state: AppState, setIdx: number, now: number = Date.now()): SetResult {
  const noop: SetResult = {
    state,
    outcome: 'none',
    log: null,
    changed: false,
    validated: false,
  };
  const active = state.active;
  if (!active || active.rest) return noop;
  const exIdx = active.currentIndex;
  const doneArr = active.done[exIdx];
  if (!doneArr || setIdx < 0 || setIdx >= doneArr.length) return noop;

  const nextActive = cloneActive(active);
  if (nextActive.done[exIdx][setIdx]) {
    nextActive.done[exIdx][setIdx] = false;
    return {
      state: { ...state, active: nextActive },
      outcome: 'none',
      log: null,
      changed: true,
      validated: false,
    };
  }
  nextActive.done[exIdx][setIdx] = true;
  return finishValidatedSet({ ...state, active: nextActive }, exIdx, now);
}

/** Passe l'exercice courant ; complète la séance si c'était le dernier, ou l'abandonne si vide. */
export function skipExercise(state: AppState, now: number = Date.now()): SkipResult {
  const noop: SkipResult = { state, outcome: 'none', log: null, changed: false };
  const active = state.active;
  if (!active || active.rest) return noop;
  const idx = active.currentIndex;
  const nextActive = cloneActive(active);
  nextActive.skipped[idx] = true;
  nextActive.hold = null;

  if (sessionFinished(nextActive)) {
    const completed = completeSession({ ...state, active: nextActive }, now);
    return { ...completed, changed: true };
  }

  nextActive.currentIndex = nextExerciseIndex(nextActive, idx);
  return { state: { ...state, active: nextActive }, outcome: 'none', log: null, changed: true };
}

/** Va directement à un exercice de la séance (équivalent `goToExercise` PWA). */
export function jumpToExercise(state: AppState, index: number): AppState {
  const active = state.active;
  if (!active || active.rest) return state;
  const exercises = active.exercises;
  if (!Number.isInteger(index) || index < 0 || index >= exercises.length) return state;
  if (active.currentIndex === index && !active.skipped[index]) return state;
  const nextActive = cloneActive(active);
  nextActive.skipped[index] = false;
  nextActive.currentIndex = index;
  nextActive.hold = null;
  return { ...state, active: nextActive };
}

/** Met le chrono de tenue en pause en conservant le temps écoulé. */
export function pauseHold(state: AppState, now: number = Date.now()): AppState {
  const active = state.active;
  if (!active || !active.hold || !active.hold.running) return state;
  const nextActive = cloneActive(active);
  const hold = nextActive.hold;
  if (!hold) return state;
  hold.elapsedMs = holdElapsedMs(active, now);
  hold.running = false;
  hold.startedAt = 0;
  return { ...state, active: nextActive };
}

/** Lance, met en pause ou reprend le chrono de tenue de l'exercice courant. */
export function toggleHold(state: AppState, now: number = Date.now()): AppState {
  const active = state.active;
  if (!active || active.rest) return state;
  const exercise = active.exercises[active.currentIndex];
  if (!exercise || timedTargetSec(exercise) === 0) return state;
  if (active.hold?.running) return pauseHold(state, now);

  const nextActive = cloneActive(active);
  const base = nextActive.hold ?? { elapsedMs: 0, running: false, startedAt: 0 };
  nextActive.hold = { elapsedMs: base.elapsedMs, running: true, startedAt: now };
  return { ...state, active: nextActive };
}

/** Réinitialise le chrono de tenue de l'exercice courant. */
export function resetHold(state: AppState): AppState {
  const active = state.active;
  if (!active || !active.hold) return state;
  const nextActive = cloneActive(active);
  nextActive.hold = null;
  return { ...state, active: nextActive };
}
