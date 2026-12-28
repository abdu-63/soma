import {
  buildWorkoutLogRow,
  type CloudProgramAggregateRow,
  type CloudProgramExerciseRow,
  type CloudProgramSessionRow,
  type CloudWorkoutLogRow,
  type SyncExerciseInsert,
  type SyncProgramInsert,
  type SyncSessionInsert,
  type SyncUserSettingsRow,
  type SyncWorkoutLogInsert,
} from '@/cloud';
import {
  customProgramSchema,
  defaultReminderSettings,
  isValidReminderTime,
  isValidTimeZone,
  isPresetProgramId,
  isPresetSessionFor,
  normalizeReminderDays,
  workoutLogSchema,
  type AppState,
  type CustomProgram,
  type CustomProgramExercise,
  type CustomProgramSession,
  type ReminderSettings,
  type Settings,
  type ThemePreference,
  type WorkoutLog,
} from '@/domain';

import type { SyncProgramBase } from './syncTypes';

export const MAX_CLIENT_KEY_LENGTH = 64;

export interface LocalSyncModel {
  settingsFingerprint: string;
  programs: Record<string, string>;
  logs: Record<string, string>;
}

export interface ProgramSessionPayload {
  clientKey: string;
  name: string;
  position: number;
  exercises: {
    clientKey: string;
    exercise_id: string;
    sets: number;
    reps: string;
    rest: number;
    position: number;
  }[];
}

export interface ProgramPayload {
  program: SyncProgramInsert;
  sessions: ProgramSessionPayload[];
  fingerprint: string;
}

export type MappingResult<T> = { ok: true; value: T } | { ok: false };

function hashPair(value: string): string {
  let first = 0x811c9dc5;
  let second = 0x9e3779b9;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    first ^= code;
    first = Math.imul(first, 0x01000193);
    second ^= code;
    second = Math.imul(second, 0x85ebca6b);
  }
  return `${(first >>> 0).toString(16).padStart(8, '0')}${(second >>> 0)
    .toString(16)
    .padStart(8, '0')}`;
}

export function normalizeEntityKey(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed.length < 1 || trimmed.length > MAX_CLIENT_KEY_LENGTH) return null;
  return trimmed;
}

function normalizedName(value: string): string {
  return value.trim().toLowerCase();
}

export function fingerprintSettings(
  settings: Settings,
  reminders: ReminderSettings | null
): string {
  const payload: Record<string, unknown> = {
    theme: settings.theme,
    sound: settings.sound,
  };
  if (reminders !== null) {
    payload.reminders = {
      enabled: reminders.enabled,
      days: [...reminders.days],
      time: reminders.time,
      timezone: reminders.timezone,
      programId: reminders.programId,
      sessionId: reminders.sessionId,
    };
  }
  return hashPair(JSON.stringify(payload));
}

export function sameReminderSettings(a: ReminderSettings, b: ReminderSettings): boolean {
  return (
    a.enabled === b.enabled &&
    a.time === b.time &&
    a.timezone === b.timezone &&
    a.programId === b.programId &&
    a.sessionId === b.sessionId &&
    a.days.length === b.days.length &&
    a.days.every((day, index) => day === b.days[index])
  );
}

export function fingerprintProgram(program: CustomProgram): string {
  return hashPair(
    JSON.stringify({
      id: program.id,
      name: program.name,
      sessions: program.sessions.map((session) => ({
        id: session.id,
        name: session.name,
        exercises: session.exercises.map((exercise) => ({
          id: exercise.id,
          exerciseId: exercise.exerciseId,
          sets: exercise.sets,
          reps: exercise.reps,
          rest: exercise.rest,
        })),
      })),
    })
  );
}

export function fingerprintLog(log: WorkoutLog): string {
  return hashPair(
    JSON.stringify({
      id: log.id,
      programId: log.programId,
      programName: log.programName,
      session: log.session,
      sessionName: log.sessionName,
      startedAt: log.startedAt,
      finishedAt: log.finishedAt,
      durationSec: log.durationSec,
      setsDone: log.setsDone,
      setsTotal: log.setsTotal,
      exercisesDone: log.exercisesDone,
      exercisesTotal: log.exercisesTotal,
      skipped: log.skipped,
    })
  );
}

