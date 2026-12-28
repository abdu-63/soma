import { CATALOG, findCatalogExercise } from './catalog';
import { PRESET_PROGRAMS, presetDefinition } from './presets';
import {
  MAX_EXERCISE_REPS_LENGTH,
  MAX_EXERCISE_REST_SEC,
  MAX_EXERCISE_SETS,
  MAX_EXERCISES_PER_SESSION,
  MAX_PROGRAM_NAME_LENGTH,
  MAX_SESSION_NAME_LENGTH,
  MAX_SESSIONS_PER_PROGRAM,
  MAX_USER_PROGRAMS,
  PRESET_PROGRAM_ID,
  isPresetProgramId,
} from './types';
import type {
  CustomProgram,
  CustomProgramExercise,
  CustomProgramSession,
  Exercise,
  ResolvedProgram,
} from './types';

export const PROGRAM_ERRORS = {
  programNameRequired: 'Le nom du programme est obligatoire.',
  programNameTooLong: `Le nom du programme ne doit pas dépasser ${MAX_PROGRAM_NAME_LENGTH} caractères.`,
  sessionNameRequired: 'Le nom de la séance est obligatoire.',
  sessionNameTooLong: `Le nom de la séance ne doit pas dépasser ${MAX_SESSION_NAME_LENGTH} caractères.`,
  maxPrograms: `Tu as atteint la limite de ${MAX_USER_PROGRAMS} programmes personnalisés.`,
  maxSessions: `Une séance de plus dépasserait la limite de ${MAX_SESSIONS_PER_PROGRAM} séances par programme.`,
  maxExercises: `La limite de ${MAX_EXERCISES_PER_SESSION} exercices par séance est atteinte.`,
  programNotFound: 'Programme introuvable.',
  sessionNotFound: 'Séance introuvable.',
  presetReadOnly: 'Un programme prédéfini ne peut pas être modifié.',
  presetNotRenamable: 'Un programme prédéfini ne peut pas être renommé.',
  presetNotDeletable: 'Un programme prédéfini ne peut pas être supprimé.',
  lastSession: 'Un programme doit conserver au moins une séance.',
  activeWorkoutLocked:
    'Termine ou abandonne la séance en cours avant de changer de programme ou de séance.',
  sessionNameDuplicate: 'Une autre séance de ce programme porte déjà ce nom.',
  exerciseSelectionEmpty: 'Sélectionne au moins un exercice à ajouter.',
  exerciseCatalogNotFound: 'Exercice introuvable dans le catalogue.',
  exerciseAlreadyInSession: 'Cet exercice est déjà dans la séance.',
  exerciseDuplicateInSelection: 'Un exercice est sélectionné plusieurs fois.',
  sessionExerciseNotFound: 'Exercice introuvable dans la séance.',
  sessionExerciseInvalidId: 'Identifiant de ligne invalide dans la séance.',
  sessionExerciseIdDuplicate: 'Identifiant de ligne dupliqué dans la séance.',
  exerciseSetsOutOfRange: `Le nombre de séries doit être un entier compris entre 1 et ${MAX_EXERCISE_SETS}.`,
  exerciseRepsRequired: 'Les répétitions sont obligatoires.',
  exerciseRepsTooLong: `Les répétitions ne doivent pas dépasser ${MAX_EXERCISE_REPS_LENGTH} caractères.`,
  exerciseRestOutOfRange: `Le repos doit être un entier compris entre 0 et ${MAX_EXERCISE_REST_SEC} secondes.`,
} as const;

export interface ProgramOperationSuccess {
  ok: true;
  programs: CustomProgram[];
  program?: CustomProgram;
}

export interface ProgramOperationFailure {
  ok: false;
  error: string;
}

export type ProgramOperationResult = ProgramOperationSuccess | ProgramOperationFailure;

export type ProgramMoveDirection = 'up' | 'down';

function fail(error: string): ProgramOperationFailure {
  return { ok: false, error };
}

function succeed(programs: CustomProgram[], program?: CustomProgram): ProgramOperationSuccess {
  return program ? { ok: true, programs, program } : { ok: true, programs };
}

function cloneExercises(
  exercises: readonly CustomProgramExercise[],
  takenIds: ReadonlySet<string> = new Set()
): CustomProgramExercise[] {
  const used = new Set(takenIds);
  return exercises.map((exercise, index) => {
    let id = `ex-${index + 1}`;
    let suffix = 2;
    while (used.has(id)) {
      id = `ex-${index + 1}-${suffix}`;
      suffix += 1;
    }
    used.add(id);
    return {
      id,
      exerciseId: exercise.exerciseId,
      sets: exercise.sets,
      reps: exercise.reps,
      rest: exercise.rest,
    };
  });
}

