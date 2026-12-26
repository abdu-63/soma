import type { ThemePreference } from '@/domain';

import type {
  CloudResult,
  CloudSessionResult,
  ConsentRemoteStatus,
  ConsentRow,
  RevokeConsentResult,
} from './types';

/** Réglages envoyés à l'upsert `user_settings` (sync continue P1.4a/P1.4b/P3.1). */
export interface SyncUserSettingsRow {
  user_id: string;
  theme: ThemePreference;
  sound: boolean;
  timezone: string | null;
  reminders_enabled: boolean;
  reminder_days: number[];
  reminder_time: string;
  reminder_program_id: string | null;
  reminder_session_id: string | null;
  deleted_at: null;
}

/** Ligne `user_settings` tirée par le pull (curseur `updated_at`). */
export interface CloudUserSettingsRow {
  user_id: string;
  theme: ThemePreference;
  sound: boolean;
  timezone: string | null;
  reminders_enabled: boolean;
  reminder_days: number[];
  reminder_time: string;
  reminder_program_id: string | null;
  reminder_session_id: string | null;
  /** false = colonnes rappels absentes côté serveur (avant migration 0008) : les champs rappels ci-dessus sont des valeurs par défaut à ignorer. */
  remindersSupported: boolean;
  revision: number;
  updated_at: string;
  deleted_at: string | null;
}

export interface CloudProgramRow {
  id: string;
  client_key: string | null;
  name: string;
  position: number;
  revision: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface CloudProgramExerciseRow {
  id: string;
  client_key: string | null;
  exercise_id: string;
  sets: number;
  reps: string;
  rest: number;
  position: number;
  revision: number;
  updated_at: string;
  deleted_at: string | null;
}

export interface CloudProgramSessionRecord {
  id: string;
  client_key: string | null;
  name: string;
  position: number;
  revision: number;
  updated_at: string;
  deleted_at: string | null;
}

export interface CloudProgramSessionRow extends CloudProgramSessionRecord {
  program_exercises: CloudProgramExerciseRow[];
}

export interface CloudProgramAggregateRow extends CloudProgramRow {
  program_sessions: CloudProgramSessionRow[];
}

export interface CloudWorkoutLogRow {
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
  revision: number;
  updated_at: string;
  deleted_at: string | null;
}

export interface SyncProgramInsert {
  user_id: string;
  client_key: string;
  name: string;
  position: number;
}

export interface SyncProgramUpdate {
  client_key?: string;
  name?: string;
  position?: number;
  deleted_at?: string | null;
}

export interface SyncSessionInsert {
  program_id: string;
  client_key: string;
  name: string;
  position: number;
}

export interface SyncSessionUpdate {
  client_key?: string;
  name?: string;
  position?: number;
  deleted_at?: string | null;
}

export interface SyncExerciseInsert {
  session_id: string;
  client_key: string;
  exercise_id: string;
  sets: number;
  reps: string;
  rest: number;
  position: number;
}

export interface SyncExerciseUpdate {
  client_key?: string;
  exercise_id?: string;
  sets?: number;
  reps?: string;
  rest?: number;
  position?: number;
  deleted_at?: string | null;
}

export interface SyncWorkoutLogInsert {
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

export interface SyncWorkoutLogUpdate {
  client_key?: string;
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
  deleted_at?: string | null;
}

export interface CloudEntityRef {
  id: string;
  deleted_at: string | null;
  revision: number;
  updated_at: string;
}

/** Résultat d'une écriture conditionnelle (CAS sur `revision`). */
export interface SyncMutationResult {
  /** `true` si la ligne a été écrite ; `false` si sa révision a changé (ou existe déjà). */
  updated: boolean;
  revision: number | null;
  updated_at: string | null;
  /**
   * Présent sur les mutations `user_settings` : indique si le serveur a
   * accepté les colonnes rappels (migration 0008) ou si l'écriture a dû se
   * replier sur theme/sound/timezone (false = rappels non synchronisés).
   */
  remindersSupported?: boolean;
}

/**
 * Contrat du client Supabase utilisé par le moteur de synchronisation.
 * Distinct du client P1.3 pour ne pas modifier les contrats existants ; les
 * tests injectent un faux serveur en mémoire (aucun réseau réel).
 */
export interface SyncCloudClient {
  auth: {
    getSession(): PromiseLike<CloudSessionResult>;
  };
  getServerTime(): Promise<CloudResult<string>>;
  pullUserSettings(
    userId: string,
    since: string | null
  ): Promise<CloudResult<CloudUserSettingsRow | null>>;
  pullPrograms(
    userId: string,
    since: string | null
  ): Promise<CloudResult<CloudProgramAggregateRow[]>>;
  pullWorkoutLogs(userId: string, since: string | null): Promise<CloudResult<CloudWorkoutLogRow[]>>;
  pushUserSettings(
    row: SyncUserSettingsRow,
    expectedRevision: number | null
  ): Promise<CloudResult<SyncMutationResult>>;
  findProgramByClientKey(
    userId: string,
    clientKey: string
  ): Promise<CloudResult<CloudEntityRef | null>>;
  getProgramAggregateByClientKey(
    userId: string,
    clientKey: string
  ): Promise<CloudResult<CloudProgramAggregateRow | null>>;
  insertProgram(row: SyncProgramInsert): Promise<CloudResult<{ id: string }>>;
  updateProgram(
    id: string,
    patch: SyncProgramUpdate,
    expectedRevision: number
  ): Promise<CloudResult<SyncMutationResult>>;
  listProgramSessions(programId: string): Promise<CloudResult<CloudProgramSessionRecord[]>>;
  insertProgramSession(row: SyncSessionInsert): Promise<CloudResult<{ id: string }>>;
  updateProgramSession(
    id: string,
    patch: SyncSessionUpdate,
    expectedRevision: number
  ): Promise<CloudResult<SyncMutationResult>>;
  listProgramExercises(sessionId: string): Promise<CloudResult<CloudProgramExerciseRow[]>>;
  insertProgramExercise(row: SyncExerciseInsert): Promise<CloudResult<{ id: string }>>;
  updateProgramExercise(
    id: string,
    patch: SyncExerciseUpdate,
    expectedRevision: number
  ): Promise<CloudResult<SyncMutationResult>>;
  findWorkoutLogByClientKey(
    userId: string,
    clientKey: string
  ): Promise<CloudResult<CloudEntityRef | null>>;
  getWorkoutLogByClientKey(
    userId: string,
    clientKey: string
  ): Promise<CloudResult<CloudWorkoutLogRow | null>>;
  insertWorkoutLog(row: SyncWorkoutLogInsert): Promise<CloudResult<{ id: string }>>;
  updateWorkoutLog(
    id: string,
    patch: SyncWorkoutLogUpdate,
    expectedRevision: number
  ): Promise<CloudResult<SyncMutationResult>>;
  purgeTombstones(retentionDays: number): Promise<CloudResult<{ deleted: number }>>;
  insertConsent(row: ConsentRow): Promise<CloudResult>;
  revokeConsent(type: string, version: string | null): Promise<CloudResult<RevokeConsentResult>>;
  getConsentStatus(
    userId: string,
    type: string,
    version: string
  ): Promise<CloudResult<ConsentRemoteStatus>>;
}
