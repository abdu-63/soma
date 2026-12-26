export const SYNC_STORAGE_KEY = 'soma.sync.v1';

/** Rétention des tombstones serveur/locaux (purge au-delà). */
export const TOMBSTONE_RETENTION_DAYS = 30;
export const TOMBSTONE_RETENTION_MS = TOMBSTONE_RETENTION_DAYS * 24 * 60 * 60 * 1000;

export type SyncEntity = 'settings' | 'program' | 'log';

export type SyncOperationKind = 'upsert' | 'delete';

/** Opération en attente dans l'outbox persistée (intention, pas de payload). */
export interface SyncOperation {
  entity: SyncEntity;
  entityId: string;
  kind: SyncOperationKind;
  /** Empreinte locale de l'entité au moment de la mise en file (null pour delete). */
  fingerprint: string | null;
  version: number;
  /** Horodatage local (ms) de la dernière mutation, pour l'arbitrage des conflits. */
  updatedAt: number;
}

/**
 * Base de comparaison locale : empreintes des entités telles qu'elles étaient
 * après le dernier push réussi ou le dernier pull appliqué. Toute différence
 * avec l'état courant devient une opération dirty dans l'outbox.
 */
export interface SyncSnapshot {
  settings: string | null;
  programs: Record<string, string>;
  logs: Record<string, string>;
  /** Faux si le serveur ne porte pas encore les colonnes rappels (0008). */
  remindersSupported?: boolean;
}

/** Version serveur (`revision` + `updated_at`) mémorisée au dernier pull/push. */
export interface SyncEntityVersion {
  revision: number;
  updatedAt: string;
}

export interface SyncSessionVersion extends SyncEntityVersion {
  name: string;
  position: number;
}

export interface SyncExerciseVersion extends SyncEntityVersion {
  /** Empreinte des champs métier de l'exercice (hors ids serveur). */
  fingerprint: string;
}

/** Version de base d'un agrégat programme (parent + enfants). */
export interface SyncProgramBase extends SyncEntityVersion {
  name: string;
  position: number;
  sessions: Record<string, SyncSessionVersion>;
  exercises: Record<string, SyncExerciseVersion>;
}

/**
 * Versions de base par entité, utilisées comme condition CAS du push et pour
 * savoir si un enfant local a réellement été modifié depuis la dernière synchro.
 */
export interface SyncBases {
  settings: SyncEntityVersion | null;
  programs: Record<string, SyncProgramBase>;
  logs: Record<string, SyncEntityVersion>;
  /**
   * Clés déjà confirmées côté serveur (pull appliqué ou push réussi de
   * l'agrégat), conservées même quand `programs`/`logs` est effacé après un
   * push : elles distinguent une entité supprimée puis purgée d'une création
   * locale jamais synchronisée.
   */
  syncedPrograms: Record<string, true>;
  syncedLogs: Record<string, true>;
}

export type SyncErrorKind = 'network' | 'auth' | 'validation' | 'server';

export interface SyncErrorInfo {
  kind: SyncErrorKind;
  message: string;
  at: number;
  /** Entité en cause pour une erreur de validation/conflit (réessai manuel). */
  entity?: SyncEntity;
  entityId?: string;
}

export interface SyncCounters {
  pushed: number;
  pulled: number;
  /** Conflits arbitrés (serveur gagnant, tombstones, collisions renommées…). */
  conflicts: number;
}

export type SyncStoredStatus = 'idle' | 'error';

/** État de synchronisation persistant d'un utilisateur (`soma.sync.v1`). */
export interface SyncUserState {
  userId: string;
  status: SyncStoredStatus;
  /** Propriétaire d'appareil qui a produit le snapshot baseline courant. */
  baselineOwnerId: string | null;
  /** Époque de l'état d'appareil au moment où le snapshot a été posé. */
  baselineEpoch: number;
  lastPulledAt: string | null;
  snapshot: SyncSnapshot;
  /**
   * Le serveur accepte-t-il les colonnes rappels de `user_settings` ?
   * false = serveur legacy (avant 0008) : les rappels restent locaux et sont
   * exclus de l'empreinte/snapshot des réglages comparés.
   */
  settingsRemindersSupported: boolean;
  bases: SyncBases;
  outbox: SyncOperation[];
  operationCounter: number;
  lastError: SyncErrorInfo | null;
  lastSyncedAt: number | null;
  lastAttemptAt: number | null;
  attempts: number;
  retryAt: number | null;
  counters: SyncCounters;
  /** Programmes dont le changement distant a été différé (séance active). */
  deferredProgramKeys: string[];
}

/** État exposé à l'UI (écran Compte) via `useSyncExternalStore`. */
export interface SyncPublicState {
  userId: string | null;
  status: 'idle' | 'syncing' | 'error';
  error: SyncErrorInfo | null;
  pendingCount: number;
  lastSyncedAt: number | null;
  lastAttemptAt: number | null;
  attempts: number;
  retryAt: number | null;
  lastRunReason: SyncRunReason | null;
  /** Compteurs du dernier cycle exécuté (poussées / récupérations / conflits). */
  lastCycle: SyncCounters;
  /** Compteurs cumulés persistés pour ce compte. */
  counters: SyncCounters;
}

export type SyncRunReason =
  'startup' | 'auth' | 'change' | 'foreground' | 'manual' | 'retry' | 'followup';

export type SyncRunResult =
  | { ok: true; pushed: number; pulled: number; conflicts: number }
  | {
      ok: false;
      reason: 'unconfigured' | 'noSession' | 'consent' | 'cancelled' | 'error';
      error: string | null;
      errorKind?: SyncErrorKind;
    };

export const EMPTY_SYNC_PUBLIC_STATE: SyncPublicState = {
  userId: null,
  status: 'idle',
  error: null,
  pendingCount: 0,
  lastSyncedAt: null,
  lastAttemptAt: null,
  attempts: 0,
  retryAt: null,
  lastRunReason: null,
  lastCycle: { pushed: 0, pulled: 0, conflicts: 0 },
  counters: { pushed: 0, pulled: 0, conflicts: 0 },
};
