import type { Session, SupabaseClient } from '@supabase/supabase-js';

import type { ThemePreference } from '@/domain';

/** Erreur Supabase/PostgREST normalisée (sous-ensemble utilisé par P1.3). */
export interface CloudErrorLike {
  status?: number;
  code?: string;
  name?: string;
  message?: string;
  details?: string;
  hint?: string;
}

export interface CloudResult<T = null> {
  data: T | null;
  error: CloudErrorLike | null;
}

export interface CloudSessionResult {
  data: { session: Session | null };
  error: CloudErrorLike | null;
}

/** Ligne `user_settings` envoyée à l'upsert (onConflict user_id). */
export interface UserSettingsRow {
  user_id: string;
  theme: ThemePreference;
  sound: boolean;
}

/** Ligne `programs` envoyée à l'insertion. */
export interface ProgramRow {
  user_id: string;
  client_key: string;
  name: string;
  position: number;
}

/** Ligne `program_sessions` envoyée à l'insertion. */
export interface ProgramSessionRow {
  program_id: string;
  name: string;
  position: number;
}

/** Ligne `program_exercises` envoyée à l'insertion. */
export interface ProgramExerciseRow {
  session_id: string;
  exercise_id: string;
  sets: number;
  reps: string;
  rest: number;
  position: number;
}

/** Ligne `workout_logs` envoyée à l'insertion. */
export interface WorkoutLogRow {
  user_id: string;
  client_key: string;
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
  exercises: null;
}

export interface ExistingUserSettings {
  theme: ThemePreference;
  sound: boolean;
}

export interface ExistingProgramKey {
  id: string;
  client_key: string;
}

export interface ExistingProgramSession {
  id: string;
  name: string;
}

/**
 * Sous-ensemble typé du client Supabase utilisé par P1.3. Le client réel est
 * adapté par `createSupabaseAccountClient` ; les tests injectent un faux client
 * sans aucun accès réseau.
 */
export interface AccountCloudClient {
  auth: {
    getSession(): PromiseLike<CloudSessionResult>;
  };
  getUserSettings(userId: string): Promise<CloudResult<ExistingUserSettings>>;
  upsertUserSettings(row: UserSettingsRow): Promise<CloudResult>;
  listProgramsByClientKeys(
    userId: string,
    clientKeys: readonly string[]
  ): Promise<CloudResult<ExistingProgramKey[]>>;
  insertProgram(row: ProgramRow): Promise<CloudResult<{ id: string }>>;
  listProgramSessions(programId: string): Promise<CloudResult<ExistingProgramSession[]>>;
  insertProgramSession(row: ProgramSessionRow): Promise<CloudResult<{ id: string }>>;
  listProgramExerciseIds(sessionId: string): Promise<CloudResult<string[]>>;
  insertProgramExercises(rows: readonly ProgramExerciseRow[]): Promise<CloudResult>;
  listWorkoutLogClientKeys(
    userId: string,
    clientKeys: readonly string[]
  ): Promise<CloudResult<string[]>>;
  insertWorkoutLogs(rows: readonly WorkoutLogRow[]): Promise<CloudResult>;
  deleteOwnAccount(): Promise<CloudResult>;
}

export function normalizeCloudError(error: unknown): CloudErrorLike | null {
  if (!error) return null;
  if (typeof error === 'object') {
    const record = error as Record<string, unknown>;
    return {
      status: typeof record.status === 'number' ? record.status : undefined,
      code: typeof record.code === 'string' ? record.code : undefined,
      name: typeof record.name === 'string' ? record.name : undefined,
      message: typeof record.message === 'string' ? record.message : undefined,
      details: typeof record.details === 'string' ? record.details : undefined,
      hint: typeof record.hint === 'string' ? record.hint : undefined,
    };
  }
  return { message: typeof error === 'string' ? error : undefined };
}