/** Modèle local synchronisable : la séance active et les sélections sont exclues. */
export function buildLocalSyncModel(
  state: AppState,
  options: { remindersSupported?: boolean } = {}
): LocalSyncModel {
  const remindersIncluded = options.remindersSupported !== false;
  const programs: Record<string, string> = {};
  for (const program of state.programs) {
    const key = normalizeEntityKey(program.id);
    if (!key || key in programs) continue;
    programs[key] = fingerprintProgram(program);
  }
  const logs: Record<string, string> = {};
  for (const log of state.history) {
    const key = normalizeEntityKey(log.id);
    if (!key || key in logs) continue;
    logs[key] = fingerprintLog(log);
  }
  return {
    settingsFingerprint: fingerprintSettings(
      state.settings,
      remindersIncluded ? state.reminders : null
    ),
    programs,
    logs,
  };
}

export function parseIsoDateMs(value: string | null | undefined): number | null {
  if (typeof value !== 'string' || value.trim() === '') return null;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) && ms >= 0 ? ms : null;
}

/** Empreinte des champs métier d'une ligne d'exercice (hors ids serveur). */
export function fingerprintExerciseFields(
  exerciseId: string,
  sets: number,
  reps: string,
  rest: number,
  position: number
): string {
  return hashPair(
    JSON.stringify({
      exercise_id: exerciseId.trim(),
      sets,
      reps: reps.trim(),
      rest,
      position,
    })
  );
}

/** Construit la base de versions d'un agrégat programme tel que vu au pull/push. */
export function buildProgramBaseFromRemote(row: CloudProgramAggregateRow): SyncProgramBase {
  const sessions: SyncProgramBase['sessions'] = {};
  const exercises: SyncProgramBase['exercises'] = {};
  for (const session of row.program_sessions) {
    if (session.deleted_at !== null) continue;
    sessions[session.id] = {
      revision: session.revision,
      updatedAt: session.updated_at,
      name: session.name.trim(),
      position: session.position,
    };
    for (const exercise of session.program_exercises) {
      if (exercise.deleted_at !== null) continue;
      exercises[exercise.id] = {
        revision: exercise.revision,
        updatedAt: exercise.updated_at,
        fingerprint: fingerprintExerciseFields(
          exercise.exercise_id,
          exercise.sets,
          exercise.reps,
          exercise.rest,
          exercise.position
        ),
      };
    }
  }
  return {
    revision: row.revision,
    updatedAt: row.updated_at,
    name: row.name.trim(),
    position: row.position,
    sessions,
    exercises,
  };
}

export interface ServerSettingsLike {
  theme: unknown;
  sound: unknown;
  deleted_at?: string | null;
  timezone?: unknown;
  reminders_enabled?: unknown;
  reminder_days?: unknown;
  reminder_time?: unknown;
  reminder_program_id?: unknown;
  reminder_session_id?: unknown;
}

export function convertServerSettings(row: ServerSettingsLike): Settings | null {
  if (row.deleted_at) return null;
  const theme: ThemePreference | null =
    row.theme === 'auto' || row.theme === 'light' || row.theme === 'dark' ? row.theme : null;
  if (!theme || typeof row.sound !== 'boolean') return null;
  return { theme, sound: row.sound };
}

function nullableId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length >= 1 && trimmed.length <= 64 ? trimmed : null;
}

/**
 * Convertit les colonnes rappels de `user_settings` (migration 0008) en modèle
 * local. Les champs absents (anciens clients / serveur avant 0008) prennent
 * les valeurs par défaut : rappels désactivés, aucun jour, 18:00.
 */
export function convertServerReminders(row: ServerSettingsLike): ReminderSettings {
  const fallback = defaultReminderSettings();
  const time =
    typeof row.reminder_time === 'string' && isValidReminderTime(row.reminder_time)
      ? row.reminder_time
      : fallback.time;
  const timezone = isValidTimeZone(row.timezone) ? row.timezone.trim() : null;
  const days = normalizeReminderDays(row.reminder_days);
  const programId = nullableId(row.reminder_program_id);
  let sessionId = nullableId(row.reminder_session_id);
  if (programId === null) sessionId = null;
  else if (isPresetProgramId(programId) && !isPresetSessionFor(programId, sessionId)) {
    sessionId = null;
  }
  return {
    enabled: row.reminders_enabled === true && days.length > 0,
    days,
    time,
    timezone,
    programId,
    sessionId,
  };
}

