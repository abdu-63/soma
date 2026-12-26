import { CATALOG, findCatalogExercise } from './catalog';
import { PROGRAM, SESSION_IDS } from './program';
import type {
  ActiveWorkout,
  AppState,
  CustomProgram,
  CustomProgramExercise,
  CustomProgramSession,
  Exercise,
  ProgramKind,
  SessionId,
  WorkoutLog,
} from './types';
import { PRESET_PROGRAM_ID, PRESET_PROGRAM_NAME } from './types';

/** Séance résolue prête à être jouée ou affichée (prédéfinie ou personnalisée). */
export interface ResolvedWorkoutSession {
  programId: string;
  programName: string;
  kind: ProgramKind;
  sessionId: string;
  sessionName: string;
  exercises: Exercise[];
  estimateMinutes: number;
}

/** Proposition de séance suivante (alternance A/B ou séance suivante du programme). */
export interface WorkoutSuggestion {
  programId: string;
  sessionId: string;
  sessionName: string;
  /** Libellé prêt à afficher après « Prochaine étape : ». */
  label: string;
}

export const RETIRED_EXERCISE_NAME = 'Exercice retiré du catalogue';

export function isPresetSessionId(value: unknown): value is SessionId {
  return value === 'A' || value === 'B';
}

function estimateMinutesOf(exercises: readonly Exercise[]): number {
  if (exercises.length === 0) return 0;
  const totalSec = exercises.reduce(
    (total, exercise) =>
      total + exercise.sets * 30 + Math.max(0, exercise.sets - 1) * exercise.rest + exercise.rest,
    0
  );
  return Math.max(1, Math.round(totalSec / 60));
}

/** Résout une séance prédéfinie A/B depuis `PROGRAM`. */
export function resolvePresetSession(sessionId: string): ResolvedWorkoutSession | null {
  if (!isPresetSessionId(sessionId)) return null;
  const session = PROGRAM[sessionId];
  return {
    programId: PRESET_PROGRAM_ID,
    programName: PRESET_PROGRAM_NAME,
    kind: 'preset',
    sessionId,
    sessionName: session.title,
    exercises: session.exercises.map((exercise) => ({ ...exercise })),
    estimateMinutes: session.estimate,
  };
}

function resolveCustomExerciseRow(row: CustomProgramExercise, catalog: readonly Exercise[]) {
  const catalogExercise = findCatalogExercise(row.exerciseId, catalog);
  if (catalogExercise) {
    return {
      ...catalogExercise,
      sets: row.sets,
      reps: row.reps,
      rest: row.rest,
    };
  }
  return {
    id: row.exerciseId,
    name: RETIRED_EXERCISE_NAME,
    muscles: 'Exercice indisponible',
    muscleGroups: [],
    equipment: 'bodyweight',
    level: 'debutant',
    sets: row.sets,
    reps: row.reps,
    rest: row.rest,
    tip: 'Cet exercice n’est plus disponible dans le catalogue. Valide-le ou passe-le.',
    alt: RETIRED_EXERCISE_NAME,
  } satisfies Exercise;
}

/** Résout les lignes d'une séance personnalisée avec les données du catalogue. */
export function resolveCustomSessionExercises(
  session: CustomProgramSession,
  catalog: readonly Exercise[] = CATALOG
): Exercise[] {
  return session.exercises.map((row) => resolveCustomExerciseRow(row, catalog));
}

export function resolveCustomWorkoutSession(
  program: Pick<CustomProgram, 'id' | 'name'>,
  session: CustomProgramSession,
  catalog: readonly Exercise[] = CATALOG
): ResolvedWorkoutSession {
  const exercises = resolveCustomSessionExercises(session, catalog);
  return {
    programId: program.id,
    programName: program.name,
    kind: 'custom',
    sessionId: session.id,
    sessionName: session.name,
    exercises,
    estimateMinutes: estimateMinutesOf(exercises),
  };
}

/** Résout n'importe quelle séance par programme + séance, ou `null` si absente. */
export function resolveWorkoutSession(
  programId: string,
  sessionId: string,
  programs: readonly CustomProgram[],
  catalog: readonly Exercise[] = CATALOG
): ResolvedWorkoutSession | null {
  if (programId === PRESET_PROGRAM_ID) return resolvePresetSession(sessionId);
  const program = programs.find((candidate) => candidate.id === programId);
  if (!program) return null;
  const session = program.sessions.find((candidate) => candidate.id === sessionId);
  if (!session) return null;
  return resolveCustomWorkoutSession(program, session, catalog);
}