function nextSessionId(existing: readonly CustomProgramSession[]): string {
  const taken = new Set(existing.map((session) => session.id));
  let index = 1;
  while (taken.has(`session-${index}`)) index += 1;
  return `session-${index}`;
}

function nextExerciseRowId(exercises: readonly CustomProgramExercise[]): string {
  const taken = new Set(exercises.map((exercise) => exercise.id));
  let index = 1;
  while (taken.has(`ex-${index}`)) index += 1;
  return `ex-${index}`;
}

function nextProgramId(programs: readonly CustomProgram[], now: number): string {
  const taken = new Set(programs.map((program) => program.id));
  const base = `prog-${Math.max(0, Math.floor(now)).toString(36)}`;
  if (!taken.has(base)) return base;
  let suffix = 2;
  while (taken.has(`${base}-${suffix}`)) suffix += 1;
  return `${base}-${suffix}`;
}

function withCopySuffix(name: string, suffix: string, maxLength: number): string {
  const candidate = `${name} ${suffix}`;
  if (candidate.length <= maxLength) return candidate;
  const available = Math.max(1, maxLength - suffix.length - 2);
  const base = name.slice(0, available).trimEnd();
  return `${base} ${suffix}`.slice(0, maxLength);
}

function uniqueCopyName(
  sourceName: string,
  sessions: readonly CustomProgramSession[],
  maxLength: number
): string {
  const taken = new Set(sessions.map((session) => session.name.trim().toLowerCase()));
  const first = withCopySuffix(sourceName, '(copie)', maxLength);
  if (!taken.has(first.trim().toLowerCase())) return first;
  for (let index = 2; index < 1000; index += 1) {
    const candidate = withCopySuffix(sourceName, `(copie ${index})`, maxLength);
    if (!taken.has(candidate.trim().toLowerCase())) return candidate;
  }
  return first;
}

/** Valide et normalise (trim) le nom d'un programme, avec message d'erreur français. */
export function validateProgramName(
  raw: string
): { ok: true; name: string } | { ok: false; error: string } {
  const name = typeof raw === 'string' ? raw.trim() : '';
  if (!name) return { ok: false, error: PROGRAM_ERRORS.programNameRequired };
  if (name.length > MAX_PROGRAM_NAME_LENGTH) {
    return { ok: false, error: PROGRAM_ERRORS.programNameTooLong };
  }
  return { ok: true, name };
}

/** Valide et normalise (trim) le nom d'une séance. */
export function validateSessionName(
  raw: string
): { ok: true; name: string } | { ok: false; error: string } {
  const name = typeof raw === 'string' ? raw.trim() : '';
  if (!name) return { ok: false, error: PROGRAM_ERRORS.sessionNameRequired };
  if (name.length > MAX_SESSION_NAME_LENGTH) {
    return { ok: false, error: PROGRAM_ERRORS.sessionNameTooLong };
  }
  return { ok: true, name };
}

