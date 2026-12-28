import {
  MAX_HISTORY,
  MAX_HOLD_MS,
  exerciseFinished,
  nextExerciseIndex,
  nextSuggestedFromHistory,
  sessionFinished,
  timedTargetSec,
} from './helpers';
import { LEGACY_PROGRAM } from './legacyProgram';
import {
  isPresetSessionFor,
  presetProgramIdForSession,
  presetProgramName,
  presetSession,
} from './presets';
import { reconcileProgramSelection } from './programs';
import {
  defaultReminderSettings,
  normalizeReminderSettings,
  reconcileReminderTarget,
} from './reminders';
import {
  appStateSchema,
  customProgramSchema,
  exerciseSchema,
  legacyStateV1Schema,
  themePreferenceSchema,
  workoutLogSchema,
} from './schemas';
import {
  LEGACY_SCHEMA_VERSION_V2,
  MAX_USER_PROGRAMS,
  PRESET_PROGRAM_ID,
  PRESET_PROGRAM_NAME,
  SCHEMA_VERSION,
  isPresetProgramId,
} from './types';
import { resolvePresetSession, resolveWorkoutSession } from './workout';
import type {
  ActiveWorkout,
  AppState,
  CustomProgram,
  Exercise,
  HoldState,
  PresetProgramId,
  ReminderSettings,
  RestState,
  SessionId,
  Settings,
  ThemePreference,
  WorkoutLog,
} from './types';

export const STORAGE_KEY = 'fullbody.v1';
export const LEGACY_STORAGE_KEY = STORAGE_KEY;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isSessionId(value: unknown): value is SessionId {
  return presetProgramIdForSession(value) !== null;
}

/**
 * Normalise la préférence de thème stockée :
 * - absente (anciens états PWA / v1 sans thème) → `dark`, défaut de l'app ;
 * - invalide → `auto` (comportement historique conservé pour la compatibilité
 *   avec les imports de la PWA) ;
 * - valide (`auto`, `light`, `dark`) → conservée telle quelle.
 */
function parseTheme(value: unknown): ThemePreference {
  if (value === undefined) return 'dark';
  const parsed = themePreferenceSchema.safeParse(value);
  return parsed.success ? parsed.data : 'auto';
}

export function defaultAppState(): AppState {
  return {
    schemaVersion: SCHEMA_VERSION,
    selectedSession: 'A',
    active: null,
    history: [],
    settings: { theme: 'dark', sound: true },
    programs: [],
    selectedProgramId: PRESET_PROGRAM_ID,
    selectedProgramSessionId: null,
    reminders: defaultReminderSettings(),
  };
}

function presetLogMetadata(
  programId: PresetProgramId,
  session: SessionId
): Pick<WorkoutLog, 'programId' | 'programName' | 'session' | 'sessionName'> {
  const preset = presetSession(programId, session);
  return {
    programId,
    programName: presetProgramName(programId) ?? '',
    session,
    sessionName: preset?.title ?? `Séance ${session}`,
  };
}

function resolveLogMetadata(
  raw: Record<string, unknown>,
  programs: readonly CustomProgram[]
): Pick<WorkoutLog, 'programId' | 'programName' | 'session' | 'sessionName'> | null {
  if (raw.programId === undefined || isPresetProgramId(raw.programId)) {
    const programId =
      raw.programId === undefined
        ? presetProgramIdForSession(raw.session)
        : isPresetSessionFor(raw.programId, raw.session)
          ? raw.programId
          : null;
    if (programId && isSessionId(raw.session)) return presetLogMetadata(programId, raw.session);
    if (isPresetProgramId(raw.programId)) return null;
  }
  if (
    isNonEmptyString(raw.programId) &&
    isNonEmptyString(raw.programName) &&
    isNonEmptyString(raw.session) &&
    isNonEmptyString(raw.sessionName)
  ) {
    return {
      programId: raw.programId,
      programName: raw.programName,
      session: raw.session,
      sessionName: raw.sessionName,
    };
  }
  if (isNonEmptyString(raw.programId) && isNonEmptyString(raw.session)) {
    const resolved = resolveWorkoutSession(raw.programId, raw.session, programs);
    if (resolved) {
      return {
        programId: resolved.programId,
        programName: resolved.programName,
        session: resolved.sessionId,
        sessionName: resolved.sessionName,
      };
    }
  }
  return null;
}

