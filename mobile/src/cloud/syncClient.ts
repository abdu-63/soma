import type { Session, SupabaseClient } from '@supabase/supabase-js';

import { supabase } from '@/auth/supabase';
import {
  defaultReminderSettings,
  isValidReminderTime,
  normalizeReminderDays,
} from '@/domain/reminders';
import type { ThemePreference } from '@/domain';

import {
  normalizeCloudError,
  type CloudErrorLike,
  type CloudResult,
  type ConsentRemoteStatus,
} from './types';
import type {
  CloudEntityRef,
  CloudProgramAggregateRow,
  CloudProgramExerciseRow,
  CloudProgramSessionRecord,
  CloudProgramSessionRow,
  CloudUserSettingsRow,
  CloudWorkoutLogRow,
  SyncCloudClient,
  SyncMutationResult,
} from './syncTypes';

const PROGRAM_AGGREGATE_SELECT =
  'id, client_key, name, position, revision, created_at, updated_at, deleted_at, ' +
  'program_sessions(id, client_key, name, position, revision, updated_at, deleted_at, ' +
  'program_exercises(id, client_key, exercise_id, sets, reps, rest, position, revision, updated_at, deleted_at))';

const WORKOUT_LOG_SELECT =
  'id, client_key, program_id, program_name, session, session_name, started_at, finished_at, ' +
  'duration_sec, sets_done, sets_total, exercises_done, exercises_total, skipped, revision, updated_at, deleted_at';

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

function parseNullableId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length >= 1 && trimmed.length <= 64 ? trimmed : null;
}

function parseTimezone(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length >= 1 && trimmed.length <= 64 ? trimmed : null;
}

function parseUserSettings(row: unknown, remindersSupported = true): CloudUserSettingsRow | null {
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
  const fallback = defaultReminderSettings();
  return {
    user_id: userId,
    theme,
    sound: row.sound,
    timezone: parseTimezone(row.timezone),
    reminders_enabled: remindersSupported && row.reminders_enabled === true,
    reminder_days: remindersSupported ? normalizeReminderDays(row.reminder_days) : [],
    reminder_time:
      remindersSupported &&
      typeof row.reminder_time === 'string' &&
      isValidReminderTime(row.reminder_time)
        ? row.reminder_time
        : fallback.time,
    reminder_program_id: remindersSupported ? parseNullableId(row.reminder_program_id) : null,
    reminder_session_id: remindersSupported ? parseNullableId(row.reminder_session_id) : null,
    remindersSupported,
    revision,
    updated_at: updatedAt,
    deleted_at: deletedAt,
  };
}

function isMissingColumnError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const code = (error.code ?? '').toLowerCase();
  const message = (error.message ?? '').toLowerCase();
  return (
    code === '42703' ||
    code === 'pgrst204' ||
    /column .* does not exist/.test(message) ||
    /could not find the '.*' column/.test(message)
  );
}

const USER_SETTINGS_SELECT =
  'user_id, theme, sound, timezone, reminders_enabled, reminder_days, reminder_time, ' +
  'reminder_program_id, reminder_session_id, revision, updated_at, deleted_at';
const LEGACY_USER_SETTINGS_SELECT =
  'user_id, theme, sound, timezone, revision, updated_at, deleted_at';

function parseExercise(row: unknown): CloudProgramExerciseRow | null {
  if (!isRecord(row)) return null;
  const id = asString(row.id);
  const clientKey = asNullableString(row.client_key);
  const exerciseId = asString(row.exercise_id);
  const sets = asInteger(row.sets);
  const reps = asString(row.reps);
  const rest = asInteger(row.rest);
  const position = asInteger(row.position);
  const revision = asInteger(row.revision);
  const updatedAt = asString(row.updated_at);
  const deletedAt = asNullableString(row.deleted_at);
  if (!id || clientKey === undefined || !exerciseId || sets === null || reps === null) return null;
  if (rest === null || position === null || revision === null || !updatedAt) return null;
  if (deletedAt === undefined) return null;
  return {
    id,
    client_key: clientKey,
    exercise_id: exerciseId,
    sets,
    reps,
    rest,
    position,
    revision,
    updated_at: updatedAt,
    deleted_at: deletedAt,
  };
}