/** Propose un nom libre pour un nouveau programme (« Nouveau programme », puis 2, 3…). */
export function suggestProgramName(programs: readonly CustomProgram[]): string {
  const taken = new Set(programs.map((program) => program.name.trim().toLowerCase()));
  const base = 'Nouveau programme';
  if (!taken.has(base.toLowerCase())) return base;
  for (let index = 2; index < 1000; index += 1) {
    const candidate = `${base} ${index}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return base;
}

/** Propose un nom libre pour une nouvelle séance (« Séance A », « Séance B »…). */
export function suggestSessionName(
  sessions: readonly Pick<CustomProgramSession, 'name'>[]
): string {
  const taken = new Set(sessions.map((session) => session.name.trim().toLowerCase()));
  for (let index = 0; index < 26 * 10; index += 1) {
    const letter = String.fromCharCode(65 + (index % 26));
    const suffix = Math.floor(index / 26);
    const candidate = suffix === 0 ? `Séance ${letter}` : `Séance ${letter}${suffix + 1}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return `Séance ${sessions.length + 1}`;
}

export function nextExerciseId(exercises: readonly CustomProgramExercise[]): string {
  return nextExerciseRowId(exercises);
}

/** Programme prédéfini (Push / Pull maison par défaut, ou PPL salle) résolu depuis sa définition. */
export function resolvePresetProgram(
  programId: string = PRESET_PROGRAM_ID
): ResolvedProgram | null {
  const definition = presetDefinition(programId);
  if (!definition) return null;
  return {
    id: definition.id,
    name: definition.name,
    kind: 'preset',
    sessions: definition.sessions.map((session) => ({
      id: session.id,
      name: session.title,
      exercises: session.exercises.map((exercise) => ({
        id: `${session.id}:${exercise.id}`,
        exerciseId: exercise.id,
        sets: exercise.sets,
        reps: exercise.reps,
        rest: exercise.rest,
      })),
    })),
    createdAt: null,
    updatedAt: null,
  };
}

export function toResolvedProgram(program: CustomProgram): ResolvedProgram {
  return {
    id: program.id,
    name: program.name,
    kind: 'custom',
    sessions: program.sessions.map((session) => ({
      id: session.id,
      name: session.name,
      exercises: session.exercises.map((exercise) => ({ ...exercise })),
    })),
    createdAt: program.createdAt,
    updatedAt: program.updatedAt,
  };
}

/** Liste unifiée : les programmes prédéfinis en tête, puis les programmes personnalisés. */
export function resolvePrograms(programs: readonly CustomProgram[]): ResolvedProgram[] {
  const presets = PRESET_PROGRAMS.map((preset) => resolvePresetProgram(preset.id)).filter(
    (program): program is ResolvedProgram => program !== null
  );
  return [...presets, ...programs.map(toResolvedProgram)];
}

export function findResolvedProgram(
  programId: string,
  programs: readonly CustomProgram[]
): ResolvedProgram | null {
  if (isPresetProgramId(programId)) return resolvePresetProgram(programId);
  const program = programs.find((candidate) => candidate.id === programId);
  return program ? toResolvedProgram(program) : null;
}

export function countProgramExercises(program: Pick<ResolvedProgram, 'sessions'>): number {
  return program.sessions.reduce((total, session) => total + session.exercises.length, 0);
}

export function countProgramSets(program: Pick<ResolvedProgram, 'sessions'>): number {
  return program.sessions.reduce(
    (total, session) => total + session.exercises.reduce((sum, exercise) => sum + exercise.sets, 0),
    0
  );
}

export function createProgram(
  programs: readonly CustomProgram[],
  rawName: string,
  now: number = Date.now()
): ProgramOperationResult {
  const validated = validateProgramName(rawName);
  if (!validated.ok) return fail(validated.error);
  if (programs.length >= MAX_USER_PROGRAMS) return fail(PROGRAM_ERRORS.maxPrograms);

  const id = nextProgramId(programs, now);
  const session: CustomProgramSession = {
    id: 'session-1',
    name: suggestSessionName([]),
    exercises: [],
  };
  const program: CustomProgram = {
    id,
    name: validated.name,
    sessions: [session],
    createdAt: now,
    updatedAt: now,
  };
  return succeed([...programs, program], program);
}

export function duplicateProgram(
  programs: readonly CustomProgram[],
  programId: string,
  now: number = Date.now()
): ProgramOperationResult {
  const source = findResolvedProgram(programId, programs);
  if (!source) return fail(PROGRAM_ERRORS.programNotFound);
  if (programs.length >= MAX_USER_PROGRAMS) return fail(PROGRAM_ERRORS.maxPrograms);

  const id = nextProgramId(programs, now);
  const sessions: CustomProgramSession[] = source.sessions.map((session, index) => ({
    id: `session-${index + 1}`,
    name: session.name,
    exercises: cloneExercises(session.exercises),
  }));
  const copy: CustomProgram = {
    id,
    name: withCopySuffix(source.name, '(copie)', MAX_PROGRAM_NAME_LENGTH),
    sessions,
    createdAt: now,
    updatedAt: now,
  };
  return succeed([...programs, copy], copy);
}

export function renameProgram(
  programs: readonly CustomProgram[],
  programId: string,
  rawName: string,
  now: number = Date.now()
): ProgramOperationResult {
  if (isPresetProgramId(programId)) return fail(PROGRAM_ERRORS.presetNotRenamable);
  const validated = validateProgramName(rawName);
  if (!validated.ok) return fail(validated.error);
  const index = programs.findIndex((program) => program.id === programId);
  if (index < 0) return fail(PROGRAM_ERRORS.programNotFound);
  const current = programs[index];
  if (current.name === validated.name) return succeed([...programs], current);
  const updated: CustomProgram = { ...current, name: validated.name, updatedAt: now };
  const next = programs.map((program, position) => (position === index ? updated : program));
  return succeed(next, updated);
}

export function deleteProgram(
  programs: readonly CustomProgram[],
  programId: string
): ProgramOperationResult {
  if (isPresetProgramId(programId)) return fail(PROGRAM_ERRORS.presetNotDeletable);
  const index = programs.findIndex((program) => program.id === programId);
  if (index < 0) return fail(PROGRAM_ERRORS.programNotFound);
  return succeed(programs.filter((program) => program.id !== programId));
}

export function moveProgram(
  programs: readonly CustomProgram[],
  programId: string,
  direction: ProgramMoveDirection,
  now: number = Date.now()
): ProgramOperationResult {
  if (isPresetProgramId(programId)) return fail(PROGRAM_ERRORS.presetReadOnly);
  const index = programs.findIndex((program) => program.id === programId);
  if (index < 0) return fail(PROGRAM_ERRORS.programNotFound);
  const current = programs[index];
  if (!current) return fail(PROGRAM_ERRORS.programNotFound);
  const targetIndex = direction === 'up' ? index - 1 : index + 1;
  if (targetIndex < 0 || targetIndex >= programs.length) {
    return succeed([...programs], current);
  }
  const updated: CustomProgram = { ...current, updatedAt: now };
  const next = [...programs];
  next.splice(index, 1);
  next.splice(targetIndex, 0, updated);
  return succeed(next, updated);
}

export function addSession(
  programs: readonly CustomProgram[],
  programId: string,
  now: number = Date.now()
): ProgramOperationResult {
  if (isPresetProgramId(programId)) return fail(PROGRAM_ERRORS.presetReadOnly);
  const index = programs.findIndex((program) => program.id === programId);
  if (index < 0) return fail(PROGRAM_ERRORS.programNotFound);
  const current = programs[index];
  if (current.sessions.length >= MAX_SESSIONS_PER_PROGRAM) {
    return fail(PROGRAM_ERRORS.maxSessions);
  }
  const session: CustomProgramSession = {
    id: nextSessionId(current.sessions),
    name: suggestSessionName(current.sessions),
    exercises: [],
  };
  const updated: CustomProgram = {
    ...current,
    sessions: [...current.sessions, session],
    updatedAt: now,
  };
  const next = programs.map((program, position) => (position === index ? updated : program));
  return succeed(next, updated);
}

export function duplicateSession(
  programs: readonly CustomProgram[],
  programId: string,
  sessionId: string,
  now: number = Date.now()
): ProgramOperationResult {
  if (isPresetProgramId(programId)) return fail(PROGRAM_ERRORS.presetReadOnly);
  const programIndex = programs.findIndex((program) => program.id === programId);
  if (programIndex < 0) return fail(PROGRAM_ERRORS.programNotFound);
  const current = programs[programIndex];
  const sessionIndex = current.sessions.findIndex((session) => session.id === sessionId);
  if (sessionIndex < 0) return fail(PROGRAM_ERRORS.sessionNotFound);
  if (current.sessions.length >= MAX_SESSIONS_PER_PROGRAM) {
    return fail(PROGRAM_ERRORS.maxSessions);
  }
  const source = current.sessions[sessionIndex];
  const copy: CustomProgramSession = {
    id: nextSessionId(current.sessions),
    name: uniqueCopyName(source.name, current.sessions, MAX_SESSION_NAME_LENGTH),
    exercises: cloneExercises(source.exercises),
  };
  const sessions = [
    ...current.sessions.slice(0, sessionIndex + 1),
    copy,
    ...current.sessions.slice(sessionIndex + 1),
  ];
  const updated: CustomProgram = { ...current, sessions, updatedAt: now };
  const next = programs.map((program, position) => (position === programIndex ? updated : program));
  return succeed(next, updated);
}

export function deleteSession(
  programs: readonly CustomProgram[],
  programId: string,
  sessionId: string,
  now: number = Date.now()
): ProgramOperationResult {
  if (isPresetProgramId(programId)) return fail(PROGRAM_ERRORS.presetReadOnly);
  const programIndex = programs.findIndex((program) => program.id === programId);
  if (programIndex < 0) return fail(PROGRAM_ERRORS.programNotFound);
  const current = programs[programIndex];
  const sessionIndex = current.sessions.findIndex((session) => session.id === sessionId);
  if (sessionIndex < 0) return fail(PROGRAM_ERRORS.sessionNotFound);
  if (current.sessions.length <= 1) return fail(PROGRAM_ERRORS.lastSession);
  const updated: CustomProgram = {
    ...current,
    sessions: current.sessions.filter((session) => session.id !== sessionId),
    updatedAt: now,
  };
  const next = programs.map((program, position) => (position === programIndex ? updated : program));
  return succeed(next, updated);
}

export function moveSession(
  programs: readonly CustomProgram[],
  programId: string,
  sessionId: string,
  direction: ProgramMoveDirection,
  now: number = Date.now()
): ProgramOperationResult {
  if (isPresetProgramId(programId)) return fail(PROGRAM_ERRORS.presetReadOnly);
  const programIndex = programs.findIndex((program) => program.id === programId);
  if (programIndex < 0) return fail(PROGRAM_ERRORS.programNotFound);
  const current = programs[programIndex];
  const sessionIndex = current.sessions.findIndex((session) => session.id === sessionId);
  if (sessionIndex < 0) return fail(PROGRAM_ERRORS.sessionNotFound);
  const targetIndex = direction === 'up' ? sessionIndex - 1 : sessionIndex + 1;
  if (targetIndex < 0 || targetIndex >= current.sessions.length) {
    return succeed([...programs], current);
  }
  const sessions = [...current.sessions];
  const [moved] = sessions.splice(sessionIndex, 1);
  if (!moved) return fail(PROGRAM_ERRORS.sessionNotFound);
  sessions.splice(targetIndex, 0, moved);
  const updated: CustomProgram = { ...current, sessions, updatedAt: now };
  const next = programs.map((program, position) => (position === programIndex ? updated : program));
  return succeed(next, updated);
}

/**
 * Garde une sélection cohérente avec les programmes existants : retombe sur le
 * programme prédéfini si le programme a disparu, ou sur la première séance si la
 * séance sélectionnée a été supprimée.
 */
export function reconcileProgramSelection(
  programs: readonly CustomProgram[],
  selectedProgramId: string,
  selectedProgramSessionId: string | null
): { selectedProgramId: string; selectedProgramSessionId: string | null } {
  if (isPresetProgramId(selectedProgramId)) {
    return { selectedProgramId, selectedProgramSessionId: null };
  }
  const program = programs.find((candidate) => candidate.id === selectedProgramId);
  if (!program) {
    return { selectedProgramId: PRESET_PROGRAM_ID, selectedProgramSessionId: null };
  }
  const session = program.sessions.find((candidate) => candidate.id === selectedProgramSessionId);
  const fallback = session ?? program.sessions[0];
  return {
    selectedProgramId: program.id,
    selectedProgramSessionId: fallback ? fallback.id : null,
  };
}

export type ExerciseSetsValidation = { ok: true; sets: number } | { ok: false; error: string };
export type ExerciseRepsValidation = { ok: true; reps: string } | { ok: false; error: string };
export type ExerciseRestValidation = { ok: true; rest: number } | { ok: false; error: string };

/** Valide le nombre de séries d'une ligne (entier de 1 à 10). */
export function validateExerciseSets(raw: number): ExerciseSetsValidation {
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 1 || raw > MAX_EXERCISE_SETS) {
    return { ok: false, error: PROGRAM_ERRORS.exerciseSetsOutOfRange };
  }
  return { ok: true, sets: raw };
}