function pickChildId(
  remoteKey: string | null,
  remoteFallbackId: string,
  existingMatch: { id: string } | undefined
): string | null {
  const normalizedRemoteKey = normalizeEntityKey(remoteKey);
  const normalizedExisting = existingMatch ? normalizeEntityKey(existingMatch.id) : null;
  if (normalizedExisting) return normalizedExisting;
  if (normalizedRemoteKey) return normalizedRemoteKey;
  return normalizeEntityKey(remoteFallbackId);
}

function convertServerExercise(
  row: CloudProgramExerciseRow,
  existing: CustomProgramExercise | undefined
): CustomProgramExercise | null {
  const id = pickChildId(row.client_key, row.id, existing);
  if (!id) return null;
  const candidate: CustomProgramExercise = {
    id,
    exerciseId: row.exercise_id.trim(),
    sets: row.sets,
    reps: row.reps.trim(),
    rest: row.rest,
  };
  if (
    !candidate.exerciseId ||
    candidate.sets < 1 ||
    candidate.sets > 10 ||
    !candidate.reps ||
    candidate.rest < 0 ||
    candidate.rest > 300
  ) {
    return null;
  }
  return candidate;
}

function convertServerSession(
  row: CloudProgramSessionRow,
  existingSession: CustomProgramSession | undefined
): CustomProgramSession | null {
  const id = pickChildId(row.client_key, row.id, existingSession);
  if (!id) return null;
  const exercises = row.program_exercises
    .filter((exercise) => exercise.deleted_at === null)
    .slice()
    .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id))
    .map((exercise) => {
      const remoteKey = normalizeEntityKey(exercise.client_key);
      const existingExercise = existingSession?.exercises.find(
        (candidate) =>
          (remoteKey !== null && normalizeEntityKey(candidate.id) === remoteKey) ||
          candidate.exerciseId === exercise.exercise_id.trim()
      );
      return convertServerExercise(exercise, existingExercise);
    });
  if (exercises.some((exercise) => exercise === null)) return null;
  return {
    id,
    name: row.name.trim(),
    exercises: exercises.filter((exercise): exercise is CustomProgramExercise => exercise !== null),
  };
}

/** Convertit un agrégat serveur (programme + séances + exercices) en programme local. */
export function convertServerProgram(
  row: CloudProgramAggregateRow,
  existing?: CustomProgram
): CustomProgram | null {
  if (row.deleted_at !== null) return null;
  const id = normalizeEntityKey(row.client_key ?? row.id);
  if (!id) return null;
  const createdAt = parseIsoDateMs(row.created_at) ?? existing?.createdAt ?? 0;
  const updatedAt = parseIsoDateMs(row.updated_at) ?? existing?.updatedAt ?? createdAt;
  const sessions = row.program_sessions
    .filter((session) => session.deleted_at === null)
    .slice()
    .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id))
    .map((session) => {
      const existingSession = existing?.sessions.find(
        (candidate) => normalizedName(candidate.name) === normalizedName(session.name)
      );
      return convertServerSession(session, existingSession);
    });
  if (sessions.some((session) => session === null)) return null;
  const candidate: CustomProgram = {
    id,
    name: row.name.trim(),
    sessions: sessions.filter((session): session is CustomProgramSession => session !== null),
    createdAt,
    updatedAt: Math.max(0, updatedAt),
  };
  const parsed = customProgramSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