function normalizeLegacyLog(raw: unknown): WorkoutLog | null {
  if (!isRecord(raw)) return null;
  if (!isSessionId(raw.session)) return null;
  const legacyProgramId = presetProgramIdForSession(raw.session);
  const legacySession = legacyProgramId ? presetSession(legacyProgramId, raw.session) : null;
  if (!legacyProgramId || !legacySession) return null;
  const finishedAt = raw.finishedAt;
  if (typeof finishedAt !== 'number' || !Number.isFinite(finishedAt)) return null;
  if (Number.isNaN(new Date(finishedAt).getTime())) return null;
  const setsDone = raw.setsDone;
  const setsTotal = raw.setsTotal;
  const durationSec = raw.durationSec;
  if (typeof setsDone !== 'number' || !Number.isFinite(setsDone)) return null;
  if (typeof setsTotal !== 'number' || !Number.isFinite(setsTotal)) return null;
  if (typeof durationSec !== 'number' || !Number.isFinite(durationSec)) return null;
  if (setsDone < 0 || setsTotal <= 0 || setsDone > setsTotal) return null;
  if (durationSec < 0) return null;
  // app.js (validLog) acceptait des compteurs fractionnaires : ils sont ici écartés
  // comme corrompus pour respecter le schéma entier et ne pas fausser les statistiques.
  if (!isNonNegativeInteger(setsDone) || !isNonNegativeInteger(setsTotal)) return null;

  const exercisesTotal = isNonNegativeInteger(raw.exercisesTotal)
    ? raw.exercisesTotal
    : legacySession.exercises.length;
  const exercisesDone = isNonNegativeInteger(raw.exercisesDone)
    ? Math.min(raw.exercisesDone, exercisesTotal)
    : 0;
  const skipped = isNonNegativeInteger(raw.skipped) ? Math.min(raw.skipped, exercisesTotal) : 0;
  const rawStartedAt = raw.startedAt;
  const startedAt =
    typeof rawStartedAt === 'number' && Number.isFinite(rawStartedAt) && rawStartedAt >= 0
      ? rawStartedAt
      : Math.max(0, finishedAt - Math.round(durationSec * 1000));
  const candidate: WorkoutLog = {
    id: isNonEmptyString(raw.id) ? raw.id : `s${finishedAt}`,
    ...presetLogMetadata(legacyProgramId, raw.session),
    startedAt,
    finishedAt,
    durationSec,
    setsDone,
    setsTotal,
    exercisesDone,
    exercisesTotal,
    skipped,
  };
  const parsed = workoutLogSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

function normalizeCurrentLog(raw: unknown, programs: readonly CustomProgram[]): WorkoutLog | null {
  if (!isRecord(raw)) return null;
  const metadata = resolveLogMetadata(raw, programs);
  if (!metadata) return null;
  const parsed = workoutLogSchema.safeParse({ ...raw, ...metadata });
  return parsed.success ? parsed.data : null;
}

function normalizeHistory(
  rawHistory: unknown,
  legacy: boolean,
  programs: readonly CustomProgram[] = []
): WorkoutLog[] {
  if (!Array.isArray(rawHistory)) return [];
  const history: WorkoutLog[] = [];
  for (const entry of rawHistory) {
    const log = legacy ? normalizeLegacyLog(entry) : normalizeCurrentLog(entry, programs);
    if (log) history.push(log);
    if (history.length >= MAX_HISTORY) break;
  }
  return history;
}

function normalizeExerciseSnapshot(raw: unknown): Exercise[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const exercises: Exercise[] = [];
  for (const item of raw) {
    const parsed = exerciseSchema.safeParse(item);
    if (!parsed.success) return null;
    exercises.push(parsed.data);
  }
  return exercises;
}

function programNameOf(programs: readonly CustomProgram[], programId: string): string | null {
  if (isPresetProgramId(programId)) return presetProgramName(programId);
  return programs.find((program) => program.id === programId)?.name ?? null;
}

function sessionNameOf(
  programs: readonly CustomProgram[],
  programId: string,
  sessionId: string
): string | null {
  if (isPresetProgramId(programId)) {
    const preset = presetSession(programId, sessionId);
    return preset ? preset.title : null;
  }
  const program = programs.find((candidate) => candidate.id === programId);
  return program?.sessions.find((session) => session.id === sessionId)?.name ?? null;
}

interface ActiveBase {
  programId: string;
  programName: string;
  session: string;
  sessionName: string;
  exercises: Exercise[];
}

function resolveActiveBase(
  raw: Record<string, unknown>,
  programs: readonly CustomProgram[]
): ActiveBase | null {
  const snapshot = normalizeExerciseSnapshot(raw.exercises);
  if (snapshot) {
    if (!isNonEmptyString(raw.programId) || !isNonEmptyString(raw.session)) return null;
    if (isPresetProgramId(raw.programId) && !isPresetSessionFor(raw.programId, raw.session)) {
      return null;
    }
    const programName = (
      isNonEmptyString(raw.programName) ? raw.programName : programNameOf(programs, raw.programId)
    )?.trim();
    const sessionName = (
      isNonEmptyString(raw.sessionName)
        ? raw.sessionName
        : sessionNameOf(programs, raw.programId, raw.session)
    )?.trim();
    if (!programName || !sessionName) return null;
    return {
      programId: raw.programId,
      programName,
      session: raw.session,
      sessionName,
      exercises: snapshot,
    };
  }
  if (raw.exercises !== undefined) return null;
  // Legacy `fullbody.v1` et v2 : séance active sans snapshot ; l'identifiant de
  // séance détermine le programme prédéfini (A–D pour Push / Pull, ids PPL sinon).
  if (!isSessionId(raw.session)) return null;
  const programId = presetProgramIdForSession(raw.session);
  const resolved = programId ? resolvePresetSession(programId, raw.session) : null;
  if (!resolved) return null;
  return {
    programId: resolved.programId,
    programName: resolved.programName,
    session: resolved.sessionId,
    sessionName: resolved.sessionName,
    exercises: resolved.exercises,
  };
}

function legacyActiveBase(raw: Record<string, unknown>): ActiveBase | null {
  if (raw.exercises !== undefined) return null;
  if (raw.session !== 'A' && raw.session !== 'B') return null;
  const legacy = LEGACY_PROGRAM[raw.session];
  return {
    programId: PRESET_PROGRAM_ID,
    programName: PRESET_PROGRAM_NAME,
    session: raw.session,
    sessionName: legacy.title,
    exercises: legacy.exercises.map((exercise) => ({ ...exercise })),
  };
}

function buildActiveWorkout(
  base: ActiveBase,
  raw: Record<string, unknown>,
  now: number
): ActiveWorkout | null {
  if (!Array.isArray(raw.done) || raw.done.length < 1 || raw.done.length > base.exercises.length) {
    return null;
  }
  const done: boolean[][] = [];
  for (let index = 0; index < raw.done.length; index += 1) {
    const sets = raw.done[index];
    if (!Array.isArray(sets) || sets.length !== base.exercises[index].sets) return null;
    done.push(sets.map((value) => Boolean(value)));
  }
  const fullDone = base.exercises.map((exercise, index) =>
    index < done.length ? done[index] : Array<boolean>(exercise.sets).fill(false)
  );
  const skippedSource: unknown[] | Record<string, unknown> | null =
    Array.isArray(raw.skipped) || isRecord(raw.skipped) ? raw.skipped : null;
  const skipped = base.exercises.map((_, index) => {
    if (!skippedSource) return false;
    return Array.isArray(skippedSource)
      ? Boolean(skippedSource[index])
      : Boolean(skippedSource[String(index)]);
  });

  let currentIndex = Number.isInteger(raw.currentIndex) ? (raw.currentIndex as number) : 0;
  if (currentIndex < 0 || currentIndex >= base.exercises.length) currentIndex = 0;

  let rest: RestState | null = null;
  if (isRecord(raw.rest)) {
    const endsAt = Number(raw.rest.endsAt);
    const totalMs = Number(raw.rest.totalMs);
    const origin = Number.isInteger(raw.rest.origin) ? (raw.rest.origin as number) : currentIndex;
    const advanceTo = Number.isInteger(raw.rest.advanceTo)
      ? (raw.rest.advanceTo as number)
      : currentIndex;
    if (
      Number.isFinite(endsAt) &&
      Number.isFinite(totalMs) &&
      origin >= 0 &&
      origin < base.exercises.length &&
      advanceTo >= 0 &&
      advanceTo < base.exercises.length
    ) {
      rest = { endsAt, totalMs: Math.max(1000, totalMs), origin, advanceTo };
    }
  }

  let hold: HoldState | null = null;
  if (timedTargetSec(base.exercises[currentIndex]) && isRecord(raw.hold)) {
    const elapsedMs = Number(raw.hold.elapsedMs);
    const startedAt = Number(raw.hold.startedAt);
    if (Number.isFinite(elapsedMs) && elapsedMs >= 0) {
      const running = raw.hold.running === true && Number.isFinite(startedAt) && startedAt > 0;
      hold = {
        elapsedMs: Math.min(elapsedMs, MAX_HOLD_MS),
        running,
        startedAt: running ? startedAt : 0,
      };
    }
  }

  const startedAt =
    typeof raw.startedAt === 'number' && Number.isFinite(raw.startedAt) && raw.startedAt >= 0
      ? raw.startedAt
      : now;

  return {
    ...base,
    startedAt,
    currentIndex,
    done: fullDone,
    skipped,
    rest,
    hold,
  };
}

export function normalizeActiveWorkout(
  raw: unknown,
  now: number = Date.now(),
  programs: readonly CustomProgram[] = []
): ActiveWorkout | null {
  if (!isRecord(raw)) return null;
  const base = resolveActiveBase(raw, programs);
  if (base) {
    const active = buildActiveWorkout(base, raw, now);
    if (active) return active;
  }
  // Ancienne séance active A/B du programme remplacé : conservée avec ses exercices d'origine.
  const legacy = legacyActiveBase(raw);
  return legacy ? buildActiveWorkout(legacy, raw, now) : null;
}

function normalizeSettings(raw: unknown): Settings {
  const source = isRecord(raw) ? raw : {};
  return {
    theme: parseTheme(source.theme),
    sound: source.sound !== false,
  };
}

function normalizePrograms(raw: unknown): CustomProgram[] {
  if (!Array.isArray(raw)) return [];
  const programs: CustomProgram[] = [];
  const ids = new Set<string>();
  for (const entry of raw) {
    const parsed = customProgramSchema.safeParse(entry);
    if (!parsed.success || ids.has(parsed.data.id)) continue;
    ids.add(parsed.data.id);
    programs.push(parsed.data);
    if (programs.length >= MAX_USER_PROGRAMS) break;
  }
  return programs;
}

interface ProgramSelection {
  selectedProgramId: string;
  selectedProgramSessionId: string | null;
}

function resolveProgramSelection(
  rawProgramId: unknown,
  rawSessionId: unknown,
  programs: CustomProgram[]
): ProgramSelection {
  if (typeof rawProgramId !== 'string' || rawProgramId.length === 0) {
    return { selectedProgramId: PRESET_PROGRAM_ID, selectedProgramSessionId: null };
  }
  if (isPresetProgramId(rawProgramId)) {
    return { selectedProgramId: rawProgramId, selectedProgramSessionId: null };
  }
  const sessionId =
    typeof rawSessionId === 'string' && rawSessionId.length > 0 ? rawSessionId : null;
  return reconcileProgramSelection(programs, rawProgramId, sessionId);
}

function hasActiveTarget(active: ActiveWorkout, programs: readonly CustomProgram[]): boolean {
  if (isPresetProgramId(active.programId)) {
    return isPresetSessionFor(active.programId, active.session);
  }
  const program = programs.find((candidate) => candidate.id === active.programId);
  return Boolean(program?.sessions.some((session) => session.id === active.session));
}

function finalizeState(
  selectedSession: SessionId,
  activeInput: ActiveWorkout | null,
  history: WorkoutLog[],
  settings: Settings,
  now: number,
  programs: CustomProgram[],
  selectedProgramId: string,
  selectedProgramSessionId: string | null,
  reminders: ReminderSettings = defaultReminderSettings()
): AppState {
  let active =
    activeInput && hasActiveTarget(activeInput, programs)
      ? {
          ...activeInput,
          exercises: activeInput.exercises.map((exercise) => ({
            ...exercise,
            muscleGroups: [...exercise.muscleGroups],
          })),
          done: activeInput.done.map((sets) => [...sets]),
          skipped: [...activeInput.skipped],
        }
      : null;
  let selected = selectedSession;

  if (active) {
    if (active.rest && active.rest.endsAt <= now) {
      const rest = active.rest;
      if (active.currentIndex === rest.origin && exerciseFinished(active, rest.origin)) {
        active.currentIndex = rest.advanceTo;
      }
      active.rest = null;
    }
    if (!sessionFinished(active) && exerciseFinished(active, active.currentIndex)) {
      active.currentIndex = nextExerciseIndex(active, active.currentIndex);
    }
    if (active.hold && timedTargetSec(active.exercises[active.currentIndex]) === 0) {
      active.hold = null;
    }
    if (sessionFinished(active)) active = null;
  }

  let selection: ProgramSelection;
  if (active) {
    if (isPresetProgramId(active.programId)) {
      selected = active.session as SessionId;
      selection = { selectedProgramId: active.programId, selectedProgramSessionId: null };
    } else {
      if (!isSessionId(selected)) selected = nextSuggestedFromHistory(history);
      selection = {
        selectedProgramId: active.programId,
        selectedProgramSessionId: active.session,
      };
    }
  } else {
    selection = reconcileProgramSelection(programs, selectedProgramId, selectedProgramSessionId);
    if (isPresetProgramId(selection.selectedProgramId)) {
      if (!isPresetSessionFor(selection.selectedProgramId, selected)) {
        selected = nextSuggestedFromHistory(history, selection.selectedProgramId);
      }
    } else if (!isSessionId(selected)) {
      selected = nextSuggestedFromHistory(history);
    }
  }
  const normalizedReminders = normalizeReminderSettings(reminders, programs);
  const base = {
    schemaVersion: SCHEMA_VERSION,
    selectedSession: selected,
    history: history.slice(0, MAX_HISTORY),
    settings,
    programs,
    selectedProgramId: selection.selectedProgramId,
    selectedProgramSessionId: selection.selectedProgramSessionId,
    reminders: normalizedReminders,
  };
  const candidate: AppState = { ...base, active };
  if (appStateSchema.safeParse(candidate).success) return candidate;
  const repaired: AppState = { ...base, active: null };
  if (appStateSchema.safeParse(repaired).success) return repaired;
  return {
    schemaVersion: SCHEMA_VERSION,
    selectedSession: isSessionId(selected) ? selected : 'A',
    active: null,
    history: history.filter((log) => workoutLogSchema.safeParse(log).success).slice(0, MAX_HISTORY),
    settings: { theme: parseTheme(settings.theme), sound: settings.sound !== false },
    programs: [],
    selectedProgramId: PRESET_PROGRAM_ID,
    selectedProgramSessionId: null,
    reminders: defaultReminderSettings(),
  };
}

function resolveSelectedSession(
  rawSelected: unknown,
  active: ActiveWorkout | null,
  history: WorkoutLog[]
): SessionId {
  if (isSessionId(rawSelected)) return rawSelected;
  if (
    active &&
    isPresetProgramId(active.programId) &&
    isPresetSessionFor(active.programId, active.session)
  ) {
    return active.session;
  }
  return nextSuggestedFromHistory(history, PRESET_PROGRAM_ID);
}

function parseCurrentState(raw: Record<string, unknown>, now: number): AppState {
  const programs = normalizePrograms(raw.programs);
  const history = normalizeHistory(raw.history, false, programs);
  const active = normalizeActiveWorkout(raw.active, now, programs);
  const selectedSession = resolveSelectedSession(raw.selectedSession, active, history);
  const settings = normalizeSettings(raw.settings);
  const selection = resolveProgramSelection(
    raw.selectedProgramId,
    raw.selectedProgramSessionId,
    programs
  );
  const reminders = normalizeReminderSettings(raw.reminders, programs);
  return finalizeState(
    selectedSession,
    active,
    history,
    settings,
    now,
    programs,
    selection.selectedProgramId,
    selection.selectedProgramSessionId,
    reminders
  );
}

export function migrateLegacyState(raw: unknown, now: number = Date.now()): AppState {
  if (!isRecord(raw)) return defaultAppState();
  const legacy = legacyStateV1Schema.safeParse(raw);
  if (!legacy.success) return defaultAppState();
  const source = legacy.data;
  const history = normalizeHistory(source.history, true);
  const active = normalizeActiveWorkout(source.active, now);
  const selectedSession = resolveSelectedSession(source.selectedSession, active, history);
  const settings: Settings = {
    theme: parseTheme(source.theme),
    sound: source.soundOn !== false,
  };
  return finalizeState(
    selectedSession,
    active,
    history,
    settings,
    now,
    [],
    presetProgramIdForSession(selectedSession) ?? PRESET_PROGRAM_ID,
    null
  );
}

export function parseAppState(raw: unknown, now: number = Date.now()): AppState {
  if (!isRecord(raw)) return defaultAppState();
  if (raw.schemaVersion !== undefined) {
    if (raw.schemaVersion !== SCHEMA_VERSION && raw.schemaVersion !== LEGACY_SCHEMA_VERSION_V2) {
      return defaultAppState();
    }
    return parseCurrentState(raw, now);
  }
  return migrateLegacyState(raw, now);
}

export function parseStoredAppState(
  serialized: string | null | undefined,
  now: number = Date.now()
): AppState {
  if (typeof serialized !== 'string' || serialized.trim() === '') return defaultAppState();
  try {
    return parseAppState(JSON.parse(serialized) as unknown, now);
  } catch {
    return defaultAppState();
  }
}

export interface ImportedProgramsContext {
  programs: CustomProgram[];
  selectedProgramId: string;
  selectedProgramSessionId: string | null;
}

/**
 * Fusionne un état importé avec les programmes personnalisés actuels quand
 * l'export n'en contient aucun : les programmes sont conservés et la sélection
 * est réconciliée avec le domaine (ou alignée sur la séance active importée).
 * Un export qui contient des programmes remplace l'état tel quel.
 */
export function mergeImportedPrograms(
  imported: AppState,
  current: ImportedProgramsContext
): AppState {
  if (imported.programs.length > 0) return imported;
  const programs = current.programs;
  let selection = reconcileProgramSelection(
    programs,
    current.selectedProgramId,
    current.selectedProgramSessionId
  );
  if (imported.active) {
    if (isPresetProgramId(imported.active.programId)) {
      selection = {
        selectedProgramId: imported.active.programId,
        selectedProgramSessionId: null,
      };
    } else {
      const activeProgram = programs.find((program) => program.id === imported.active?.programId);
      if (
        activeProgram &&
        activeProgram.sessions.some((session) => session.id === imported.active?.session)
      ) {
        selection = {
          selectedProgramId: activeProgram.id,
          selectedProgramSessionId: imported.active.session,
        };
      }
    }
  }
  const reconciled = reconcileReminderTarget(imported.reminders, programs);
  const candidate: AppState = { ...imported, programs, ...selection, reminders: reconciled };
  return appStateSchema.safeParse(candidate).success ? candidate : imported;
}