/** Valide et normalise (trim) les répétitions ou la durée d'une ligne (1 à 30 caractères). */
export function validateExerciseReps(raw: string): ExerciseRepsValidation {
  const reps = typeof raw === 'string' ? raw.trim() : '';
  if (!reps) return { ok: false, error: PROGRAM_ERRORS.exerciseRepsRequired };
  if (reps.length > MAX_EXERCISE_REPS_LENGTH) {
    return { ok: false, error: PROGRAM_ERRORS.exerciseRepsTooLong };
  }
  return { ok: true, reps };
}

/** Valide le repos d'une ligne en secondes (entier de 0 à 300). */
export function validateExerciseRest(raw: number): ExerciseRestValidation {
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 0 || raw > MAX_EXERCISE_REST_SEC) {
    return { ok: false, error: PROGRAM_ERRORS.exerciseRestOutOfRange };
  }
  return { ok: true, rest: raw };
}

export type SessionExercisePatch = Partial<Pick<CustomProgramExercise, 'sets' | 'reps' | 'rest'>>;

export type SessionSaveInput = Pick<CustomProgramSession, 'name' | 'exercises'>;

interface SessionLocation {
  programIndex: number;
  sessionIndex: number;
  program: CustomProgram;
  session: CustomProgramSession;
}

