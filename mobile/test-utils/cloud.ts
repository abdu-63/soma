/* eslint-env jest */
import type { Session } from '@supabase/supabase-js';

import type {
  AccountCloudClient,
  CloudExportConsent,
  CloudExportData,
  CloudResult,
  ConsentRemoteStatus,
  ConsentRow,
  ExistingProgramKey,
  ExistingProgramSession,
  ExistingUserSettings,
  ProgramExerciseRow,
  ProgramRow,
  ProgramSessionRow,
  RevokeConsentResult,
  UserSettingsRow,
  WorkoutLogRow,
} from '@/cloud';
import type { StorageAdapter } from '@/storage';

export interface FakeConsentRecord extends ConsentRow {
  id: string;
  revoked_at: string | null;
  created_at: string;
}

export interface FakeCloudState {
  settings: UserSettingsRow[];
  programs: (ProgramRow & { id: string })[];
  sessions: (ProgramSessionRow & { id: string })[];
  exercises: ProgramExerciseRow[];
  logs: WorkoutLogRow[];
  consents: FakeConsentRecord[];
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
    consents: [],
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
    state.consents = state.consents.filter((item) => item.user_id !== userId);
    return { data: null, error: null };
  });

  const insertConsent = jest.fn(async (row: ConsentRow): Promise<CloudResult> => {
    const nowIso = new Date().toISOString();
    for (const item of state.consents) {
      if (
        item.user_id === row.user_id &&
        item.type === row.type &&
        item.version !== row.version &&
        item.revoked_at === null
      ) {
        item.revoked_at = nowIso;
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
        id: nextId('consent'),
        revoked_at: null,
        created_at: row.granted_at,
      });
    }
    return { data: null, error: null };
  });

  const revokeConsent = jest.fn(
    async (type: string, version: string | null): Promise<CloudResult<RevokeConsentResult>> => {
      let updated = 0;
      for (const item of state.consents) {
        if (
          item.user_id === userId &&
          item.type === type &&
          (version === null || item.version === version) &&
          item.revoked_at === null
        ) {
          item.revoked_at = new Date().toISOString();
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
    ): Promise<CloudResult<ConsentRemoteStatus>> => {
      const existing = state.consents.find(
        (item) => item.user_id === ownerId && item.type === type && item.version === version
      );
      if (!existing) return { data: 'missing', error: null };
      return { data: existing.revoked_at === null ? 'granted' : 'revoked', error: null };
    }
  );

  const fetchExportData = jest.fn(
    async (ownerId: string): Promise<CloudResult<CloudExportData>> => {
      const settingsRow = state.settings.find((item) => item.user_id === ownerId);
      const programs = state.programs
        .filter((program) => program.user_id === ownerId)
        .map((program) => ({
          id: program.id,
          client_key: program.client_key,
          name: program.name,
          position: program.position,
          created_at: new Date(0).toISOString(),
          updated_at: new Date(0).toISOString(),
          deleted_at: null,
          sessions: state.sessions
            .filter((session) => session.program_id === program.id)
            .map((session) => ({
              id: session.id,
              client_key: null,
              name: session.name,
              position: session.position,
              deleted_at: null,
              exercises: state.exercises
                .filter((exercise) => exercise.session_id === session.id)
                .map((exercise) => ({
                  id: `${exercise.session_id}-${exercise.exercise_id}`,
                  client_key: null,
                  exercise_id: exercise.exercise_id,
                  sets: exercise.sets,
                  reps: exercise.reps,
                  rest: exercise.rest,
                  position: exercise.position,
                  deleted_at: null,
                })),
            })),
        }));
      const workoutLogs = state.logs
        .filter((log) => log.user_id === ownerId)
        .map((log) => ({
          id: `${log.user_id}-${log.client_key}`,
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
          updated_at: log.finished_at,
          deleted_at: null,
        }));
      const consents: CloudExportConsent[] = state.consents
        .filter((item) => item.user_id === ownerId)
        .map((item) => ({
          id: item.id,
          type: item.type,
          version: item.version,
          granted_at: item.granted_at,
          revoked_at: item.revoked_at,
          document_url: item.document_url,
          created_at: item.created_at,
        }));
      return {
        data: {
          settings: settingsRow
            ? {
                theme: settingsRow.theme,
                sound: settingsRow.sound,
                updated_at: null,
                deleted_at: null,
              }
            : null,
          programs,
          workoutLogs,
          consents,
          aiConversations: [],
          aiMessages: [],
        },
        error: null,
      };
    }
  );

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
    insertConsent,
    revokeConsent,
    getConsentStatus,
    fetchExportData,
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
      insertConsent,
      revokeConsent,
      getConsentStatus,
      fetchExportData,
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