function parseSessionRecord(row: unknown): CloudProgramSessionRecord | null {
  if (!isRecord(row)) return null;
  const id = asString(row.id);
  const clientKey = asNullableString(row.client_key);
  const name = asString(row.name);
  const position = asInteger(row.position);
  const revision = asInteger(row.revision);
  const updatedAt = asString(row.updated_at);
  const deletedAt = asNullableString(row.deleted_at);
  if (!id || clientKey === undefined || !name || position === null || revision === null)
    return null;
  if (!updatedAt || deletedAt === undefined) return null;
  return {
    id,
    client_key: clientKey,
    name,
    position,
    revision,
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
  const revision = asInteger(row.revision);
  const createdAt = asString(row.created_at);
  const updatedAt = asString(row.updated_at);
  const deletedAt = asNullableString(row.deleted_at);
  if (!id || clientKey === undefined || !name || position === null || revision === null)
    return null;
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
    revision,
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
  const revision = asInteger(row.revision);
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
    revision === null ||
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
    revision,
    updated_at: updatedAt,
    deleted_at: deletedAt,
  };
}

function parseEntityRef(row: unknown): CloudEntityRef | null {
  if (!isRecord(row)) return null;
  const id = asString(row.id);
  const deletedAt = asNullableString(row.deleted_at);
  const revision = asInteger(row.revision);
  const updatedAt = asString(row.updated_at);
  if (!id || deletedAt === undefined || revision === null || !updatedAt) return null;
  return { id, deleted_at: deletedAt, revision, updated_at: updatedAt };
}

const NOT_UPDATED: SyncMutationResult = { updated: false, revision: null, updated_at: null };

function parseMutationResult(data: unknown, remindersSupported?: boolean): SyncMutationResult {
  if (!isRecord(data)) return NOT_UPDATED;
  const id = asString(data.id) ?? asString(data.user_id);
  if (!id) return NOT_UPDATED;
  const result: SyncMutationResult = {
    updated: true,
    revision: asInteger(data.revision),
    updated_at: asString(data.updated_at),
  };
  if (remindersSupported !== undefined) result.remindersSupported = remindersSupported;
  return result;
}

