export const SYNC_STORAGE_KEY = 'soma.sync.v1';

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
}

export type SyncErrorKind = 'network' | 'auth' | 'validation' | 'server';

export interface SyncErrorInfo {
  kind: SyncErrorKind;
  message: string;
  at: number;
  /** Entité en cause pour une erreur de validation (réessai manuel). */
  entity?: SyncEntity;
  entityId?: string;
}

export interface SyncCounters {
  pushed: number;
  pulled: number;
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
  /** Compteurs du dernier cycle exécuté (poussées / récupérations). */
  lastCycle: SyncCounters;
  /** Compteurs cumulés persistés pour ce compte. */
  counters: SyncCounters;
}

export type SyncRunReason =
  'startup' | 'auth' | 'change' | 'foreground' | 'manual' | 'retry' | 'followup';

export type SyncRunResult =
  | { ok: true; pushed: number; pulled: number }
  | {
      ok: false;
      reason: 'unconfigured' | 'noSession' | 'cancelled' | 'error';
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
  lastCycle: { pushed: 0, pulled: 0 },
  counters: { pushed: 0, pulled: 0 },
};
