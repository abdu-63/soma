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
  /** Corps supplémentaire éventuel (ex. quota renvoyé par l'Edge Function ai-coach). */
  quota?: unknown;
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

/** Ligne `consents` envoyée au serveur (P1.5). */
export interface ConsentRow {
  user_id: string;
  type: string;
  version: string;
  granted_at: string;
  document_url: string | null;
}

export interface RevokeConsentResult {
  updated: number;
}

export type ConsentRemoteStatus = 'granted' | 'revoked' | 'missing';

export interface CloudExportSettings {
  theme: ThemePreference;
  sound: boolean;
  updated_at: string | null;
  deleted_at: string | null;
}

export interface CloudExportExercise {
  id: string;
  client_key: string | null;
  exercise_id: string;
  sets: number;
  reps: string;
  rest: number;
  position: number;
  deleted_at: string | null;
}

export interface CloudExportSession {
  id: string;
  client_key: string | null;
  name: string;
  position: number;
  deleted_at: string | null;
  exercises: CloudExportExercise[];
}

export interface CloudExportProgram {
  id: string;
  client_key: string | null;
  name: string;
  position: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  sessions: CloudExportSession[];
}

export interface CloudExportWorkoutLog {
  id: string;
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
}

export interface CloudExportConsent {
  id: string;
  type: string;
  version: string;
  granted_at: string;
  revoked_at: string | null;
  document_url: string | null;
  created_at: string;
}

