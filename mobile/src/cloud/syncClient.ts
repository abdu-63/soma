import type { Session, SupabaseClient } from '@supabase/supabase-js';

import { supabase } from '@/auth/supabase';
import type { ThemePreference } from '@/domain';

import { normalizeCloudError, type CloudErrorLike, type CloudResult } from './types';
import type {
  CloudEntityRef,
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
} from './syncTypes';

const PROGRAM_AGGREGATE_SELECT =
  'id, client_key, name, position, created_at, updated_at, deleted_at, ' +
  'program_sessions(id, client_key, name, position, updated_at, deleted_at, ' +
  'program_exercises(id, client_key, exercise_id, sets, reps, rest, position, deleted_at))';

const WORKOUT_LOG_SELECT =
  'id, client_key, program_id, program_name, session, session_name, started_at, finished_at, ' +
  'duration_sec, sets_done, sets_total, exercises_done, exercises_total, skipped, updated_at, deleted_at';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function asNullableString(value: unknown): string | null | undefined {
  if (value === null || value === undefined) return null;
  return typeof value === 'string' ? value : undefined;
}

function asInteger(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) ? value : null;
}

function parseTheme(value: unknown): ThemePreference | null {
  return value === 'auto' || value === 'light' || value === 'dark' ? value : null;
}

function parseUserSettings(row: unknown): CloudUserSettingsRow | null {
  if (!isRecord(row)) return null;
  const userId = asString(row.user_id);
  const theme = parseTheme(row.theme);
  const revision = asInteger(row.revision);
  const updatedAt = asString(row.updated_at);
  const deletedAt = asNullableString(row.deleted_at);
  if (!userId || !theme || typeof row.sound !== 'boolean' || revision === null || !updatedAt) {
    return null;
  }
  if (deletedAt === undefined) return null;
  return {
    user_id: userId,
    theme,
    sound: row.sound,
    revision,
    updated_at: updatedAt,
    deleted_at: deletedAt,
  };
}

function parseExercise(row: unknown): CloudProgramExerciseRow | null {
  if (!isRecord(row)) return null;
  const id = asString(row.id);
  const clientKey = asNullableString(row.client_key);
  const exerciseId = asString(row.exercise_id);
  const sets = asInteger(row.sets);
  const reps = asString(row.reps);
  const rest = asInteger(row.rest);
  const position = asInteger(row.position);
  const deletedAt = asNullableString(row.deleted_at);
  if (!id || clientKey === undefined || !exerciseId || sets === null || reps === null) return null;
  if (rest === null || position === null || deletedAt === undefined) return null;
  return {
    id,
    client_key: clientKey,
    exercise_id: exerciseId,
    sets,
    reps,
    rest,
    position,
    deleted_at: deletedAt,
  };
}

function parseSessionRecord(row: unknown): CloudProgramSessionRecord | null {
  if (!isRecord(row)) return null;
  const id = asString(row.id);
  const clientKey = asNullableString(row.client_key);
  const name = asString(row.name);
  const position = asInteger(row.position);
  const updatedAt = asString(row.updated_at);
  const deletedAt = asNullableString(row.deleted_at);
  if (!id || clientKey === undefined || !name || position === null || !updatedAt) return null;
  if (deletedAt === undefined) return null;
  return {
    id,
    client_key: clientKey,
    name,
    position,
    updated_at: updatedAt,
    deleted_at: deletedAt,
  };
}

function parseSession(row: unknown): CloudProgramSessionRow | null {
  const record = parseSessionRecord(row);
  if (!record || !isRecord(row)) return null;
  const rawExercises = row.program_exercises;
  if (!Array.isArray(rawExercises)) return { ...record, program_exercises: [] };
  const exercises = rawExercises.map(parseExercise).filter((item) => item !== null);
  return { ...record, program_exercises: exercises };
}

function parseProgramAggregate(row: unknown): CloudProgramAggregateRow | null {
  if (!isRecord(row)) return null;
  const id = asString(row.id);
  const clientKey = asNullableString(row.client_key);
  const name = asString(row.name);
  const position = asInteger(row.position);
  const createdAt = asString(row.created_at);
  const updatedAt = asString(row.updated_at);
  const deletedAt = asNullableString(row.deleted_at);
  if (!id || clientKey === undefined || !name || position === null) return null;
  if (!createdAt || !updatedAt || deletedAt === undefined) return null;
  const rawSessions = row.program_sessions;
  const sessions = Array.isArray(rawSessions)
    ? rawSessions.map(parseSession).filter((item) => item !== null)
    : [];
  return {
    id,
    client_key: clientKey,
    name,
    position,
    created_at: createdAt,
    updated_at: updatedAt,
    deleted_at: deletedAt,
    program_sessions: sessions,
  };
}

