/* eslint-env jest */
import type { Session } from '@supabase/supabase-js';

import type {
  CloudEntityRef,
  CloudErrorLike,
  CloudProgramAggregateRow,
  CloudProgramExerciseRow,
  CloudProgramSessionRecord,
  CloudProgramSessionRow,
  CloudUserSettingsRow,
  CloudWorkoutLogRow,
  ConsentRemoteStatus,
  ConsentRow,
  RevokeConsentResult,
  SyncCloudClient,
  SyncExerciseInsert,
  SyncExerciseUpdate,
  SyncMutationResult,
  SyncProgramInsert,
  SyncProgramUpdate,
  SyncSessionInsert,
  SyncSessionUpdate,
  SyncUserSettingsRow,
  SyncWorkoutLogInsert,
  SyncWorkoutLogUpdate,
} from '@/cloud';
import type { ThemePreference } from '@/domain';

export interface FakeSettingsRecord {
  user_id: string;
  theme: ThemePreference;
  sound: boolean;
  timezone: string | null;
  reminders_enabled: boolean;
  reminder_days: number[];
  reminder_time: string;
  reminder_program_id: string | null;
  reminder_session_id: string | null;
  updated_at: string;
  deleted_at: string | null;
  revision: number;
}

export interface FakeReminderSettingsInput {
  enabled?: boolean;
  days?: number[];
  time?: string;
  timezone?: string | null;
  programId?: string | null;
  sessionId?: string | null;
}

export interface FakeProgramRecord {
  id: string;
  user_id: string;
  client_key: string | null;
  name: string;
  position: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  revision: number;
}

export interface FakeSessionRecord {
  id: string;
  program_id: string;
  client_key: string | null;
  name: string;
  position: number;
  updated_at: string;
  deleted_at: string | null;
  revision: number;
}

export interface FakeExerciseRecord {
  id: string;
  session_id: string;
  client_key: string | null;
  exercise_id: string;
  sets: number;
  reps: string;
  rest: number;
  position: number;
  updated_at: string;
  deleted_at: string | null;
  revision: number;
}

export interface FakeLogRecord {
  id: string;
  user_id: string;
  client_key: string | null;
  program_id: string;
  program_name: string;
  session: string;
  session_name: string;
  started_at: string;
  finished_at: string;
  duration_sec: number;
  sets_done: number;
  sets_total: number;
  exercises_done: number;
  exercises_total: number;
  skipped: number;
  updated_at: string;
  deleted_at: string | null;
  revision: number;
}

export interface SeedSessionInput {
  client_key?: string | null;
  name: string;
  position?: number;
  exercises?: {
    client_key?: string | null;
    exercise_id: string;
    sets: number;
    reps: string;
    rest: number;
    position?: number;
  }[];
}

export interface SeedProgramInput {
  client_key?: string | null;
  name: string;
  position?: number;
  sessions: SeedSessionInput[];
}

export interface SeedLogInput {
  client_key?: string | null;
  program_id?: string;
  program_name?: string;
  session?: string;
  session_name?: string;
  started_at?: string;
  finished_at?: string;
  duration_sec?: number;
  sets_done?: number;
  sets_total?: number;
  exercises_done?: number;
  exercises_total?: number;
  skipped?: number;
}

export interface FakeSyncConsentRecord extends ConsentRow {
  id: string;
  revoked_at: string | null;
  created_at: string;
}

export interface FakeSyncServerState {
  settings: FakeSettingsRecord[];
  programs: FakeProgramRecord[];
  sessions: FakeSessionRecord[];
  exercises: FakeExerciseRecord[];
  logs: FakeLogRecord[];
  consents: FakeSyncConsentRecord[];
}

export interface CreateFakeSyncServerOptions {
  userId?: string | null;
  initialClockMs?: number;
  /** false = simule un serveur avant migration 0008 (pas de colonnes rappels). */
  remindersSupported?: boolean;
}

const NETWORK_ERROR: CloudErrorLike = { status: 0, message: 'Network request failed' };

function uniqueError(constraint: string): CloudErrorLike {
  return {
    code: '23505',
    message: `duplicate key value violates unique constraint "${constraint}"`,
  };
}

function normalizedName(value: string): string {
  return value.trim().toLowerCase();
}