/** Résolution de la séance affichée/active : active prioritaire, sinon sélection. */
export function resolveAppStateSession(
  state: Pick<
    AppState,
    'active' | 'selectedProgramId' | 'selectedProgramSessionId' | 'selectedSession' | 'programs'
  >
): ResolvedWorkoutSession {
  const active = state.active;
  if (active) {
    return {
      programId: active.programId,
      programName: active.programName,
      kind: active.programId === PRESET_PROGRAM_ID ? 'preset' : 'custom',
      sessionId: active.session,
      sessionName: active.sessionName,
      exercises: active.exercises,
      estimateMinutes: estimateMinutesOf(active.exercises),
    };
  }
  if (state.selectedProgramId !== PRESET_PROGRAM_ID) {
    const custom = resolveWorkoutSession(
      state.selectedProgramId,
      state.selectedProgramSessionId ?? '',
      state.programs
    );
    if (custom) return custom;
  }
  return resolvePresetSession(state.selectedSession) ?? resolvePresetSession('A')!;
}

/** Préfixe « Séance » devant un nom de séance personnalisée s'il n'y est pas déjà. */
export function sessionTitleFromName(sessionName: string): string {
  const trimmed = sessionName.trim();
  if (!trimmed) return 'Séance';
  return /^séance\b/i.test(trimmed) ? trimmed : `Séance ${trimmed}`;
}

export function logSessionTitle(
  log: Pick<WorkoutLog, 'programId' | 'session' | 'sessionName'>
): string {
  if (log.programId === PRESET_PROGRAM_ID) {
    return log.sessionName.trim() || `Séance ${log.session}`;
  }
  return sessionTitleFromName(log.sessionName || log.session);
}

/** Libellé d'historique : « Séance A » pour le prédéfini, « Séance X · Programme » sinon. */
export function logSessionHistoryLabel(
  log: Pick<WorkoutLog, 'programId' | 'programName' | 'session' | 'sessionName'>
): string {
  const title = logSessionTitle(log);
  if (log.programId === PRESET_PROGRAM_ID) return title;
  return `${title} · ${log.programName}`;
}

/**
 * Séance suivante logique : alternance A/B pour le prédéfini, séance suivante
 * (cyclique) du programme personnalisé ; repli sur Séance A si le programme a
 * disparu de l'état local.
 */
export function suggestNextSession(
  log: Pick<WorkoutLog, 'programId' | 'session'>,
  programs: readonly CustomProgram[]
): WorkoutSuggestion {
  if (log.programId === PRESET_PROGRAM_ID) {
    const next: SessionId = log.session === 'A' ? 'B' : 'A';
    const session = PROGRAM[next];
    return {
      programId: PRESET_PROGRAM_ID,
      sessionId: next,
      sessionName: session.title,
      label: session.title,
    };
  }
  const program = programs.find((candidate) => candidate.id === log.programId);
  if (program && program.sessions.length > 0) {
    const currentIndex = program.sessions.findIndex((session) => session.id === log.session);
    const nextIndex = (currentIndex + 1 + program.sessions.length) % program.sessions.length;
    const next = program.sessions[nextIndex];
    return {
      programId: program.id,
      sessionId: next.id,
      sessionName: next.name,
      label: sessionTitleFromName(next.name),
    };
  }
  const fallback = PROGRAM.A;
  return {
    programId: PRESET_PROGRAM_ID,
    sessionId: 'A',
    sessionName: fallback.title,
    label: fallback.title,
  };
}

/** Séance active résolue en cible de sélection (programme + séance). */
export function selectionForActive(active: Pick<ActiveWorkout, 'programId' | 'session'>): {
  selectedProgramId: string;
  selectedProgramSessionId: string | null;
  selectedSession: SessionId;
} {
  if (active.programId === PRESET_PROGRAM_ID && isPresetSessionId(active.session)) {
    return {
      selectedProgramId: PRESET_PROGRAM_ID,
      selectedProgramSessionId: null,
      selectedSession: active.session,
    };
  }
  return {
    selectedProgramId: active.programId,
    selectedProgramSessionId: active.session,
    selectedSession: SESSION_IDS[0],
  };
}