type SessionLocationResult = { ok: true; location: SessionLocation } | { ok: false; error: string };

function locateCustomSession(
  programs: readonly CustomProgram[],
  programId: string,
  sessionId: string
): SessionLocationResult {
  if (isPresetProgramId(programId)) {
    return { ok: false, error: PROGRAM_ERRORS.presetReadOnly };
  }
  const programIndex = programs.findIndex((program) => program.id === programId);
  if (programIndex < 0) return { ok: false, error: PROGRAM_ERRORS.programNotFound };
  const program = programs[programIndex];
  if (!program) return { ok: false, error: PROGRAM_ERRORS.programNotFound };
  const sessionIndex = program.sessions.findIndex((session) => session.id === sessionId);
  if (sessionIndex < 0) return { ok: false, error: PROGRAM_ERRORS.sessionNotFound };
  const session = program.sessions[sessionIndex];
  if (!session) return { ok: false, error: PROGRAM_ERRORS.sessionNotFound };
  return { ok: true, location: { programIndex, sessionIndex, program, session } };
}

function commitSession(
  programs: readonly CustomProgram[],
  location: SessionLocation,
  session: CustomProgramSession,
  now: number
): ProgramOperationSuccess {
  const sessions = location.program.sessions.map((candidate, index) =>
    index === location.sessionIndex ? session : candidate
  );
  const updated: CustomProgram = { ...location.program, sessions, updatedAt: now };
  const next = programs.map((program, index) =>
    index === location.programIndex ? updated : program
  );
  return { ok: true, programs: next, program: updated };
}

