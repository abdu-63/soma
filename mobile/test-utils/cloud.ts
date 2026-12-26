/* eslint-env jest */
import type { Session } from '@supabase/supabase-js';

import type {
  AccountCloudClient,
  CloudResult,
  ExistingProgramKey,
  ExistingProgramSession,
  ExistingUserSettings,
  ProgramExerciseRow,
  ProgramRow,
  ProgramSessionRow,
  UserSettingsRow,
  WorkoutLogRow,
} from '@/cloud';
import type { StorageAdapter } from '@/storage';

export interface FakeCloudState {
  settings: UserSettingsRow[];
  programs: (ProgramRow & { id: string })[];
  sessions: (ProgramSessionRow & { id: string })[];
  exercises: ProgramExerciseRow[];
  logs: WorkoutLogRow[];
}

export interface CreateFakeCloudOptions {
  userId?: string | null;
}

/** Client cloud en mémoire, sans réseau, avec espions Jest sur chaque opération. */
export function createFakeAccountCloud(options: CreateFakeCloudOptions = {}) {
  let userId: string | null = options.userId === undefined ? 'user-1' : options.userId;
  let sequence = 0;
  const nextId = (prefix: string): string => {
    sequence += 1;
    return `${prefix}-${sequence}`;
  };
  const state: FakeCloudState = {
    settings: [],
    programs: [],
    sessions: [],
    exercises: [],
    logs: [],
  };

  const getSession = jest.fn(async () => ({
    data: {
      session: (userId ? ({ user: { id: userId } } as unknown as Session) : null) as Session | null,
    },
    error: null,
  }));

  const getUserSettings = jest.fn(
    async (ownerId: string): Promise<CloudResult<ExistingUserSettings>> => {
      const existing = state.settings.find((item) => item.user_id === ownerId);
      return {
        data: existing ? { theme: existing.theme, sound: existing.sound } : null,
        error: null,
      };
    }
  );

  const upsertUserSettings = jest.fn(async (row: UserSettingsRow): Promise<CloudResult> => {
    const index = state.settings.findIndex((item) => item.user_id === row.user_id);
    if (index >= 0) state.settings[index] = row;
    else state.settings.push(row);
    return { data: null, error: null };
  });

  const listProgramsByClientKeys = jest.fn(
    async (
      ownerId: string,
      clientKeys: readonly string[]
    ): Promise<CloudResult<ExistingProgramKey[]>> => ({
      data: state.programs
        .filter((item) => item.user_id === ownerId && clientKeys.includes(item.client_key))
        .map((item) => ({ id: item.id, client_key: item.client_key })),
      error: null,
    })
  );

  const insertProgram = jest.fn(async (row: ProgramRow): Promise<CloudResult<{ id: string }>> => {
    const id = nextId('program');
    state.programs.push({ ...row, id });
    return { data: { id }, error: null };
  });

  const listProgramSessions = jest.fn(
    async (programId: string): Promise<CloudResult<ExistingProgramSession[]>> => ({
      data: state.sessions
        .filter((item) => item.program_id === programId)
        .map((item) => ({ id: item.id, name: item.name })),
      error: null,
    })
  );

  const insertProgramSession = jest.fn(
    async (row: ProgramSessionRow): Promise<CloudResult<{ id: string }>> => {
      const id = nextId('session');
      state.sessions.push({ ...row, id });
      return { data: { id }, error: null };
    }
  );

  const listProgramExerciseIds = jest.fn(
    async (sessionId: string): Promise<CloudResult<string[]>> => ({
      data: state.exercises
        .filter((item) => item.session_id === sessionId)
        .map((item) => item.exercise_id),
      error: null,
    })
  );

  const insertProgramExercises = jest.fn(
    async (rows: readonly ProgramExerciseRow[]): Promise<CloudResult> => {
      state.exercises.push(...rows.map((row) => ({ ...row })));
      return { data: null, error: null };
    }
  );

  const listWorkoutLogClientKeys = jest.fn(
    async (ownerId: string, clientKeys: readonly string[]): Promise<CloudResult<string[]>> => ({
      data: state.logs
        .filter((item) => item.user_id === ownerId && clientKeys.includes(item.client_key))
        .map((item) => item.client_key),
      error: null,
    })
  );

  const insertWorkoutLogs = jest.fn(
    async (rows: readonly WorkoutLogRow[]): Promise<CloudResult> => {
      state.logs.push(...rows.map((row) => ({ ...row })));
      return { data: null, error: null };
    }
  );

  const deleteOwnAccount = jest.fn(async (): Promise<CloudResult> => {
    return { data: null, error: null };
  });

  const client: AccountCloudClient = {
    auth: { getSession },
    getUserSettings,
    upsertUserSettings,
    listProgramsByClientKeys,
    insertProgram,
    listProgramSessions,
    insertProgramSession,
    listProgramExerciseIds,
    insertProgramExercises,
    listWorkoutLogClientKeys,
    insertWorkoutLogs,
    deleteOwnAccount,
  };

  return {
    client,
    state,
    mocks: {
      getSession,
      getUserSettings,
      upsertUserSettings,
      listProgramsByClientKeys,
      insertProgram,
      listProgramSessions,
      insertProgramSession,
      listProgramExerciseIds,
      insertProgramExercises,
      listWorkoutLogClientKeys,
      insertWorkoutLogs,
      deleteOwnAccount,
    },
    setUserId: (next: string | null) => {
      userId = next;
    },
  };
}

export function createMemoryStorage(
  initial: Record<string, string> = {}
): StorageAdapter & { values: Map<string, string> } {
  const values = new Map<string, string>(Object.entries(initial));
  return {
    values,
    async getItem(key: string) {
      return values.has(key) ? (values.get(key) ?? null) : null;
    },
    async setItem(key: string, value: string) {
      values.set(key, value);
    },
    async removeItem(key: string) {
      values.delete(key);
    },
  };
}