/** Adapte le client Supabase authentifié au contrat `AccountCloudClient`. */
export function createSupabaseAccountClient(supabase: SupabaseClient): AccountCloudClient {
  const run = async <T>(
    operation: () => PromiseLike<{ data: unknown; error: unknown }>,
    pick: (data: unknown) => T | null
  ): Promise<CloudResult<T>> => {
    try {
      const { data, error } = await operation();
      const normalized = normalizeCloudError(error);
      if (normalized) return { data: null, error: normalized };
      return { data: pick(data), error: null };
    } catch (error) {
      return { data: null, error: normalizeCloudError(error) ?? { message: 'Erreur réseau' } };
    }
  };

  const runVoid = (operation: () => PromiseLike<{ error: unknown }>): Promise<CloudResult> =>
    run(
      async () => {
        const result = await operation();
        return { data: null, error: result.error };
      },
      () => null
    );

  return {
    auth: {
      async getSession() {
        try {
          const { data, error } = await supabase.auth.getSession();
          return {
            data: { session: data.session ?? null },
            error: normalizeCloudError(error),
          };
        } catch (error) {
          return {
            data: { session: null },
            error: normalizeCloudError(error) ?? { message: 'Erreur réseau' },
          };
        }
      },
    },

    getUserSettings(userId) {
      return run(
        () =>
          supabase.from('user_settings').select('theme, sound').eq('user_id', userId).maybeSingle(),
        (data) => {
          if (typeof data !== 'object' || data === null) return null;
          const record = data as Record<string, unknown>;
          if (record.theme !== 'auto' && record.theme !== 'light' && record.theme !== 'dark') {
            return null;
          }
          if (typeof record.sound !== 'boolean') return null;
          return { theme: record.theme, sound: record.sound };
        }
      );
    },

    upsertUserSettings(row) {
      return runVoid(() => supabase.from('user_settings').upsert(row, { onConflict: 'user_id' }));
    },

    listProgramsByClientKeys(userId, clientKeys) {
      if (clientKeys.length === 0) return Promise.resolve({ data: [], error: null });
      return run(
        () =>
          supabase
            .from('programs')
            .select('id, client_key')
            .eq('user_id', userId)
            .in('client_key', [...clientKeys])
            .is('deleted_at', null),
        (data) =>
          Array.isArray(data)
            ? data
                .filter(
                  (item): item is ExistingProgramKey =>
                    typeof item === 'object' &&
                    item !== null &&
                    typeof (item as Record<string, unknown>).id === 'string' &&
                    typeof (item as Record<string, unknown>).client_key === 'string'
                )
                .map((item) => ({ id: item.id, client_key: item.client_key }))
            : []
      );
    },

    insertProgram(row) {
      return run(
        () => supabase.from('programs').insert(row).select('id').single(),
        (data) => {
          if (typeof data !== 'object' || data === null) return null;
          const id = (data as Record<string, unknown>).id;
          return typeof id === 'string' ? { id } : null;
        }
      );
    },

    listProgramSessions(programId) {
      return run(
        () =>
          supabase
            .from('program_sessions')
            .select('id, name')
            .eq('program_id', programId)
            .is('deleted_at', null),
        (data) =>
          Array.isArray(data)
            ? data
                .filter(
                  (item): item is ExistingProgramSession =>
                    typeof item === 'object' &&
                    item !== null &&
                    typeof (item as Record<string, unknown>).id === 'string' &&
                    typeof (item as Record<string, unknown>).name === 'string'
                )
                .map((item) => ({ id: item.id, name: item.name }))
            : []
      );
    },

    insertProgramSession(row) {
      return run(
        () => supabase.from('program_sessions').insert(row).select('id').single(),
        (data) => {
          if (typeof data !== 'object' || data === null) return null;
          const id = (data as Record<string, unknown>).id;
          return typeof id === 'string' ? { id } : null;
        }
      );
    },

    listProgramExerciseIds(sessionId) {
      return run(
        () =>
          supabase
            .from('program_exercises')
            .select('exercise_id')
            .eq('session_id', sessionId)
            .is('deleted_at', null),
        (data) =>
          Array.isArray(data)
            ? data
                .map((item) =>
                  typeof item === 'object' &&
                  item !== null &&
                  typeof (item as Record<string, unknown>).exercise_id === 'string'
                    ? ((item as Record<string, unknown>).exercise_id as string)
                    : null
                )
                .filter((value): value is string => value !== null)
            : []
      );
    },

    insertProgramExercises(rows) {
      if (rows.length === 0) return Promise.resolve({ data: null, error: null });
      return runVoid(() => supabase.from('program_exercises').insert([...rows]));
    },

    listWorkoutLogClientKeys(userId, clientKeys) {
      if (clientKeys.length === 0) return Promise.resolve({ data: [], error: null });
      return run(
        () =>
          supabase
            .from('workout_logs')
            .select('client_key')
            .eq('user_id', userId)
            .in('client_key', [...clientKeys])
            .is('deleted_at', null),
        (data) =>
          Array.isArray(data)
            ? data
                .map((item) =>
                  typeof item === 'object' &&
                  item !== null &&
                  typeof (item as Record<string, unknown>).client_key === 'string'
                    ? ((item as Record<string, unknown>).client_key as string)
                    : null
                )
                .filter((value): value is string => value !== null)
            : []
      );
    },

    insertWorkoutLogs(rows) {
      if (rows.length === 0) return Promise.resolve({ data: null, error: null });
      return runVoid(() => supabase.from('workout_logs').insert([...rows]));
    },

    deleteOwnAccount() {
      return runVoid(() => supabase.rpc('delete_own_account'));
    },
  };
}