/** Convertit une ligne `workout_logs` en entrée d'historique locale validée. */
export function convertServerWorkoutLog(row: CloudWorkoutLogRow): WorkoutLog | null {
  if (row.deleted_at !== null) return null;
  const id = normalizeEntityKey(row.client_key ?? row.id);
  if (!id) return null;
  const startedAt = parseIsoDateMs(row.started_at);
  const finishedAt = parseIsoDateMs(row.finished_at);
  if (startedAt === null || finishedAt === null) return null;
  const duration = Number(row.duration_sec);
  if (!Number.isFinite(duration)) return null;
  const candidate: WorkoutLog = {
    id,
    programId: row.program_id,
    programName: row.program_name.trim(),
    session: row.session,
    sessionName: row.session_name.trim(),
    startedAt,
    finishedAt,
    durationSec: Math.max(0, Math.round(duration)),
    setsDone: row.sets_done,
    setsTotal: row.sets_total,
    exercisesDone: row.exercises_done,
    exercisesTotal: row.exercises_total,
    skipped: row.skipped,
  };
  const parsed = workoutLogSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

export function buildSettingsRow(
  userId: string,
  settings: Settings,
  reminders: ReminderSettings = defaultReminderSettings()
): SyncUserSettingsRow {
  return {
    user_id: userId,
    theme: settings.theme,
    sound: settings.sound,
    timezone: reminders.timezone,
    reminders_enabled: reminders.enabled,
    reminder_days: [...reminders.days],
    reminder_time: reminders.time,
    reminder_program_id: reminders.programId,
    reminder_session_id: reminders.sessionId,
    deleted_at: null,
  };
}

/** Prépare le payload d'un programme local (clés = ids locaux, ordre conservé). */
export function buildProgramPayload(
  userId: string,
  program: CustomProgram,
  position: number
): MappingResult<ProgramPayload> {
  const programKey = normalizeEntityKey(program.id);
  if (!programKey) return { ok: false };
  const sessionKeys = new Set<string>();
  const sessions: ProgramSessionPayload[] = [];
  for (let sessionIndex = 0; sessionIndex < program.sessions.length; sessionIndex += 1) {
    const session = program.sessions[sessionIndex];
    if (!session) continue;
    const sessionKey = normalizeEntityKey(session.id);
    if (!sessionKey || sessionKeys.has(sessionKey)) return { ok: false };
    sessionKeys.add(sessionKey);
    const exerciseKeys = new Set<string>();
    const exercises: ProgramSessionPayload['exercises'] = [];
    for (let exerciseIndex = 0; exerciseIndex < session.exercises.length; exerciseIndex += 1) {
      const exercise = session.exercises[exerciseIndex];
      if (!exercise) continue;
      const exerciseKey = normalizeEntityKey(exercise.id);
      if (!exerciseKey || exerciseKeys.has(exerciseKey)) return { ok: false };
      exerciseKeys.add(exerciseKey);
      exercises.push({
        clientKey: exerciseKey,
        exercise_id: exercise.exerciseId.trim(),
        sets: exercise.sets,
        reps: exercise.reps.trim(),
        rest: exercise.rest,
        position: exerciseIndex,
      });
    }
    sessions.push({
      clientKey: sessionKey,
      name: session.name.trim(),
      position: sessionIndex,
      exercises,
    });
  }
  const row: SyncProgramInsert = {
    user_id: userId,
    client_key: programKey,
    name: program.name.trim(),
    position,
  };
  if (!row.name) return { ok: false };
  return { ok: true, value: { program: row, sessions, fingerprint: fingerprintProgram(program) } };
}

export function buildWorkoutLogInsert(
  userId: string,
  log: WorkoutLog
): MappingResult<SyncWorkoutLogInsert> {
  try {
    const row = buildWorkoutLogRow(userId, log, log.id);
    return { ok: true, value: row };
  } catch {
    return { ok: false };
  }
}

export function toExerciseInsert(
  sessionId: string,
  exercise: ProgramSessionPayload['exercises'][number]
): SyncExerciseInsert {
  return {
    session_id: sessionId,
    client_key: exercise.clientKey,
    exercise_id: exercise.exercise_id,
    sets: exercise.sets,
    reps: exercise.reps,
    rest: exercise.rest,
    position: exercise.position,
  };
}

export function toSessionInsert(
  programId: string,
  session: ProgramSessionPayload
): SyncSessionInsert {
  return {
    program_id: programId,
    client_key: session.clientKey,
    name: session.name,
    position: session.position,
  };
}