function hasDuplicateSessionName(program: CustomProgram, sessionId: string, name: string): boolean {
  const needle = name.trim().toLowerCase();
  return program.sessions.some(
    (session) => session.id !== sessionId && session.name.trim().toLowerCase() === needle
  );
}

function sessionsEqual(a: CustomProgramSession, b: SessionSaveInput): boolean {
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

/** Renomme une séance personnalisée (1–60 caractères, nom unique dans le programme). */
export function renameSession(
  programs: readonly CustomProgram[],
  programId: string,
  sessionId: string,
  rawName: string,
  now: number = Date.now()
): ProgramOperationResult {
  const located = locateCustomSession(programs, programId, sessionId);
  if (!located.ok) return fail(located.error);
  const validated = validateSessionName(rawName);
  if (!validated.ok) return fail(validated.error);
  const { location } = located;
  if (hasDuplicateSessionName(location.program, sessionId, validated.name)) {
    return fail(PROGRAM_ERRORS.sessionNameDuplicate);
  }
  if (location.session.name === validated.name) {
    return succeed([...programs], location.program);
  }
  return commitSession(programs, location, { ...location.session, name: validated.name }, now);
}

/** Ajoute des exercices du catalogue à la fin de la séance, dans l'ordre demandé. */
export function addSessionExercises(
  programs: readonly CustomProgram[],
  programId: string,
  sessionId: string,
  exerciseIds: readonly string[],
  now: number = Date.now(),
  catalog: readonly Exercise[] = CATALOG
): ProgramOperationResult {
  const located = locateCustomSession(programs, programId, sessionId);
  if (!located.ok) return fail(located.error);
  if (!Array.isArray(exerciseIds) || exerciseIds.length === 0) {
    return fail(PROGRAM_ERRORS.exerciseSelectionEmpty);
  }
  const { location } = located;
  const existing = new Set(location.session.exercises.map((exercise) => exercise.exerciseId));
  const batch = new Set<string>();
  const catalogExercises: Exercise[] = [];
  for (const exerciseId of exerciseIds) {
    if (typeof exerciseId !== 'string') {
      return fail(PROGRAM_ERRORS.exerciseCatalogNotFound);
    }
    const candidate = findCatalogExercise(exerciseId, catalog);
    if (!candidate) return fail(PROGRAM_ERRORS.exerciseCatalogNotFound);
    if (existing.has(exerciseId)) return fail(PROGRAM_ERRORS.exerciseAlreadyInSession);
    if (batch.has(exerciseId)) return fail(PROGRAM_ERRORS.exerciseDuplicateInSelection);
    batch.add(exerciseId);
    catalogExercises.push(candidate);
  }
  if (location.session.exercises.length + catalogExercises.length > MAX_EXERCISES_PER_SESSION) {
    return fail(PROGRAM_ERRORS.maxExercises);
  }

  let exercises = [...location.session.exercises];
  for (const exercise of catalogExercises) {
    const row: CustomProgramExercise = {
      id: nextExerciseRowId(exercises),
      exerciseId: exercise.id,
      sets: exercise.sets,
      reps: exercise.reps,
      rest: exercise.rest,
    };
    exercises = [...exercises, row];
  }
  return commitSession(programs, location, { ...location.session, exercises }, now);
}

/** Retire une ligne d'exercice d'une séance personnalisée. */
export function removeSessionExercise(
  programs: readonly CustomProgram[],
  programId: string,
  sessionId: string,
  exerciseRowId: string,
  now: number = Date.now()
): ProgramOperationResult {
  const located = locateCustomSession(programs, programId, sessionId);
  if (!located.ok) return fail(located.error);
  const { location } = located;
  if (!location.session.exercises.some((exercise) => exercise.id === exerciseRowId)) {
    return fail(PROGRAM_ERRORS.sessionExerciseNotFound);
  }
  const exercises = location.session.exercises.filter((exercise) => exercise.id !== exerciseRowId);
  return commitSession(programs, location, { ...location.session, exercises }, now);
}

/** Déplace une ligne d'exercice vers le haut ou le bas (no-op aux bornes). */
export function moveSessionExercise(
  programs: readonly CustomProgram[],
  programId: string,
  sessionId: string,
  exerciseRowId: string,
  direction: ProgramMoveDirection,
  now: number = Date.now()
): ProgramOperationResult {
  const located = locateCustomSession(programs, programId, sessionId);
  if (!located.ok) return fail(located.error);
  const { location } = located;
  const index = location.session.exercises.findIndex((exercise) => exercise.id === exerciseRowId);
  if (index < 0) return fail(PROGRAM_ERRORS.sessionExerciseNotFound);
  const targetIndex = direction === 'up' ? index - 1 : index + 1;
  if (targetIndex < 0 || targetIndex >= location.session.exercises.length) {
    return succeed([...programs], location.program);
  }
  const exercises = [...location.session.exercises];
  const [moved] = exercises.splice(index, 1);
  if (!moved) return fail(PROGRAM_ERRORS.sessionExerciseNotFound);
  exercises.splice(targetIndex, 0, moved);
  return commitSession(programs, location, { ...location.session, exercises }, now);
}

/** Met à jour séries, répétitions/durée et/ou repos d'une ligne, avec validation atomique. */
export function updateSessionExercise(
  programs: readonly CustomProgram[],
  programId: string,
  sessionId: string,
  exerciseRowId: string,
  patch: SessionExercisePatch,
  now: number = Date.now()
): ProgramOperationResult {
  const located = locateCustomSession(programs, programId, sessionId);
  if (!located.ok) return fail(located.error);
  const { location } = located;
  const index = location.session.exercises.findIndex((exercise) => exercise.id === exerciseRowId);
  const current = location.session.exercises[index];
  if (index < 0 || !current) return fail(PROGRAM_ERRORS.sessionExerciseNotFound);

  const sets =
    patch.sets === undefined
      ? { ok: true as const, sets: current.sets }
      : validateExerciseSets(patch.sets);
  if (!sets.ok) return fail(sets.error);
  const reps =
    patch.reps === undefined
      ? { ok: true as const, reps: current.reps }
      : validateExerciseReps(patch.reps);
  if (!reps.ok) return fail(reps.error);
  const rest =
    patch.rest === undefined
      ? { ok: true as const, rest: current.rest }
      : validateExerciseRest(patch.rest);
  if (!rest.ok) return fail(rest.error);

  if (current.sets === sets.sets && current.reps === reps.reps && current.rest === rest.rest) {
    return succeed([...programs], location.program);
  }
  const updatedRow: CustomProgramExercise = {
    ...current,
    sets: sets.sets,
    reps: reps.reps,
    rest: rest.rest,
  };
  const exercises = location.session.exercises.map((exercise, position) =>
    position === index ? updatedRow : exercise
  );
  return commitSession(programs, location, { ...location.session, exercises }, now);
}

/** Remplace l'exercice ciblé par un autre du catalogue en conservant ses réglages. */
export function replaceSessionExercise(
  programs: readonly CustomProgram[],
  programId: string,
  sessionId: string,
  exerciseRowId: string,
  exerciseId: string,
  now: number = Date.now(),
  catalog: readonly Exercise[] = CATALOG
): ProgramOperationResult {
  const located = locateCustomSession(programs, programId, sessionId);
  if (!located.ok) return fail(located.error);
  const { location } = located;
  const index = location.session.exercises.findIndex((exercise) => exercise.id === exerciseRowId);
  const current = location.session.exercises[index];
  if (index < 0 || !current) return fail(PROGRAM_ERRORS.sessionExerciseNotFound);
  if (!findCatalogExercise(exerciseId, catalog)) {
    return fail(PROGRAM_ERRORS.exerciseCatalogNotFound);
  }
  if (current.exerciseId === exerciseId) {
    return succeed([...programs], location.program);
  }
  const duplicate = location.session.exercises.some(
    (exercise, position) => position !== index && exercise.exerciseId === exerciseId
  );
  if (duplicate) return fail(PROGRAM_ERRORS.exerciseAlreadyInSession);
  const exercises = location.session.exercises.map((exercise, position) =>
    position === index ? { ...exercise, exerciseId } : exercise
  );
  return commitSession(programs, location, { ...location.session, exercises }, now);
}

type SessionExercisesValidation =
  { ok: true; exercises: CustomProgramExercise[] } | { ok: false; error: string };

/** Validation commune des lignes d'une séance (bornes, catalogue, doublons). */
function validateSessionExercises(
  edited: SessionSaveInput,
  catalog: readonly Exercise[]
): SessionExercisesValidation {
  if (!edited || !Array.isArray(edited.exercises)) {
    return { ok: false, error: PROGRAM_ERRORS.sessionExerciseInvalidId };
  }
  if (edited.exercises.length > MAX_EXERCISES_PER_SESSION) {
    return { ok: false, error: PROGRAM_ERRORS.maxExercises };
  }
  const seenIds = new Set<string>();
  const seenExerciseIds = new Set<string>();
  const normalized: CustomProgramExercise[] = [];
  for (const row of edited.exercises) {
    if (!row || typeof row !== 'object') {
      return { ok: false, error: PROGRAM_ERRORS.sessionExerciseInvalidId };
    }
    const id = typeof row.id === 'string' ? row.id.trim() : '';
    if (!id || id.length > 64) {
      return { ok: false, error: PROGRAM_ERRORS.sessionExerciseInvalidId };
    }
    if (seenIds.has(id)) {
      return { ok: false, error: PROGRAM_ERRORS.sessionExerciseIdDuplicate };
    }
    seenIds.add(id);
    if (typeof row.exerciseId !== 'string' || !findCatalogExercise(row.exerciseId, catalog)) {
      return { ok: false, error: PROGRAM_ERRORS.exerciseCatalogNotFound };
    }
    if (seenExerciseIds.has(row.exerciseId)) {
      return { ok: false, error: PROGRAM_ERRORS.exerciseAlreadyInSession };
    }
    seenExerciseIds.add(row.exerciseId);
    const sets = validateExerciseSets(row.sets);
    if (!sets.ok) return { ok: false, error: sets.error };
    const reps = validateExerciseReps(row.reps);
    if (!reps.ok) return { ok: false, error: reps.error };
    const rest = validateExerciseRest(row.rest);
    if (!rest.ok) return { ok: false, error: rest.error };
    normalized.push({
      id,
      exerciseId: row.exerciseId,
      sets: sets.sets,
      reps: reps.reps,
      rest: rest.rest,
    });
  }
  return { ok: true, exercises: normalized };
}

/**
 * Crée une nouvelle séance dans un programme personnalisé à partir d'un
 * brouillon (ex. proposition du coach IA) en validant nom unique, catalogue,
 * bornes et doublons. N'enregistre rien tant que l'utilisateur ne valide pas.
 */
export function createSession(
  programs: readonly CustomProgram[],
  programId: string,
  edited: SessionSaveInput,
  now: number = Date.now(),
  catalog: readonly Exercise[] = CATALOG
): ProgramOperationResult {
  if (isPresetProgramId(programId)) return fail(PROGRAM_ERRORS.presetReadOnly);
  const programIndex = programs.findIndex((program) => program.id === programId);
  if (programIndex < 0) return fail(PROGRAM_ERRORS.programNotFound);
  const current = programs[programIndex];
  if (!current) return fail(PROGRAM_ERRORS.programNotFound);
  if (current.sessions.length >= MAX_SESSIONS_PER_PROGRAM) {
    return fail(PROGRAM_ERRORS.maxSessions);
  }
  const validatedName = validateSessionName(edited?.name);
  if (!validatedName.ok) return fail(validatedName.error);
  const needle = validatedName.name.trim().toLowerCase();
  if (current.sessions.some((session) => session.name.trim().toLowerCase() === needle)) {
    return fail(PROGRAM_ERRORS.sessionNameDuplicate);
  }
  const validatedExercises = validateSessionExercises(edited, catalog);
  if (!validatedExercises.ok) return fail(validatedExercises.error);
  const session: CustomProgramSession = {
    id: nextSessionId(current.sessions),
    name: validatedName.name,
    exercises: validatedExercises.exercises,
  };
  const updated: CustomProgram = {
    ...current,
    sessions: [...current.sessions, session],
    updatedAt: now,
  };
  const next = programs.map((program, position) => (position === programIndex ? updated : program));
  return succeed(next, updated);
}

/** Enregistre une séance éditée (nom + lignes) en validant toutes les bornes et le catalogue. */
export function saveSession(
  programs: readonly CustomProgram[],
  programId: string,
  sessionId: string,
  edited: SessionSaveInput,
  now: number = Date.now(),
  catalog: readonly Exercise[] = CATALOG
): ProgramOperationResult {
  const located = locateCustomSession(programs, programId, sessionId);
  if (!located.ok) return fail(located.error);
  const { location } = located;
  const validatedName = validateSessionName(edited?.name);
  if (!validatedName.ok) return fail(validatedName.error);
  if (hasDuplicateSessionName(location.program, sessionId, validatedName.name)) {
    return fail(PROGRAM_ERRORS.sessionNameDuplicate);
  }
  const validatedExercises = validateSessionExercises(edited, catalog);
  if (!validatedExercises.ok) return fail(validatedExercises.error);
  const nextSession: CustomProgramSession = {
    id: location.session.id,
    name: validatedName.name,
    exercises: validatedExercises.exercises,
  };
  if (sessionsEqual(location.session, nextSession)) {
    return succeed([...programs], location.program);
  }
  return commitSession(programs, location, nextSession, now);
}