/** Adapte le client Supabase authentifié au contrat de synchronisation P1.4a/P1.4b. */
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

  /**
   * Écriture conditionnelle (CAS) : un conflit d'unicité (`23505`, ex. ligne
   * déjà existante pour `user_settings`) ou 0 ligne affectée se traduit par
   * `updated: false` (conflit de révision à arbitrer), pas par une erreur.
   */
  const runMutation = async (
    operation: () => PromiseLike<{ data: unknown; error: unknown }>,
    remindersSupported?: boolean
  ): Promise<CloudResult<SyncMutationResult>> => {
    try {
      const { data, error } = await operation();
      const normalized = normalizeCloudError(error);
      if (normalized) {
        if (normalized.code === '23505') return { data: NOT_UPDATED, error: null };
        return { data: null, error: normalized };
      }
      return { data: parseMutationResult(data, remindersSupported), error: null };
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
          .select('id, deleted_at, revision, updated_at')
          .eq('user_id', userId)
          .eq('client_key', clientKey)
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
      parseEntityRef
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
      const load = (columns: string, remindersSupported: boolean) =>
        run(
          () => {
            let query = supabaseClient.from('user_settings').select(columns).eq('user_id', userId);
            if (since) query = query.gt('updated_at', since);
            return query.maybeSingle();
          },
          (data) => parseUserSettings(data, remindersSupported)
        );
      return load(USER_SETTINGS_SELECT, true).then(async (result) => {
        if (result.error && isMissingColumnError(result.error)) {
          return load(LEGACY_USER_SETTINGS_SELECT, false);
        }
        return result;
      });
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

    pushUserSettings(row, expectedRevision) {
      const mutationSelect = 'user_id, revision, updated_at';
      if (expectedRevision === null) {
        const insertFull = () =>
          runMutation(
            () => supabaseClient.from('user_settings').insert(row).select(mutationSelect).single(),
            true
          );
        return insertFull().then(async (result) => {
          if (result.error && isMissingColumnError(result.error)) {
            // Serveur sans migration 0008 : conserve thème/son/fuseau seulement.
            return runMutation(
              () =>
                supabaseClient
                  .from('user_settings')
                  .insert({
                    user_id: row.user_id,
                    theme: row.theme,
                    sound: row.sound,
                    timezone: row.timezone,
                  })
                  .select(mutationSelect)
                  .single(),
              false
            );
          }
          return result;
        });
      }
      const updateFull = () =>
        runMutation(
          () =>
            supabaseClient
              .from('user_settings')
              .update({
                theme: row.theme,
                sound: row.sound,
                timezone: row.timezone,
                reminders_enabled: row.reminders_enabled,
                reminder_days: row.reminder_days,
                reminder_time: row.reminder_time,
                reminder_program_id: row.reminder_program_id,
                reminder_session_id: row.reminder_session_id,
                deleted_at: null,
              })
              .eq('user_id', row.user_id)
              .eq('revision', expectedRevision)
              .select(mutationSelect)
              .maybeSingle(),
          true
        );
      return updateFull().then(async (result) => {
        if (result.error && isMissingColumnError(result.error)) {
          return runMutation(
            () =>
              supabaseClient
                .from('user_settings')
                .update({
                  theme: row.theme,
                  sound: row.sound,
                  timezone: row.timezone,
                  deleted_at: null,
                })
                .eq('user_id', row.user_id)
                .eq('revision', expectedRevision)
                .select(mutationSelect)
                .maybeSingle(),
            false
          );
        }
        return result;
      });
    },

    findProgramByClientKey(userId, clientKey) {
      return findEntityByClientKey('programs', userId, clientKey);
    },

    getProgramAggregateByClientKey(userId, clientKey) {
      if (!userId || !clientKey) return Promise.resolve({ data: null, error: notConfigured() });
      return run(
        () =>
          supabaseClient
            .from('programs')
            .select(PROGRAM_AGGREGATE_SELECT)
            .eq('user_id', userId)
            .eq('client_key', clientKey)
            .order('updated_at', { ascending: false })
            .limit(1)
            .maybeSingle(),
        parseProgramAggregate
      );
    },

    insertProgram(row) {
      return run(
        () => supabaseClient.from('programs').insert(row).select('id').single(),
        (data) => {
          if (!isRecord(data)) return null;
          const id = asString(data.id);
          return id ? { id } : null;
        }
      );
    },

    updateProgram(id, patch, expectedRevision) {
      return runMutation(() =>
        supabaseClient
          .from('programs')
          .update(patch)
          .eq('id', id)
          .eq('revision', expectedRevision)
          .select('id, revision, updated_at')
          .maybeSingle()
      );
    },

    listProgramSessions(programId) {
      return run(
        () =>
          supabaseClient
            .from('program_sessions')
            .select('id, client_key, name, position, revision, updated_at, deleted_at')
            .eq('program_id', programId),
        (data) =>
          Array.isArray(data) ? data.map(parseSessionRecord).filter((item) => item !== null) : []
      );
    },

    insertProgramSession(row) {
      return run(
        () => supabaseClient.from('program_sessions').insert(row).select('id').single(),
        (data) => {
          if (!isRecord(data)) return null;
          const id = asString(data.id);
          return id ? { id } : null;
        }
      );
    },

    updateProgramSession(id, patch, expectedRevision) {
      return runMutation(() =>
        supabaseClient
          .from('program_sessions')
          .update(patch)
          .eq('id', id)
          .eq('revision', expectedRevision)
          .select('id, revision, updated_at')
          .maybeSingle()
      );
    },

    listProgramExercises(sessionId) {
      return run(
        () =>
          supabaseClient
            .from('program_exercises')
            .select(
              'id, client_key, exercise_id, sets, reps, rest, position, revision, updated_at, deleted_at'
            )
            .eq('session_id', sessionId),
        (data) =>
          Array.isArray(data) ? data.map(parseExercise).filter((item) => item !== null) : []
      );
    },

    insertProgramExercise(row) {
      return run(
        () => supabaseClient.from('program_exercises').insert(row).select('id').single(),
        (data) => {
          if (!isRecord(data)) return null;
          const id = asString(data.id);
          return id ? { id } : null;
        }
      );
    },

    updateProgramExercise(id, patch, expectedRevision) {
      return runMutation(() =>
        supabaseClient
          .from('program_exercises')
          .update(patch)
          .eq('id', id)
          .eq('revision', expectedRevision)
          .select('id, revision, updated_at')
          .maybeSingle()
      );
    },

    findWorkoutLogByClientKey(userId, clientKey) {
      return findEntityByClientKey('workout_logs', userId, clientKey);
    },

    getWorkoutLogByClientKey(userId, clientKey) {
      if (!userId || !clientKey) return Promise.resolve({ data: null, error: notConfigured() });
      return run(
        () =>
          supabaseClient
            .from('workout_logs')
            .select(WORKOUT_LOG_SELECT)
            .eq('user_id', userId)
            .eq('client_key', clientKey)
            .order('updated_at', { ascending: false })
            .limit(1)
            .maybeSingle(),
        parseWorkoutLog
      );
    },

    insertWorkoutLog(row) {
      return run(
        () => supabaseClient.from('workout_logs').insert(row).select('id').single(),
        (data) => {
          if (!isRecord(data)) return null;
          const id = asString(data.id);
          return id ? { id } : null;
        }
      );
    },

    updateWorkoutLog(id, patch, expectedRevision) {
      return runMutation(() =>
        supabaseClient
          .from('workout_logs')
          .update(patch)
          .eq('id', id)
          .eq('revision', expectedRevision)
          .select('id, revision, updated_at')
          .maybeSingle()
      );
    },

    purgeTombstones(retentionDays) {
      return run(
        () => supabaseClient.rpc('soma_purge_tombstones', { p_retention_days: retentionDays }),
        (data) => {
          const deleted = asInteger(data);
          return deleted === null ? null : { deleted };
        }
      );
    },

    async insertConsent(row) {
      const rpcResult = await runVoid(() =>
        supabaseClient.rpc('soma_accept_consent', {
          p_type: row.type,
          p_version: row.version,
          p_document_url: row.document_url,
        })
      );
      if (!rpcResult.error) return { data: null, error: null };
      const code = (rpcResult.error.code ?? '').toLowerCase();
      const message = (rpcResult.error.message ?? '').toLowerCase();
      const missingRpc =
        code === 'pgrst202' ||
        code === '42883' ||
        rpcResult.error.status === 404 ||
        /could not find the function|function .* does not exist/.test(message);
      if (!missingRpc) return rpcResult;
      const insertResult = await runVoid(() => supabaseClient.from('consents').insert(row));
      if (insertResult.error?.code === '23505') return { data: null, error: null };
      return insertResult;
    },

    revokeConsent(type, version) {
      return run(
        () =>
          supabaseClient.rpc('soma_revoke_consent', {
            p_type: type,
            p_version: version,
          }),
        (data) => {
          const updated = asInteger(data);
          return { updated: updated !== null && updated >= 0 ? updated : 0 };
        }
      );
    },

    getConsentStatus(userId, type, version) {
      return run(
        () =>
          supabaseClient
            .from('consents')
            .select('revoked_at')
            .eq('user_id', userId)
            .eq('type', type)
            .eq('version', version)
            .maybeSingle(),
        (data): ConsentRemoteStatus => {
          if (!isRecord(data)) return 'missing';
          if (data.revoked_at === null || data.revoked_at === undefined) return 'granted';
          return 'revoked';
        }
      );
    },
  };
}

/** Client de synchronisation par défaut, ou `null` si Supabase n'est pas configuré. */
export const defaultSyncCloudClient: SyncCloudClient | null = supabase
  ? createSupabaseSyncClient(supabase)
  : null;