function parseWorkoutLog(row: unknown): CloudWorkoutLogRow | null {
  if (!isRecord(row)) return null;
  const id = asString(row.id);
  const clientKey = asNullableString(row.client_key);
  const programId = asString(row.program_id);
  const programName = asString(row.program_name);
  const session = asString(row.session);
  const sessionName = asString(row.session_name);
  const startedAt = asString(row.started_at);
  const finishedAt = asString(row.finished_at);
  const updatedAt = asString(row.updated_at);
  const deletedAt = asNullableString(row.deleted_at);
  const durationSec = asInteger(row.duration_sec);
  const setsDone = asInteger(row.sets_done);
  const setsTotal = asInteger(row.sets_total);
  const exercisesDone = asInteger(row.exercises_done);
  const exercisesTotal = asInteger(row.exercises_total);
  const skipped = asInteger(row.skipped);
  if (
    !id ||
    clientKey === undefined ||
    !programId ||
    !programName ||
    !session ||
    !sessionName ||
    !startedAt ||
    !finishedAt ||
    !updatedAt ||
    deletedAt === undefined ||
    durationSec === null ||
    setsDone === null ||
    setsTotal === null ||
    exercisesDone === null ||
    exercisesTotal === null ||
    skipped === null
  ) {
    return null;
  }
  return {
    id,
    client_key: clientKey,
    program_id: programId,
    program_name: programName,
    session,
    session_name: sessionName,
    started_at: startedAt,
    finished_at: finishedAt,
    duration_sec: durationSec,
    sets_done: setsDone,
    sets_total: setsTotal,
    exercises_done: exercisesDone,
    exercises_total: exercisesTotal,
    skipped,
    updated_at: updatedAt,
    deleted_at: deletedAt,
  };
}

