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
  SyncCloudClient,
  SyncExerciseInsert,
  SyncExerciseUpdate,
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
  updated_at: string;
  deleted_at: string | null;
  revision: number;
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

export interface FakeSyncServerState {
  settings: FakeSettingsRecord[];
  programs: FakeProgramRecord[];
  sessions: FakeSessionRecord[];
  exercises: FakeExerciseRecord[];
  logs: FakeLogRecord[];
}

export interface CreateFakeSyncServerOptions {
  userId?: string | null;
  initialClockMs?: number;
}

const NETWORK_ERROR: CloudErrorLike = { status: 0, message: 'Network request failed' };

/** Serveur Supabase factice en mémoire pour le moteur de synchronisation. */
export function createFakeSyncServer(options: CreateFakeSyncServerOptions = {}) {
  let userId: string | null = options.userId === undefined ? 'user-1' : options.userId;
  let offline = false;
  let clockMs = options.initialClockMs ?? 1_700_000_000_000;
  let sequence = 0;
  const state: FakeSyncServerState = {
    settings: [],
    programs: [],
    sessions: [],
    exercises: [],
    logs: [],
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
          revision: row.revision,
          updated_at: row.updated_at,
          deleted_at: row.deleted_at,
        },
        error: null,
      };
    }
  );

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
      const data: CloudProgramAggregateRow[] = programs.map((program) => {
        const sessions: CloudProgramSessionRow[] = state.sessions
          .filter((session) => session.program_id === program.id)
          .map((session) => ({
            ...session,
            program_exercises: state.exercises
              .filter((exercise) => exercise.session_id === session.id)
              .map((exercise) => ({ ...exercise })),
          }));
        return {
          id: program.id,
          client_key: program.client_key,
          name: program.name,
          position: program.position,
          created_at: program.created_at,
          updated_at: program.updated_at,
          deleted_at: program.deleted_at,
          program_sessions: sessions,
        };
      });
      return { data, error: null };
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
          updated_at: log.updated_at,
          deleted_at: log.deleted_at,
        }));
      return { data, error: null };
    }
  );

  const pushUserSettings = jest.fn(
    async (row: SyncUserSettingsRow): Promise<{ data: null; error: CloudErrorLike | null }> => {
      if (offline) return offlineResult<null>();
      const timestamp = nextTimestamp();
      const existing = state.settings.find((item) => item.user_id === row.user_id);
      if (existing) {
        existing.theme = row.theme;
        existing.sound = row.sound;
        existing.deleted_at = null;
        existing.updated_at = timestamp;
        existing.revision += 1;
      } else {
        state.settings.push({
          user_id: row.user_id,
          theme: row.theme,
          sound: row.sound,
          updated_at: timestamp,
          deleted_at: null,
          revision: 1,
        });
      }
      return { data: null, error: null };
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
        data: first ? { id: first.id, deleted_at: first.deleted_at } : null,
        error: null,
      };
    }
  );

  const insertProgram = jest.fn(
    async (
      row: SyncProgramInsert
    ): Promise<{ data: { id: string } | null; error: CloudErrorLike | null }> => {
      if (offline) return offlineResult<{ id: string }>();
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
      patch: SyncProgramUpdate
    ): Promise<{ data: null; error: CloudErrorLike | null }> => {
      if (offline) return offlineResult<null>();
      const program = state.programs.find((item) => item.id === id);
      if (!program) return { data: null, error: { code: 'PGRST116', message: 'not found' } };
      if (patch.client_key !== undefined) program.client_key = patch.client_key;
      if (patch.name !== undefined) program.name = patch.name;
      if (patch.position !== undefined) program.position = patch.position;
      if (patch.deleted_at !== undefined) program.deleted_at = patch.deleted_at;
      program.updated_at = nextTimestamp();
      program.revision += 1;
      return { data: null, error: null };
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
            updated_at: session.updated_at,
            deleted_at: session.deleted_at,
          })),
        error: null,
      };
    }
  );

  const insertProgramSession = jest.fn(
    async (
      row: SyncSessionInsert
    ): Promise<{ data: { id: string } | null; error: CloudErrorLike | null }> => {
      if (offline) return offlineResult<{ id: string }>();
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
      patch: SyncSessionUpdate
    ): Promise<{ data: null; error: CloudErrorLike | null }> => {
      if (offline) return offlineResult<null>();
      const session = state.sessions.find((item) => item.id === id);
      if (!session) return { data: null, error: { code: 'PGRST116', message: 'not found' } };
      if (patch.client_key !== undefined) session.client_key = patch.client_key;
      if (patch.name !== undefined) session.name = patch.name;
      if (patch.position !== undefined) session.position = patch.position;
      if (patch.deleted_at !== undefined) session.deleted_at = patch.deleted_at;
      const timestamp = nextTimestamp();
      session.updated_at = timestamp;
      session.revision += 1;
      touchProgram(session.program_id, timestamp);
      return { data: null, error: null };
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
            deleted_at: exercise.deleted_at,
          })),
        error: null,
      };
    }
  );

  const insertProgramExercise = jest.fn(
    async (
      row: SyncExerciseInsert
    ): Promise<{ data: { id: string } | null; error: CloudErrorLike | null }> => {
      if (offline) return offlineResult<{ id: string }>();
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
      patch: SyncExerciseUpdate
    ): Promise<{ data: null; error: CloudErrorLike | null }> => {
      if (offline) return offlineResult<null>();
      const exercise = state.exercises.find((item) => item.id === id);
      if (!exercise) return { data: null, error: { code: 'PGRST116', message: 'not found' } };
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
      return { data: null, error: null };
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
        data: first ? { id: first.id, deleted_at: first.deleted_at } : null,
        error: null,
      };
    }
  );

  const insertWorkoutLog = jest.fn(
    async (
      row: SyncWorkoutLogInsert
    ): Promise<{ data: { id: string } | null; error: CloudErrorLike | null }> => {
      if (offline) return offlineResult<{ id: string }>();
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
      patch: SyncWorkoutLogUpdate
    ): Promise<{ data: null; error: CloudErrorLike | null }> => {
      if (offline) return offlineResult<null>();
      const log = state.logs.find((item) => item.id === id);
      if (!log) return { data: null, error: { code: 'PGRST116', message: 'not found' } };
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
      return { data: null, error: null };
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
    insertProgram,
    updateProgram,
    listProgramSessions,
    insertProgramSession,
    updateProgramSession,
    listProgramExercises,
    insertProgramExercise,
    updateProgramExercise,
    findWorkoutLogByClientKey,
    insertWorkoutLog,
    updateWorkoutLog,
  };

  const client: SyncCloudClient = {
    auth: { getSession },
    getServerTime,
    pullUserSettings,
    pullPrograms,
    pullWorkoutLogs,
    pushUserSettings,
    findProgramByClientKey,
    insertProgram,
    updateProgram,
    listProgramSessions,
    insertProgramSession,
    updateProgramSession,
    listProgramExercises,
    insertProgramExercise,
    updateProgramExercise,
    findWorkoutLogByClientKey,
    insertWorkoutLog,
    updateWorkoutLog,
  };

  const seedSettings = (
    ownerId: string,
    settings: { theme: ThemePreference; sound: boolean }
  ): void => {
    const timestamp = nextTimestamp();
    const existing = state.settings.find((item) => item.user_id === ownerId);
    if (existing) {
      existing.theme = settings.theme;
      existing.sound = settings.sound;
      existing.deleted_at = null;
      existing.updated_at = timestamp;
      existing.revision += 1;
      return;
    }
    state.settings.push({
      user_id: ownerId,
      theme: settings.theme,
      sound: settings.sound,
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
    isOffline: () => offline,
    advanceClock: (ms: number) => {
      clockMs += ms;
    },
    seedSettings,
    seedProgram,
    seedLog,
    tombstoneProgram,
    tombstoneLog,
    touchProgramRemote,
  };
}