function normalizeKey(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** Serveur Supabase factice en mémoire pour le moteur de synchronisation. */
export function createFakeSyncServer(options: CreateFakeSyncServerOptions = {}) {
  let userId: string | null = options.userId === undefined ? 'user-1' : options.userId;
  let offline = false;
  let clockMs = options.initialClockMs ?? 1_700_000_000_000;
  let sequence = 0;
  let remindersSupported = options.remindersSupported !== false;
  const state: FakeSyncServerState = {
    settings: [],
    programs: [],
    sessions: [],
    exercises: [],
    logs: [],
    consents: [],
  };

  const nextId = (prefix: string): string => {
    sequence += 1;
    return `${prefix}-${sequence}`;
  };
  const nextTimestamp = (): string => {
    clockMs += 1000;
    return new Date(clockMs).toISOString();
  };
  const currentTimestamp = (): string => new Date(clockMs).toISOString();

  const offlineResult = <T>(): { data: T; error: CloudErrorLike } => ({
    data: null as T,
    error: { ...NETWORK_ERROR },
  });

  const getSession = jest.fn(async () => ({
    data: {
      session: (userId ? ({ user: { id: userId } } as unknown as Session) : null) as Session | null,
    },
    error: null as CloudErrorLike | null,
  }));

  const getServerTime = jest.fn(
    async (): Promise<{ data: string | null; error: CloudErrorLike | null }> => {
      if (offline) return offlineResult<string>();
      return { data: currentTimestamp(), error: null };
    }
  );

  const pullUserSettings = jest.fn(
    async (
      ownerId: string,
      since: string | null
    ): Promise<{ data: CloudUserSettingsRow | null; error: CloudErrorLike | null }> => {
      if (offline) return offlineResult<CloudUserSettingsRow>();
      const row = state.settings.find(
        (item) => item.user_id === ownerId && (!since || item.updated_at > since)
      );
      if (!row) return { data: null, error: null };
      return {
        data: {
          user_id: row.user_id,
          theme: row.theme,
          sound: row.sound,
          timezone: row.timezone,
          reminders_enabled: row.reminders_enabled,
          reminder_days: row.reminder_days,
          reminder_time: row.reminder_time,
          reminder_program_id: row.reminder_program_id,
          reminder_session_id: row.reminder_session_id,
          revision: row.revision,
          updated_at: row.updated_at,
          deleted_at: row.deleted_at,
          remindersSupported,
        },
        error: null,
      };
    }
  );

  const aggregateFor = (program: FakeProgramRecord): CloudProgramAggregateRow => {
    const sessions: CloudProgramSessionRow[] = state.sessions
      .filter((session) => session.program_id === program.id)
      .map((session) => ({
        id: session.id,
        client_key: session.client_key,
        name: session.name,
        position: session.position,
        revision: session.revision,
        updated_at: session.updated_at,
        deleted_at: session.deleted_at,
        program_exercises: state.exercises
          .filter((exercise) => exercise.session_id === session.id)
          .map((exercise) => ({
            id: exercise.id,
            client_key: exercise.client_key,
            exercise_id: exercise.exercise_id,
            sets: exercise.sets,
            reps: exercise.reps,
            rest: exercise.rest,
            position: exercise.position,
            revision: exercise.revision,
            updated_at: exercise.updated_at,
            deleted_at: exercise.deleted_at,
          })),
      }));
    return {
      id: program.id,
      client_key: program.client_key,
      name: program.name,
      position: program.position,
      revision: program.revision,
      created_at: program.created_at,
      updated_at: program.updated_at,
      deleted_at: program.deleted_at,
      program_sessions: sessions,
    };
  };

  const pullPrograms = jest.fn(
    async (
      ownerId: string,
      since: string | null
    ): Promise<{ data: CloudProgramAggregateRow[]; error: CloudErrorLike | null }> => {
      if (offline) return offlineResult<CloudProgramAggregateRow[]>();
      const programs = state.programs
        .filter((program) => program.user_id === ownerId && (!since || program.updated_at > since))
        .slice()
        .sort((a, b) => a.updated_at.localeCompare(b.updated_at));
      return { data: programs.map(aggregateFor), error: null };
    }
  );

  const pullWorkoutLogs = jest.fn(
    async (
      ownerId: string,
      since: string | null
    ): Promise<{ data: CloudWorkoutLogRow[]; error: CloudErrorLike | null }> => {
      if (offline) return offlineResult<CloudWorkoutLogRow[]>();
      const data = state.logs
        .filter((log) => log.user_id === ownerId && (!since || log.updated_at > since))
        .slice()
        .sort((a, b) => a.updated_at.localeCompare(b.updated_at))
        .map((log) => ({
          id: log.id,
          client_key: log.client_key,
          program_id: log.program_id,
          program_name: log.program_name,
          session: log.session,
          session_name: log.session_name,
          started_at: log.started_at,
          finished_at: log.finished_at,
          duration_sec: log.duration_sec,
          sets_done: log.sets_done,
          sets_total: log.sets_total,
          exercises_done: log.exercises_done,
          exercises_total: log.exercises_total,
          skipped: log.skipped,
          revision: log.revision,
          updated_at: log.updated_at,
          deleted_at: log.deleted_at,
        }));
      return { data, error: null };
    }
  );

  const pushUserSettings = jest.fn(
    async (
      row: SyncUserSettingsRow,
      expectedRevision?: number | null
    ): Promise<{ data: SyncMutationResult | null; error: CloudErrorLike | null }> => {
      if (offline) return offlineResult<SyncMutationResult>();
      const existing = state.settings.find((item) => item.user_id === row.user_id);
      if (existing) {
        const unconditional = expectedRevision === undefined;
        if (!unconditional && expectedRevision !== existing.revision) {
          return {
            data: { updated: false, revision: null, updated_at: null, remindersSupported },
            error: null,
          };
        }
        const timestamp = nextTimestamp();
        existing.theme = row.theme;
        existing.sound = row.sound;
        existing.timezone = row.timezone;
        if (remindersSupported) {
          existing.reminders_enabled = row.reminders_enabled;
          existing.reminder_days = [...row.reminder_days];
          existing.reminder_time = row.reminder_time;
          existing.reminder_program_id = row.reminder_program_id;
          existing.reminder_session_id = row.reminder_session_id;
        }
        existing.deleted_at = null;
        existing.updated_at = timestamp;
        existing.revision += 1;
        return {
          data: {
            updated: true,
            revision: existing.revision,
            updated_at: existing.updated_at,
            remindersSupported,
          },
          error: null,
        };
      }
      if (expectedRevision !== undefined && expectedRevision !== null) {
        return {
          data: { updated: false, revision: null, updated_at: null, remindersSupported },
          error: null,
        };
      }
      const timestamp = nextTimestamp();
      state.settings.push({
        user_id: row.user_id,
        theme: row.theme,
        sound: row.sound,
        timezone: row.timezone,
        reminders_enabled: remindersSupported ? row.reminders_enabled : false,
        reminder_days: remindersSupported ? [...row.reminder_days] : [],
        reminder_time: remindersSupported ? row.reminder_time : '18:00',
        reminder_program_id: remindersSupported ? row.reminder_program_id : null,
        reminder_session_id: remindersSupported ? row.reminder_session_id : null,
        updated_at: timestamp,
        deleted_at: null,
        revision: 1,
      });
      return {
        data: { updated: true, revision: 1, updated_at: timestamp, remindersSupported },
        error: null,
      };
    }
  );

  const findProgramByClientKey = jest.fn(
    async (
      ownerId: string,
      clientKey: string
    ): Promise<{ data: CloudEntityRef | null; error: CloudErrorLike | null }> => {
      if (offline) return offlineResult<CloudEntityRef>();
      const rows = state.programs
        .filter((program) => program.user_id === ownerId && program.client_key === clientKey)
        .slice()
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
      const first = rows[0];
      return {
        data: first
          ? {
              id: first.id,
              deleted_at: first.deleted_at,
              revision: first.revision,
              updated_at: first.updated_at,
            }
          : null,
        error: null,
      };
    }
  );

  const getProgramAggregateByClientKey = jest.fn(
    async (
      ownerId: string,
      clientKey: string
    ): Promise<{ data: CloudProgramAggregateRow | null; error: CloudErrorLike | null }> => {
      if (offline) return offlineResult<CloudProgramAggregateRow>();
      const rows = state.programs
        .filter((program) => program.user_id === ownerId && program.client_key === clientKey)
        .slice()
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
      const first = rows[0];
      return { data: first ? aggregateFor(first) : null, error: null };
    }
  );

  const hasActiveProgramKey = (ownerId: string, clientKey: string, excludeId?: string): boolean =>
    state.programs.some(
      (program) =>
        program.user_id === ownerId &&
        program.id !== excludeId &&
        program.deleted_at === null &&
        normalizeKey(program.client_key) === normalizeKey(clientKey)
    );

  const insertProgram = jest.fn(
    async (
      row: SyncProgramInsert
    ): Promise<{ data: { id: string } | null; error: CloudErrorLike | null }> => {
      if (offline) return offlineResult<{ id: string }>();
      if (hasActiveProgramKey(row.user_id, row.client_key)) {
        return { data: null, error: uniqueError('programs_user_client_key_active_unique') };
      }
      const activePrograms = state.programs.filter(
        (program) => program.user_id === row.user_id && program.deleted_at === null
      );
      if (activePrograms.length >= 20) {
        return {
          data: null,
          error: { code: '23514', message: 'check constraint "max 20 programmes" violated' },
        };
      }
      const timestamp = nextTimestamp();
      const id = nextId('srv-program');
      state.programs.push({
        id,
        user_id: row.user_id,
        client_key: row.client_key,
        name: row.name,
        position: row.position,
        created_at: timestamp,
        updated_at: timestamp,
        deleted_at: null,
        revision: 1,
      });
      return { data: { id }, error: null };
    }
  );

  const touchProgram = (programId: string, timestamp: string): void => {
    const program = state.programs.find((item) => item.id === programId);
    if (!program) return;
    program.updated_at = timestamp;
    program.revision += 1;
  };

  const touchSessionAndProgram = (sessionId: string, timestamp: string): void => {
    const session = state.sessions.find((item) => item.id === sessionId);
    if (!session) return;
    session.updated_at = timestamp;
    session.revision += 1;
    touchProgram(session.program_id, timestamp);
  };

  const updateProgram = jest.fn(
    async (
      id: string,
      patch: SyncProgramUpdate,
      expectedRevision?: number
    ): Promise<{ data: SyncMutationResult | null; error: CloudErrorLike | null }> => {
      if (offline) return offlineResult<SyncMutationResult>();
      const program = state.programs.find((item) => item.id === id);
      if (!program) {
        return { data: { updated: false, revision: null, updated_at: null }, error: null };
      }
      if (expectedRevision !== undefined && program.revision !== expectedRevision) {
        return { data: { updated: false, revision: null, updated_at: null }, error: null };
      }
      if (patch.client_key !== undefined) program.client_key = patch.client_key;
      if (patch.name !== undefined) program.name = patch.name;
      if (patch.position !== undefined) program.position = patch.position;
      if (patch.deleted_at !== undefined) program.deleted_at = patch.deleted_at;
      program.updated_at = nextTimestamp();
      program.revision += 1;
      return {
        data: { updated: true, revision: program.revision, updated_at: program.updated_at },
        error: null,
      };
    }
  );

  const listProgramSessions = jest.fn(
    async (
      programId: string
    ): Promise<{ data: CloudProgramSessionRecord[]; error: CloudErrorLike | null }> => {
      if (offline) return offlineResult<CloudProgramSessionRecord[]>();
      return {
        data: state.sessions
          .filter((session) => session.program_id === programId)
          .map((session) => ({
            id: session.id,
            client_key: session.client_key,
            name: session.name,
            position: session.position,
            revision: session.revision,
            updated_at: session.updated_at,
            deleted_at: session.deleted_at,
          })),
        error: null,
      };
    }
  );

  const sessionConflict = (
    programId: string,
    name: string,
    clientKey: string | null,
    excludeId?: string
  ): CloudErrorLike | null => {
    const active = state.sessions.filter(
      (session) =>
        session.program_id === programId && session.deleted_at === null && session.id !== excludeId
    );
    if (
      clientKey !== null &&
      active.some((session) => normalizeKey(session.client_key) === normalizeKey(clientKey))
    ) {
      return uniqueError('program_sessions_program_client_key_active_unique');
    }
    if (active.some((session) => normalizedName(session.name) === normalizedName(name))) {
      return uniqueError('program_sessions_program_name_active_unique');
    }
    return null;
  };

  const insertProgramSession = jest.fn(
    async (
      row: SyncSessionInsert
    ): Promise<{ data: { id: string } | null; error: CloudErrorLike | null }> => {
      if (offline) return offlineResult<{ id: string }>();
      const conflict = sessionConflict(row.program_id, row.name, row.client_key);
      if (conflict) return { data: null, error: conflict };
      const activeSessions = state.sessions.filter(
        (session) => session.program_id === row.program_id && session.deleted_at === null
      );
      if (activeSessions.length >= 10) {
        return {
          data: null,
          error: { code: '23514', message: 'check constraint "max 10 séances" violated' },
        };
      }
      const timestamp = nextTimestamp();
      const id = nextId('srv-session');
      state.sessions.push({
        id,
        program_id: row.program_id,
        client_key: row.client_key,
        name: row.name,
        position: row.position,
        updated_at: timestamp,
        deleted_at: null,
        revision: 1,
      });
      touchProgram(row.program_id, timestamp);
      return { data: { id }, error: null };
    }
  );

  const updateProgramSession = jest.fn(
    async (
      id: string,
      patch: SyncSessionUpdate,
      expectedRevision?: number
    ): Promise<{ data: SyncMutationResult | null; error: CloudErrorLike | null }> => {
      if (offline) return offlineResult<SyncMutationResult>();
      const session = state.sessions.find((item) => item.id === id);
      if (!session) {
        return { data: { updated: false, revision: null, updated_at: null }, error: null };
      }
      if (expectedRevision !== undefined && session.revision !== expectedRevision) {
        return { data: { updated: false, revision: null, updated_at: null }, error: null };
      }
      const nextName = patch.name ?? session.name;
      const nextKey = patch.client_key !== undefined ? patch.client_key : session.client_key;
      const nextDeletedAt = patch.deleted_at !== undefined ? patch.deleted_at : session.deleted_at;
      if (nextDeletedAt === null) {
        const conflict = sessionConflict(session.program_id, nextName, nextKey, session.id);
        if (conflict) return { data: null, error: conflict };
      }
      if (patch.client_key !== undefined) session.client_key = patch.client_key;
      if (patch.name !== undefined) session.name = patch.name;
      if (patch.position !== undefined) session.position = patch.position;
      if (patch.deleted_at !== undefined) session.deleted_at = patch.deleted_at;
      const timestamp = nextTimestamp();
      session.updated_at = timestamp;
      session.revision += 1;
      touchProgram(session.program_id, timestamp);
      return {
        data: { updated: true, revision: session.revision, updated_at: session.updated_at },
        error: null,
      };
    }
  );

  const listProgramExercises = jest.fn(
    async (
      sessionId: string
    ): Promise<{ data: CloudProgramExerciseRow[]; error: CloudErrorLike | null }> => {
      if (offline) return offlineResult<CloudProgramExerciseRow[]>();
      return {
        data: state.exercises
          .filter((exercise) => exercise.session_id === sessionId)
          .map((exercise) => ({
            id: exercise.id,
            client_key: exercise.client_key,
            exercise_id: exercise.exercise_id,
            sets: exercise.sets,
            reps: exercise.reps,
            rest: exercise.rest,
            position: exercise.position,
            revision: exercise.revision,
            updated_at: exercise.updated_at,
            deleted_at: exercise.deleted_at,
          })),
        error: null,
      };
    }
  );

  const exerciseConflict = (
    sessionId: string,
    exerciseId: string,
    clientKey: string | null,
    excludeId?: string
  ): CloudErrorLike | null => {
    const active = state.exercises.filter(
      (exercise) =>
        exercise.session_id === sessionId &&
        exercise.deleted_at === null &&
        exercise.id !== excludeId
    );
    if (
      clientKey !== null &&
      active.some((exercise) => normalizeKey(exercise.client_key) === normalizeKey(clientKey))
    ) {
      return uniqueError('program_exercises_session_client_key_active_unique');
    }
    if (active.some((exercise) => exercise.exercise_id.trim() === exerciseId.trim())) {
      return uniqueError('program_exercises_session_exercise_active_unique');
    }
    return null;
  };

  const insertProgramExercise = jest.fn(
    async (
      row: SyncExerciseInsert
    ): Promise<{ data: { id: string } | null; error: CloudErrorLike | null }> => {
      if (offline) return offlineResult<{ id: string }>();
      const conflict = exerciseConflict(row.session_id, row.exercise_id, row.client_key);
      if (conflict) return { data: null, error: conflict };
      const activeExercises = state.exercises.filter(
        (exercise) => exercise.session_id === row.session_id && exercise.deleted_at === null
      );
      if (activeExercises.length >= 15) {
        return {
          data: null,
          error: { code: '23514', message: 'check constraint "max 15 exercices" violated' },
        };
      }
      const timestamp = nextTimestamp();
      const id = nextId('srv-exercise');
      state.exercises.push({
        id,
        session_id: row.session_id,
        client_key: row.client_key,
        exercise_id: row.exercise_id,
        sets: row.sets,
        reps: row.reps,
        rest: row.rest,
        position: row.position,
        updated_at: timestamp,
        deleted_at: null,
        revision: 1,
      });
      touchSessionAndProgram(row.session_id, timestamp);
      return { data: { id }, error: null };
    }
  );

  const updateProgramExercise = jest.fn(
    async (
      id: string,
      patch: SyncExerciseUpdate,
      expectedRevision?: number
    ): Promise<{ data: SyncMutationResult | null; error: CloudErrorLike | null }> => {
      if (offline) return offlineResult<SyncMutationResult>();
      const exercise = state.exercises.find((item) => item.id === id);
      if (!exercise) {
        return { data: { updated: false, revision: null, updated_at: null }, error: null };
      }
      if (expectedRevision !== undefined && exercise.revision !== expectedRevision) {
        return { data: { updated: false, revision: null, updated_at: null }, error: null };
      }
      const nextExerciseId = patch.exercise_id ?? exercise.exercise_id;
      const nextKey = patch.client_key !== undefined ? patch.client_key : exercise.client_key;
      const nextDeletedAt = patch.deleted_at !== undefined ? patch.deleted_at : exercise.deleted_at;
      if (nextDeletedAt === null) {
        const conflict = exerciseConflict(
          exercise.session_id,
          nextExerciseId,
          nextKey,
          exercise.id
        );
        if (conflict) return { data: null, error: conflict };
      }
      if (patch.client_key !== undefined) exercise.client_key = patch.client_key;
      if (patch.exercise_id !== undefined) exercise.exercise_id = patch.exercise_id;
      if (patch.sets !== undefined) exercise.sets = patch.sets;
      if (patch.reps !== undefined) exercise.reps = patch.reps;
      if (patch.rest !== undefined) exercise.rest = patch.rest;
      if (patch.position !== undefined) exercise.position = patch.position;
      if (patch.deleted_at !== undefined) exercise.deleted_at = patch.deleted_at;
      const timestamp = nextTimestamp();
      exercise.updated_at = timestamp;
      exercise.revision += 1;
      touchSessionAndProgram(exercise.session_id, timestamp);
      return {
        data: { updated: true, revision: exercise.revision, updated_at: exercise.updated_at },
        error: null,
      };
    }
  );

  const findWorkoutLogByClientKey = jest.fn(
    async (
      ownerId: string,
      clientKey: string
    ): Promise<{ data: CloudEntityRef | null; error: CloudErrorLike | null }> => {
      if (offline) return offlineResult<CloudEntityRef>();
      const rows = state.logs
        .filter((log) => log.user_id === ownerId && log.client_key === clientKey)
        .slice()
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
      const first = rows[0];
      return {
        data: first
          ? {
              id: first.id,
              deleted_at: first.deleted_at,
              revision: first.revision,
              updated_at: first.updated_at,
            }
          : null,
        error: null,
      };
    }
  );

  const logRowFor = (log: FakeLogRecord): CloudWorkoutLogRow => ({
    id: log.id,
    client_key: log.client_key,
    program_id: log.program_id,
    program_name: log.program_name,
    session: log.session,
    session_name: log.session_name,
    started_at: log.started_at,
    finished_at: log.finished_at,
    duration_sec: log.duration_sec,
    sets_done: log.sets_done,
    sets_total: log.sets_total,
    exercises_done: log.exercises_done,
    exercises_total: log.exercises_total,
    skipped: log.skipped,
    revision: log.revision,
    updated_at: log.updated_at,
    deleted_at: log.deleted_at,
  });

  const getWorkoutLogByClientKey = jest.fn(
    async (
      ownerId: string,
      clientKey: string
    ): Promise<{ data: CloudWorkoutLogRow | null; error: CloudErrorLike | null }> => {
      if (offline) return offlineResult<CloudWorkoutLogRow>();
      const rows = state.logs
        .filter((log) => log.user_id === ownerId && log.client_key === clientKey)
        .slice()
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
      const first = rows[0];
      return { data: first ? logRowFor(first) : null, error: null };
    }
  );

  const insertWorkoutLog = jest.fn(
    async (
      row: SyncWorkoutLogInsert
    ): Promise<{ data: { id: string } | null; error: CloudErrorLike | null }> => {
      if (offline) return offlineResult<{ id: string }>();
      const duplicate = state.logs.some(
        (log) =>
          log.user_id === row.user_id &&
          log.deleted_at === null &&
          normalizeKey(log.client_key) === normalizeKey(row.client_key)
      );
      if (duplicate) {
        return { data: null, error: uniqueError('workout_logs_user_client_key_active_unique') };
      }
      const timestamp = nextTimestamp();
      const id = nextId('srv-log');
      state.logs.push({
        id,
        user_id: row.user_id,
        client_key: row.client_key,
        program_id: row.program_id,
        program_name: row.program_name,
        session: row.session,
        session_name: row.session_name,
        started_at: row.started_at,
        finished_at: row.finished_at,
        duration_sec: row.duration_sec,
        sets_done: row.sets_done,
        sets_total: row.sets_total,
        exercises_done: row.exercises_done,
        exercises_total: row.exercises_total,
        skipped: row.skipped,
        updated_at: timestamp,
        deleted_at: null,
        revision: 1,
      });
      return { data: { id }, error: null };
    }
  );

  const updateWorkoutLog = jest.fn(
    async (
      id: string,
      patch: SyncWorkoutLogUpdate,
      expectedRevision?: number
    ): Promise<{ data: SyncMutationResult | null; error: CloudErrorLike | null }> => {
      if (offline) return offlineResult<SyncMutationResult>();
      const log = state.logs.find((item) => item.id === id);
      if (!log) return { data: { updated: false, revision: null, updated_at: null }, error: null };
      if (expectedRevision !== undefined && log.revision !== expectedRevision) {
        return { data: { updated: false, revision: null, updated_at: null }, error: null };
      }
      if (patch.client_key !== undefined) log.client_key = patch.client_key;
      if (patch.program_id !== undefined) log.program_id = patch.program_id;
      if (patch.program_name !== undefined) log.program_name = patch.program_name;
      if (patch.session !== undefined) log.session = patch.session;
      if (patch.session_name !== undefined) log.session_name = patch.session_name;
      if (patch.started_at !== undefined) log.started_at = patch.started_at;
      if (patch.finished_at !== undefined) log.finished_at = patch.finished_at;
      if (patch.duration_sec !== undefined) log.duration_sec = patch.duration_sec;
      if (patch.sets_done !== undefined) log.sets_done = patch.sets_done;
      if (patch.sets_total !== undefined) log.sets_total = patch.sets_total;
      if (patch.exercises_done !== undefined) log.exercises_done = patch.exercises_done;
      if (patch.exercises_total !== undefined) log.exercises_total = patch.exercises_total;
      if (patch.skipped !== undefined) log.skipped = patch.skipped;
      if (patch.deleted_at !== undefined) log.deleted_at = patch.deleted_at;
      log.updated_at = nextTimestamp();
      log.revision += 1;
      return {
        data: { updated: true, revision: log.revision, updated_at: log.updated_at },
        error: null,
      };
    }
  );

  const purgeTombstones = jest.fn(
    async (
      retentionDays: number
    ): Promise<{ data: { deleted: number } | null; error: CloudErrorLike | null }> => {
      if (offline) return offlineResult<{ deleted: number }>();
      const owner = userId;
      if (!owner) return { data: { deleted: 0 }, error: null };
      const cutoffMs = clockMs - Math.max(1, retentionDays) * 24 * 60 * 60 * 1000;
      const isOld = (deletedAt: string | null): boolean =>
        deletedAt !== null && Date.parse(deletedAt) < cutoffMs;
      const ownedProgramIds = new Set(
        state.programs.filter((program) => program.user_id === owner).map((program) => program.id)
      );
      let deleted = 0;
      const ownedSessionIds = new Set(
        state.sessions
          .filter((session) => ownedProgramIds.has(session.program_id))
          .map((session) => session.id)
      );
      const exercisesBefore = state.exercises.length;
      state.exercises = state.exercises.filter(
        (exercise) => !(ownedSessionIds.has(exercise.session_id) && isOld(exercise.deleted_at))
      );
      deleted += exercisesBefore - state.exercises.length;
      const sessionsBefore = state.sessions.length;
      state.sessions = state.sessions.filter(
        (session) => !(ownedProgramIds.has(session.program_id) && isOld(session.deleted_at))
      );
      deleted += sessionsBefore - state.sessions.length;
      const remainingSessionIds = new Set(state.sessions.map((session) => session.id));
      const exercisesOrphanBefore = state.exercises.length;
      state.exercises = state.exercises.filter((exercise) =>
        remainingSessionIds.has(exercise.session_id)
      );
      deleted += exercisesOrphanBefore - state.exercises.length;
      const programsBefore = state.programs.length;
      state.programs = state.programs.filter(
        (program) => !(program.user_id === owner && isOld(program.deleted_at))
      );
      deleted += programsBefore - state.programs.length;
      const remainingProgramIds = new Set(state.programs.map((program) => program.id));
      const orphanSessionsBefore = state.sessions.length;
      state.sessions = state.sessions.filter((session) =>
        remainingProgramIds.has(session.program_id)
      );
      deleted += orphanSessionsBefore - state.sessions.length;
      const logsBefore = state.logs.length;
      state.logs = state.logs.filter((log) => !(log.user_id === owner && isOld(log.deleted_at)));
      deleted += logsBefore - state.logs.length;
      return { data: { deleted }, error: null };
    }
  );

  const insertConsent = jest.fn(
    async (row: ConsentRow): Promise<{ data: null; error: CloudErrorLike | null }> => {
      if (offline) return offlineResult<null>();
      const nowTimestamp = nextTimestamp();
      for (const item of state.consents) {
        if (
          item.user_id === row.user_id &&
          item.type === row.type &&
          item.version !== row.version &&
          item.revoked_at === null
        ) {
          item.revoked_at = nowTimestamp;
        }
      }
      const existing = state.consents.find(
        (item) =>
          item.user_id === row.user_id && item.type === row.type && item.version === row.version
      );
      if (existing) {
        existing.granted_at = row.granted_at;
        existing.document_url = row.document_url;
        existing.revoked_at = null;
      } else {
        state.consents.push({
          ...row,
          id: nextId('srv-consent'),
          revoked_at: null,
          created_at: nowTimestamp,
        });
      }
      return { data: null, error: null };
    }
  );

  const revokeConsent = jest.fn(
    async (
      type: string,
      version: string | null
    ): Promise<{ data: RevokeConsentResult | null; error: CloudErrorLike | null }> => {
      if (offline) return offlineResult<RevokeConsentResult>();
      const nowTimestamp = nextTimestamp();
      let updated = 0;
      for (const item of state.consents) {
        if (
          item.user_id === userId &&
          item.type === type &&
          (version === null || item.version === version) &&
          item.revoked_at === null
        ) {
          item.revoked_at = nowTimestamp;
          updated += 1;
        }
      }
      return { data: { updated }, error: null };
    }
  );

  const getConsentStatus = jest.fn(
    async (
      ownerId: string,
      type: string,
      version: string
    ): Promise<{ data: ConsentRemoteStatus | null; error: CloudErrorLike | null }> => {
      if (offline) return offlineResult<ConsentRemoteStatus>();
      const existing = state.consents.find(
        (item) => item.user_id === ownerId && item.type === type && item.version === version
      );
      if (!existing) return { data: 'missing', error: null };
      return { data: existing.revoked_at === null ? 'granted' : 'revoked', error: null };
    }
  );

  const mocks = {
    getSession,
    getServerTime,
    pullUserSettings,
    pullPrograms,
    pullWorkoutLogs,
    pushUserSettings,
    findProgramByClientKey,
    getProgramAggregateByClientKey,
    insertProgram,
    updateProgram,
    listProgramSessions,
    insertProgramSession,
    updateProgramSession,
    listProgramExercises,
    insertProgramExercise,
    updateProgramExercise,
    findWorkoutLogByClientKey,
    getWorkoutLogByClientKey,
    insertWorkoutLog,
    updateWorkoutLog,
    purgeTombstones,
    insertConsent,
    revokeConsent,
    getConsentStatus,
  };

  const client: SyncCloudClient = {
    auth: { getSession },
    getServerTime,
    pullUserSettings,
    pullPrograms,
    pullWorkoutLogs,
    pushUserSettings,
    findProgramByClientKey,
    getProgramAggregateByClientKey,
    insertProgram,
    updateProgram,
    listProgramSessions,
    insertProgramSession,
    updateProgramSession,
    listProgramExercises,
    insertProgramExercise,
    updateProgramExercise,
    findWorkoutLogByClientKey,
    getWorkoutLogByClientKey,
    insertWorkoutLog,
    updateWorkoutLog,
    purgeTombstones,
    insertConsent,
    revokeConsent,
    getConsentStatus,
  };

  const seedSettings = (
    ownerId: string,
    settings: { theme: ThemePreference; sound: boolean } & FakeReminderSettingsInput
  ): void => {
    const timestamp = nextTimestamp();
    const reminderFields = remindersSupported
      ? {
          timezone: settings.timezone ?? null,
          reminders_enabled: settings.enabled ?? false,
          reminder_days: settings.days ? [...settings.days] : [],
          reminder_time: settings.time ?? '18:00',
          reminder_program_id: settings.programId ?? null,
          reminder_session_id: settings.sessionId ?? null,
        }
      : {
          timezone: settings.timezone ?? null,
          reminders_enabled: false,
          reminder_days: [],
          reminder_time: '18:00',
          reminder_program_id: null,
          reminder_session_id: null,
        };
    const existing = state.settings.find((item) => item.user_id === ownerId);
    if (existing) {
      existing.theme = settings.theme;
      existing.sound = settings.sound;
      Object.assign(existing, reminderFields);
      existing.deleted_at = null;
      existing.updated_at = timestamp;
      existing.revision += 1;
      return;
    }
    state.settings.push({
      user_id: ownerId,
      theme: settings.theme,
      sound: settings.sound,
      ...reminderFields,
      updated_at: timestamp,
      deleted_at: null,
      revision: 1,
    });
  };

  const seedProgram = (
    ownerId: string,
    input: SeedProgramInput
  ): { programId: string; sessionIds: string[]; exerciseIds: string[] } => {
    const timestamp = nextTimestamp();
    const programId = nextId('srv-program');
    state.programs.push({
      id: programId,
      user_id: ownerId,
      client_key: input.client_key ?? null,
      name: input.name,
      position: input.position ?? 0,
      created_at: timestamp,
      updated_at: timestamp,
      deleted_at: null,
      revision: 1,
    });
    const sessionIds: string[] = [];
    const exerciseIds: string[] = [];
    input.sessions.forEach((session, sessionIndex) => {
      const sessionId = nextId('srv-session');
      sessionIds.push(sessionId);
      state.sessions.push({
        id: sessionId,
        program_id: programId,
        client_key: session.client_key ?? null,
        name: session.name,
        position: session.position ?? sessionIndex,
        updated_at: timestamp,
        deleted_at: null,
        revision: 1,
      });
      (session.exercises ?? []).forEach((exercise, exerciseIndex) => {
        const exerciseId = nextId('srv-exercise');
        exerciseIds.push(exerciseId);
        state.exercises.push({
          id: exerciseId,
          session_id: sessionId,
          client_key: exercise.client_key ?? null,
          exercise_id: exercise.exercise_id,
          sets: exercise.sets,
          reps: exercise.reps,
          rest: exercise.rest,
          position: exercise.position ?? exerciseIndex,
          updated_at: timestamp,
          deleted_at: null,
          revision: 1,
        });
      });
    });
    return { programId, sessionIds, exerciseIds };
  };

  const seedLog = (ownerId: string, input: SeedLogInput = {}): string => {
    const timestamp = nextTimestamp();
    const id = nextId('srv-log');
    state.logs.push({
      id,
      user_id: ownerId,
      client_key: input.client_key ?? null,
      program_id: input.program_id ?? 'full-body-maison',
      program_name: input.program_name ?? 'Full body maison',
      session: input.session ?? 'A',
      session_name: input.session_name ?? 'Séance A',
      started_at: input.started_at ?? new Date(1_000_000).toISOString(),
      finished_at: input.finished_at ?? new Date(1_900_000).toISOString(),
      duration_sec: input.duration_sec ?? 900,
      sets_done: input.sets_done ?? 10,
      sets_total: input.sets_total ?? 12,
      exercises_done: input.exercises_done ?? 4,
      exercises_total: input.exercises_total ?? 5,
      skipped: input.skipped ?? 1,
      updated_at: timestamp,
      deleted_at: null,
      revision: 1,
    });
    return id;
  };

  const tombstoneProgram = (programId: string): void => {
    const program = state.programs.find((item) => item.id === programId);
    if (!program) return;
    program.deleted_at = nextTimestamp();
    program.updated_at = program.deleted_at;
    program.revision += 1;
  };

  const tombstoneLog = (logId: string): void => {
    const log = state.logs.find((item) => item.id === logId);
    if (!log) return;
    log.deleted_at = nextTimestamp();
    log.updated_at = log.deleted_at;
    log.revision += 1;
  };

  const touchProgramRemote = (programId: string): void => {
    const program = state.programs.find((item) => item.id === programId);
    if (!program) return;
    program.updated_at = nextTimestamp();
    program.revision += 1;
  };

  return {
    client,
    state,
    mocks,
    setUserId: (next: string | null) => {
      userId = next;
    },
    setOffline: (next: boolean) => {
      offline = next;
    },
    setRemindersSupported: (next: boolean) => {
      remindersSupported = next;
    },
    isOffline: () => offline,
    advanceClock: (ms: number) => {
      clockMs += ms;
    },
    getClockMs: () => clockMs,
    seedSettings,
    seedProgram,
    seedLog,
    tombstoneProgram,
    tombstoneLog,
    touchProgramRemote,
  };
}