export interface CloudExportAiConversation {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface CloudExportAiMessage {
  id: string;
  conversation_id: string;
  role: string;
  content: string;
  metadata: unknown;
  created_at: string;
}

/** Instantané complet des données du compte pour l'export RGPD (P1.5 + P5). */
export interface CloudExportData {
  settings: CloudExportSettings | null;
  programs: CloudExportProgram[];
  workoutLogs: CloudExportWorkoutLog[];
  consents: CloudExportConsent[];
  aiConversations: CloudExportAiConversation[];
  aiMessages: CloudExportAiMessage[];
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
  /** Enregistre (ou réactive) le consentement de l'utilisateur courant. */
  insertConsent(row: ConsentRow): Promise<CloudResult>;
  /**
   * Retire le consentement (RPC `soma_revoke_consent`). `version = null` révoque
   * toutes les versions actives du type (plusieurs versions acceptées).
   */
  revokeConsent(type: string, version: string | null): Promise<CloudResult<RevokeConsentResult>>;
  /** État serveur du consentement pour un type et une version donnés. */
  getConsentStatus(
    userId: string,
    type: string,
    version: string
  ): Promise<CloudResult<ConsentRemoteStatus>>;
  /** Récupère toutes les données du compte pour l'export RGPD. */
  fetchExportData(userId: string): Promise<CloudResult<CloudExportData>>;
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function asNullableString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function asInteger(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) ? value : null;
}

function parseExportSettings(data: unknown): CloudExportSettings | null {
  if (!isRecord(data)) return null;
  const theme = data.theme;
  if (theme !== 'auto' && theme !== 'light' && theme !== 'dark') return null;
  if (typeof data.sound !== 'boolean') return null;
  return {
    theme,
    sound: data.sound,
    updated_at: asNullableString(data.updated_at),
    deleted_at: asNullableString(data.deleted_at),
  };
}

function parseExportExercise(data: unknown): CloudExportExercise | null {
  if (!isRecord(data)) return null;
  const id = asString(data.id);
  const exerciseId = asString(data.exercise_id);
  const reps = asString(data.reps);
  const sets = asInteger(data.sets);
  const rest = asInteger(data.rest);
  const position = asInteger(data.position);
  if (!id || !exerciseId || !reps || sets === null || rest === null || position === null)
    return null;
  return {
    id,
    client_key: asNullableString(data.client_key),
    exercise_id: exerciseId,
    sets,
    reps,
    rest,
    position,
    deleted_at: asNullableString(data.deleted_at),
  };
}

function parseExportSession(data: unknown): CloudExportSession | null {
  if (!isRecord(data)) return null;
  const id = asString(data.id);
  const name = asString(data.name);
  const position = asInteger(data.position);
  if (!id || !name || position === null) return null;
  const rawExercises = data.program_exercises;
  const exercises = Array.isArray(rawExercises)
    ? rawExercises
        .map(parseExportExercise)
        .filter((item): item is CloudExportExercise => item !== null)
    : [];
  return {
    id,
    client_key: asNullableString(data.client_key),
    name,
    position,
    deleted_at: asNullableString(data.deleted_at),
    exercises,
  };
}

function parseExportProgram(data: unknown): CloudExportProgram | null {
  if (!isRecord(data)) return null;
  const id = asString(data.id);
  const name = asString(data.name);
  const position = asInteger(data.position);
  const createdAt = asString(data.created_at);
  const updatedAt = asString(data.updated_at);
  if (!id || !name || position === null || !createdAt || !updatedAt) return null;
  const rawSessions = data.program_sessions;
  const sessions = Array.isArray(rawSessions)
    ? rawSessions
        .map(parseExportSession)
        .filter((item): item is CloudExportSession => item !== null)
    : [];
  return {
    id,
    client_key: asNullableString(data.client_key),
    name,
    position,
    created_at: createdAt,
    updated_at: updatedAt,
    deleted_at: asNullableString(data.deleted_at),
    sessions,
  };
}

function parseExportWorkoutLog(data: unknown): CloudExportWorkoutLog | null {
  if (!isRecord(data)) return null;
  const id = asString(data.id);
  const programId = asString(data.program_id);
  const programName = asString(data.program_name);
  const session = asString(data.session);
  const sessionName = asString(data.session_name);
  const startedAt = asString(data.started_at);
  const finishedAt = asString(data.finished_at);
  const updatedAt = asString(data.updated_at);
  const durationSec = asInteger(data.duration_sec);
  const setsDone = asInteger(data.sets_done);
  const setsTotal = asInteger(data.sets_total);
  const exercisesDone = asInteger(data.exercises_done);
  const exercisesTotal = asInteger(data.exercises_total);
  const skipped = asInteger(data.skipped);
  if (
    !id ||
    !programId ||
    !programName ||
    !session ||
    !sessionName ||
    !startedAt ||
    !finishedAt ||
    !updatedAt ||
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
    client_key: asNullableString(data.client_key),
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
    deleted_at: asNullableString(data.deleted_at),
  };
}

function parseExportConsent(data: unknown): CloudExportConsent | null {
  if (!isRecord(data)) return null;
  const id = asString(data.id);
  const type = asString(data.type);
  const version = asString(data.version);
  const grantedAt = asString(data.granted_at);
  const createdAt = asString(data.created_at);
  if (!id || !type || !version || !grantedAt || !createdAt) return null;
  return {
    id,
    type,
    version,
    granted_at: grantedAt,
    revoked_at: asNullableString(data.revoked_at),
    document_url: asNullableString(data.document_url),
    created_at: createdAt,
  };
}

function parseExportAiConversation(data: unknown): CloudExportAiConversation | null {
  if (!isRecord(data)) return null;
  const id = asString(data.id);
  const title = asString(data.title);
  const createdAt = asString(data.created_at);
  const updatedAt = asString(data.updated_at);
  if (!id || !title || !createdAt || !updatedAt) return null;
  return {
    id,
    title,
    created_at: createdAt,
    updated_at: updatedAt,
    deleted_at: asNullableString(data.deleted_at),
  };
}

function parseExportAiMessage(data: unknown): CloudExportAiMessage | null {
  if (!isRecord(data)) return null;
  const id = asString(data.id);
  const conversationId = asString(data.conversation_id);
  const role = asString(data.role);
  const content = asString(data.content);
  const createdAt = asString(data.created_at);
  if (!id || !conversationId || !role || !content || !createdAt) return null;
  return {
    id,
    conversation_id: conversationId,
    role,
    content,
    metadata: data.metadata ?? {},
    created_at: createdAt,
  };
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

    async insertConsent(row) {
      // RPC 0006/0007 : upsert contrôlé qui réactive un consentement retiré et
      // révoque les versions antérieures du même type côté serveur.
      const rpcResult = await runVoid(() =>
        supabase.rpc('soma_accept_consent', {
          p_type: row.type,
          p_version: row.version,
          p_document_url: row.document_url,
        })
      );
      if (!rpcResult.error) return { data: null, error: null };
      const code = (rpcResult.error.code ?? '').toLowerCase();
      const message = (rpcResult.error.message ?? '').toLowerCase();
      const status = rpcResult.error.status;
      const missingRpc =
        code === 'pgrst202' ||
        code === '42883' ||
        status === 404 ||
        /could not find the function|function .* does not exist/.test(message);
      if (!missingRpc) return rpcResult;
      // Repli avant application de 0006 : insertion directe autorisée par la RLS P1.1.
      const insertResult = await runVoid(() => supabase.from('consents').insert(row));
      if (insertResult.error?.code === '23505') return { data: null, error: null };
      return insertResult;
    },

    revokeConsent(type, version) {
      return run(
        () =>
          supabase.rpc('soma_revoke_consent', {
            p_type: type,
            p_version: version,
          }),
        (data) => ({
          updated: typeof data === 'number' && Number.isInteger(data) && data >= 0 ? data : 0,
        })
      );
    },

    getConsentStatus(userId, type, version) {
      return run(
        () =>
          supabase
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

    async fetchExportData(userId) {
      const [settings, programs, logs, consents, aiConversations, aiMessages] = await Promise.all([
        run(
          () =>
            supabase
              .from('user_settings')
              .select('theme, sound, updated_at, deleted_at')
              .eq('user_id', userId)
              .maybeSingle(),
          parseExportSettings
        ),
        run(
          () =>
            supabase
              .from('programs')
              .select(
                'id, client_key, name, position, created_at, updated_at, deleted_at, ' +
                  'program_sessions(id, client_key, name, position, deleted_at, ' +
                  'program_exercises(id, client_key, exercise_id, sets, reps, rest, position, deleted_at))'
              )
              .eq('user_id', userId)
              .order('position', { ascending: true }),
          (data) =>
            Array.isArray(data)
              ? data
                  .map(parseExportProgram)
                  .filter((item): item is CloudExportProgram => item !== null)
              : []
        ),
        run(
          () =>
            supabase
              .from('workout_logs')
              .select(
                'id, client_key, program_id, program_name, session, session_name, started_at, finished_at, ' +
                  'duration_sec, sets_done, sets_total, exercises_done, exercises_total, skipped, updated_at, deleted_at'
              )
              .eq('user_id', userId)
              .order('finished_at', { ascending: false }),
          (data) =>
            Array.isArray(data)
              ? data
                  .map(parseExportWorkoutLog)
                  .filter((item): item is CloudExportWorkoutLog => item !== null)
              : []
        ),
        run(
          () => supabase.from('consents').select('*').eq('user_id', userId),
          (data) =>
            Array.isArray(data)
              ? data
                  .map(parseExportConsent)
                  .filter((item): item is CloudExportConsent => item !== null)
              : []
        ),
        run(
          () =>
            supabase
              .from('ai_conversations')
              .select('id, title, created_at, updated_at, deleted_at')
              .eq('user_id', userId)
              .order('created_at', { ascending: true }),
          (data) =>
            Array.isArray(data)
              ? data
                  .map(parseExportAiConversation)
                  .filter((item): item is CloudExportAiConversation => item !== null)
              : []
        ),
        run(
          () =>
            supabase
              .from('ai_messages')
              .select('id, conversation_id, role, content, metadata, created_at')
              .eq('user_id', userId)
              .order('created_at', { ascending: true }),
          (data) =>
            Array.isArray(data)
              ? data
                  .map(parseExportAiMessage)
                  .filter((item): item is CloudExportAiMessage => item !== null)
              : []
        ),
      ]);
      const error =
        settings.error ??
        programs.error ??
        logs.error ??
        consents.error ??
        aiConversations.error ??
        aiMessages.error;
      if (error) return { data: null, error };
      return {
        data: {
          settings: settings.data,
          programs: programs.data ?? [],
          workoutLogs: logs.data ?? [],
          consents: consents.data ?? [],
          aiConversations: aiConversations.data ?? [],
          aiMessages: aiMessages.data ?? [],
        },
        error: null,
      };
    },
  };
}