/** Adapte le client Supabase authentifié au contrat de synchronisation P1.4a. */
export function createSupabaseSyncClient(supabaseClient: SupabaseClient): SyncCloudClient {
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

  const notConfigured = (): CloudErrorLike => ({ message: 'Client Supabase absent' });

  /**
   * Recherche une ligne par `client_key`. Les clés sont trimées (1–64) avant
   * écriture côté app ; ce filtre `.eq('client_key', ...)` n'exploite pas
   * l'index unique partiel sur `btrim(client_key)` (prédicat non inférable par
   * PostgREST). Les tables personnelles restent de petite taille ; à optimiser
   * via index dédié ou RPC si les volumes augmentent.
   */
  const findEntityByClientKey = (
    table: 'programs' | 'workout_logs',
    userId: string,
    clientKey: string
  ): Promise<CloudResult<CloudEntityRef | null>> => {
    if (!userId || !clientKey) return Promise.resolve({ data: null, error: notConfigured() });
    return run(
      () =>
        supabaseClient
          .from(table)
          .select('id, deleted_at')
          .eq('user_id', userId)
          .eq('client_key', clientKey)
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
      (data) => {
        if (!isRecord(data)) return null;
        const id = asString(data.id);
        const deletedAt = asNullableString(data.deleted_at);
        if (!id || deletedAt === undefined) return null;
        return { id, deleted_at: deletedAt };
      }
    );
  };

  return {
    auth: {
      async getSession() {
        try {
          const { data, error } = await supabaseClient.auth.getSession();
          return {
            data: { session: (data.session ?? null) as Session | null },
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

    getServerTime() {
      return run(
        () => supabaseClient.rpc('soma_sync_server_time'),
        (data) => {
          const raw = typeof data === 'string' ? data : null;
          if (!raw) return null;
          return Number.isNaN(new Date(raw).getTime()) ? null : raw;
        }
      );
    },

    pullUserSettings(userId, since) {
      return run(() => {
        let query = supabaseClient
          .from('user_settings')
          .select('user_id, theme, sound, revision, updated_at, deleted_at')
          .eq('user_id', userId);
        if (since) query = query.gt('updated_at', since);
        return query.maybeSingle();
      }, parseUserSettings);
    },

    pullPrograms(userId, since) {
      return run(
        () => {
          let query = supabaseClient
            .from('programs')
            .select(PROGRAM_AGGREGATE_SELECT)
            .eq('user_id', userId);
          if (since) query = query.gt('updated_at', since);
          return query.order('updated_at', { ascending: true });
        },
        (data) =>
          Array.isArray(data) ? data.map(parseProgramAggregate).filter((item) => item !== null) : []
      );
    },

    pullWorkoutLogs(userId, since) {
      return run(
        () => {
          let query = supabaseClient
            .from('workout_logs')
            .select(WORKOUT_LOG_SELECT)
            .eq('user_id', userId);
          if (since) query = query.gt('updated_at', since);
          return query.order('updated_at', { ascending: true });
        },
        (data) =>
          Array.isArray(data) ? data.map(parseWorkoutLog).filter((item) => item !== null) : []
      );
    },

    pushUserSettings(row: SyncUserSettingsRow) {
      return runVoid(() =>
        supabaseClient.from('user_settings').upsert(row, { onConflict: 'user_id' })
      );
    },

    findProgramByClientKey(userId, clientKey) {
      return findEntityByClientKey('programs', userId, clientKey);
    },

    insertProgram(row: SyncProgramInsert) {
      return run(
        () => supabaseClient.from('programs').insert(row).select('id').single(),
        (data) => {
          if (!isRecord(data)) return null;
          const id = asString(data.id);
          return id ? { id } : null;
        }
      );
    },

    updateProgram(id, patch: SyncProgramUpdate) {
      return runVoid(() => supabaseClient.from('programs').update(patch).eq('id', id));
    },

    listProgramSessions(programId) {
      return run(
        () =>
          supabaseClient
            .from('program_sessions')
            .select('id, client_key, name, position, updated_at, deleted_at')
            .eq('program_id', programId),
        (data) =>
          Array.isArray(data) ? data.map(parseSessionRecord).filter((item) => item !== null) : []
      );
    },

    insertProgramSession(row: SyncSessionInsert) {
      return run(
        () => supabaseClient.from('program_sessions').insert(row).select('id').single(),
        (data) => {
          if (!isRecord(data)) return null;
          const id = asString(data.id);
          return id ? { id } : null;
        }
      );
    },

    updateProgramSession(id, patch: SyncSessionUpdate) {
      return runVoid(() => supabaseClient.from('program_sessions').update(patch).eq('id', id));
    },

    listProgramExercises(sessionId) {
      return run(
        () =>
          supabaseClient
            .from('program_exercises')
            .select('id, client_key, exercise_id, sets, reps, rest, position, deleted_at')
            .eq('session_id', sessionId),
        (data) =>
          Array.isArray(data) ? data.map(parseExercise).filter((item) => item !== null) : []
      );
    },

    insertProgramExercise(row: SyncExerciseInsert) {
      return run(
        () => supabaseClient.from('program_exercises').insert(row).select('id').single(),
        (data) => {
          if (!isRecord(data)) return null;
          const id = asString(data.id);
          return id ? { id } : null;
        }
      );
    },

    updateProgramExercise(id, patch: SyncExerciseUpdate) {
      return runVoid(() => supabaseClient.from('program_exercises').update(patch).eq('id', id));
    },

    findWorkoutLogByClientKey(userId, clientKey) {
      return findEntityByClientKey('workout_logs', userId, clientKey);
    },

    insertWorkoutLog(row: SyncWorkoutLogInsert) {
      return run(
        () => supabaseClient.from('workout_logs').insert(row).select('id').single(),
        (data) => {
          if (!isRecord(data)) return null;
          const id = asString(data.id);
          return id ? { id } : null;
        }
      );
    },

    updateWorkoutLog(id, patch: SyncWorkoutLogUpdate) {
      return runVoid(() => supabaseClient.from('workout_logs').update(patch).eq('id', id));
    },
  };
}

/** Client de synchronisation par défaut, ou `null` si Supabase n'est pas configuré. */
export const defaultSyncCloudClient: SyncCloudClient | null = supabase
  ? createSupabaseSyncClient(supabase)
  : null;
