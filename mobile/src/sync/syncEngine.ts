import { AppState as RNAppState } from 'react-native';

import { authService as defaultAuthService, type AuthService } from '@/auth';
import {
  defaultSyncCloudClient,
  type CloudErrorLike,
  type CloudProgramExerciseRow,
  type CloudProgramSessionRecord,
  type SyncCloudClient,
  type SyncExerciseUpdate,
  type SyncProgramUpdate,
  type SyncSessionUpdate,
  type SyncWorkoutLogUpdate,
} from '@/cloud';
import type { AppState, WorkoutLog } from '@/domain';
import { stateStore, type StateStore } from '@/storage';
import { asyncStorageAdapter, type StorageAdapter } from '@/storage/adapter';

import {
  createSyncError,
  createValidationSyncError,
  isMissingFunctionError,
  SYNC_ERROR_MESSAGES,
  withSyncErrorEntity,
} from './syncErrors';
import {
  buildLocalSyncModel,
  buildProgramPayload,
  buildSettingsRow,
  buildWorkoutLogInsert,
  fingerprintLog,
  fingerprintSettings,
  normalizeEntityKey,
  parseIsoDateMs,
  toExerciseInsert,
  toSessionInsert,
  type ProgramPayload,
  type ProgramSessionPayload,
} from './syncMapping';
import { mergeRemoteSyncData } from './syncMerge';
import {
  clearSyncUserState,
  loadSyncDeviceState,
  loadSyncUserState,
  saveSyncDeviceState,
  saveSyncUserState,
  type SyncDeviceState,
} from './syncStore';
import {
  EMPTY_SYNC_PUBLIC_STATE,
  type SyncCounters,
  type SyncErrorInfo,
  type SyncOperation,
  type SyncPublicState,
  type SyncRunReason,
  type SyncRunResult,
  type SyncSnapshot,
  type SyncUserState,
} from './syncTypes';

/** Backoff doux borné : 5 s, 30 s, 2 min. */
export const SYNC_BACKOFF_MS = [5_000, 30_000, 120_000] as const;
export const SYNC_DEBOUNCE_MS = 1_500;

export interface SyncEngineOptions {
  client?: SyncCloudClient | null;
  storage?: StorageAdapter;
  store?: StateStore;
  auth?: AuthService;
  now?: () => number;
  debounceMs?: number;
  backoffMs?: readonly number[];
}

type PushFailure =
  | { kind: 'fatal'; error: SyncErrorInfo }
  | { kind: 'validation'; error: SyncErrorInfo }
  | { kind: 'cancelled' };

type PushStep = { ok: true } | { ok: false; failure: PushFailure };

interface PushOutcome {
  pushed: number;
  fatalError: SyncErrorInfo | null;
  validationError: SyncErrorInfo | null;
}

interface PullOutcome {
  pulled: number;
  error: SyncErrorInfo | null;
}

function samePublicState(a: SyncPublicState, b: SyncPublicState): boolean {
  return (
    a.userId === b.userId &&
    a.status === b.status &&
    a.pendingCount === b.pendingCount &&
    a.lastSyncedAt === b.lastSyncedAt &&
    a.lastAttemptAt === b.lastAttemptAt &&
    a.attempts === b.attempts &&
    a.retryAt === b.retryAt &&
    a.lastRunReason === b.lastRunReason &&
    a.lastCycle.pushed === b.lastCycle.pushed &&
    a.lastCycle.pulled === b.lastCycle.pulled &&
    a.counters.pushed === b.counters.pushed &&
    a.counters.pulled === b.counters.pulled &&
    a.error?.kind === b.error?.kind &&
    a.error?.message === b.error?.message &&
    a.error?.at === b.error?.at &&
    a.error?.entity === b.error?.entity &&
    a.error?.entityId === b.error?.entityId
  );
}

function createUserState(userId: string, state: AppState): SyncUserState {
  const model = buildLocalSyncModel(state);
  const snapshot: SyncSnapshot = {
    settings: model.settingsFingerprint,
    programs: { ...model.programs },
    logs: { ...model.logs },
  };
  return {
    userId,
    status: 'idle',
    baselineOwnerId: null,
    baselineEpoch: 0,
    lastPulledAt: null,
    snapshot,
    outbox: [],
    operationCounter: 0,
    lastError: null,
    lastSyncedAt: null,
    lastAttemptAt: null,
    attempts: 0,
    retryAt: null,
    counters: { pushed: 0, pulled: 0 },
    deferredProgramKeys: [],
  };
}

function operationKey(entity: SyncOperation['entity'], entityId: string): string {
  return `${entity}:${entityId}`;
}

function normalizedName(value: string): string {
  return value.trim().toLowerCase();
}

function findLogInState(state: AppState, key: string): WorkoutLog | null {
  return state.history.find((log) => normalizeEntityKey(log.id) === key) ?? null;
}

function matchServerSession(
  serverSessions: readonly CloudProgramSessionRecord[],
  session: ProgramSessionPayload,
  claimed: ReadonlySet<string>
): CloudProgramSessionRecord | null {
  const active = serverSessions.filter(
    (candidate) => candidate.deleted_at === null && !claimed.has(candidate.id)
  );
  const byKey = active.find(
    (candidate) => normalizeEntityKey(candidate.client_key) === session.clientKey
  );
  if (byKey) return byKey;
  const byName = active.find(
    (candidate) => normalizedName(candidate.name) === normalizedName(session.name)
  );
  if (byName) return byName;
  const legacyByPosition = active.find(
    (candidate) => candidate.client_key === null && candidate.position === session.position
  );
  if (legacyByPosition) return legacyByPosition;
  const byPosition = active.find((candidate) => candidate.position === session.position);
  if (byPosition) return byPosition;
  const tombstones = serverSessions
    .filter(
      (candidate) =>
        candidate.deleted_at !== null &&
        normalizeEntityKey(candidate.client_key) === session.clientKey &&
        !claimed.has(candidate.id)
    )
    .slice()
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  return tombstones[0] ?? null;
}

function matchServerExercise(
  serverExercises: readonly CloudProgramExerciseRow[],
  exercise: ProgramSessionPayload['exercises'][number],
  claimed: ReadonlySet<string>
): CloudProgramExerciseRow | null {
  const active = serverExercises.filter(
    (candidate) => candidate.deleted_at === null && !claimed.has(candidate.id)
  );
  const byKey = active.find(
    (candidate) => normalizeEntityKey(candidate.client_key) === exercise.clientKey
  );
  if (byKey) return byKey;
  const byExercise = active.find(
    (candidate) => candidate.exercise_id.trim() === exercise.exercise_id
  );
  if (byExercise) return byExercise;
  const legacyByPosition = active.find(
    (candidate) => candidate.client_key === null && candidate.position === exercise.position
  );
  if (legacyByPosition) return legacyByPosition;
  const byPosition = active.find((candidate) => candidate.position === exercise.position);
  if (byPosition) return byPosition;
  const tombstone = serverExercises.find(
    (candidate) =>
      candidate.deleted_at !== null &&
      normalizeEntityKey(candidate.client_key) === exercise.clientKey &&
      !claimed.has(candidate.id)
  );
  return tombstone ?? null;
}

function workoutLogUpdateFromInsert(row: {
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
}): SyncWorkoutLogUpdate {
  return {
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
    deleted_at: null,
  };
}

/**
 * Moteur de synchronisation offline-first P1.4a :
 * - détecte les changements locaux par diff d'empreintes (sans toucher aux
 *   mutateurs métier) et alimente une outbox persistée par utilisateur ;
 * - pousse les entités dirty (upserts idempotents par `client_key`, tombstones
 *   pour les suppressions locales) puis tire les lignes modifiées depuis le
 *   curseur serveur et les fusionne sans écraser le local dirty ;
 * - un seul cycle à la fois, backoff borné, arrêt propre en déconnexion ;
 * - la séance active (`ActiveWorkout`) n'entre jamais dans le modèle sync.
 */
export class SyncEngine {
  private readonly client: SyncCloudClient | null;
  private readonly storage: StorageAdapter;
  private readonly store: StateStore;
  private readonly auth: AuthService;
  private readonly now: () => number;
  private readonly debounceMs: number;
  private readonly backoffMs: readonly number[];

  private started = false;
  private unsubscribeStore: (() => void) | null = null;
  private unsubscribeAuth: (() => void) | null = null;
  private appStateSubscription: ReturnType<typeof RNAppState.addEventListener> | null = null;

  private activeUserId: string | null = null;
  private activeState: SyncUserState | null = null;
  private syncing = false;
  private suppressCapture = false;
  private activationGeneration = 0;
  private runningPromise: Promise<SyncRunResult> | null = null;
  private queuedReason: SyncRunReason | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private persistQueue: Promise<void> = Promise.resolve();
  private deviceState: SyncDeviceState | null = null;
  private lastCycle: SyncCounters = { pushed: 0, pulled: 0 };
  private lastRunReason: SyncRunReason | null = null;

  private publicState: SyncPublicState = EMPTY_SYNC_PUBLIC_STATE;
  private readonly listeners = new Set<() => void>();

  constructor(options: SyncEngineOptions = {}) {
    this.client = options.client === undefined ? defaultSyncCloudClient : options.client;
    this.storage = options.storage ?? asyncStorageAdapter;
    this.store = options.store ?? stateStore;
    this.auth = options.auth ?? defaultAuthService;
    this.now = options.now ?? Date.now;
    this.debounceMs = options.debounceMs ?? SYNC_DEBOUNCE_MS;
    this.backoffMs = options.backoffMs ?? SYNC_BACKOFF_MS;
  }

  getSnapshot = (): SyncPublicState => this.publicState;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  start(): void {
    if (this.started) return;
    this.started = true;
    this.unsubscribeStore = this.store.subscribe((state) => {
      this.handleStateChange(state);
    });
    this.unsubscribeAuth = this.auth.subscribe(() => {
      this.handleAuthChange();
    });
    try {
      this.appStateSubscription = RNAppState.addEventListener('change', (nextState) => {
        if (nextState === 'active') this.notifyAppActive();
      });
    } catch {
      this.appStateSubscription = null;
    }
    const status = this.auth.getState().status;
    if (status === 'signedIn') {
      void this.activateForCurrentSession(true);
    } else if (status !== 'loading') {
      this.deactivate();
    }
  }

  dispose(): void {
    this.started = false;
    this.activationGeneration += 1;
    this.cancelTimers();
    this.queuedReason = null;
    this.unsubscribeStore?.();
    this.unsubscribeStore = null;
    this.unsubscribeAuth?.();
    this.unsubscribeAuth = null;
    this.appStateSubscription?.remove();
    this.appStateSubscription = null;
    this.activeUserId = null;
    this.activeState = null;
    this.syncing = false;
    this.emit();
  }

  /** Retour au premier plan (AppState `active`) : déclenche un cycle si connecté. */
  notifyAppActive(): void {
    if (!this.activeUserId || !this.activeState) return;
    this.requestSync(0, 'foreground');
  }

  /** Synchronisation manuelle (bouton « Synchroniser maintenant »). */
  async syncNow(): Promise<SyncRunResult> {
    if (this.runningPromise) return this.runningPromise;
    if (!this.client) {
      return { ok: false, reason: 'unconfigured', error: SYNC_ERROR_MESSAGES.unconfigured };
    }
    if (!this.activeUserId || !this.activeState) {
      const activated = await this.activateForCurrentSession(false);
      if (!activated || !this.activeUserId || !this.activeState) {
        return { ok: false, reason: 'noSession', error: SYNC_ERROR_MESSAGES.noSession };
      }
    }
    this.cancelRetryTimer();
    return this.runSync('manual');
  }

  /** Purge l'état de synchronisation d'un compte supprimé (RGPD). */
  async resetUser(userId: string): Promise<void> {
    await this.persistQueue;
    if (this.activeUserId === userId) {
      this.cancelTimers();
      this.activationGeneration += 1;
      this.queuedReason = null;
      this.activeUserId = null;
      this.activeState = null;
      this.syncing = false;
      this.clearDeviceOwner();
    }
    await clearSyncUserState(userId, this.storage);
    this.emit();
  }

  private emit(): void {
    const next = this.buildPublicState();
    if (samePublicState(this.publicState, next)) return;
    this.publicState = next;
    this.listeners.forEach((listener) => listener());
  }

  private buildPublicState(): SyncPublicState {
    const record = this.activeState;
    if (!this.activeUserId || !record) return EMPTY_SYNC_PUBLIC_STATE;
    const status: SyncPublicState['status'] = this.syncing ? 'syncing' : record.status;
    return {
      userId: this.activeUserId,
      status,
      error: record.lastError,
      pendingCount: record.outbox.length,
      lastSyncedAt: record.lastSyncedAt,
      lastAttemptAt: record.lastAttemptAt,
      attempts: record.attempts,
      retryAt: record.retryAt,
      lastRunReason: this.lastRunReason,
      lastCycle: this.lastCycle,
      counters: record.counters,
    };
  }

  private cancelDebounceTimer(): void {
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
  }

  private cancelRetryTimer(): void {
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  private cancelTimers(): void {
    this.cancelDebounceTimer();
    this.cancelRetryTimer();
  }

  private scheduleRetry(delayMs: number): void {
    this.cancelRetryTimer();
    const delay = Math.max(0, delayMs);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.runSync('retry');
    }, delay);
  }

  private requestSync(delayMs: number, reason: SyncRunReason): void {
    if (!this.client || !this.activeUserId || !this.activeState) return;
    if (this.activeState.lastError?.kind === 'validation' && reason !== 'manual') {
      // Entité bloquée en validation : réessai manuel uniquement, pas de boucle
      // automatique sur les changements d'état / le premier plan / le backoff.
      return;
    }
    if (this.runningPromise) {
      this.queuedReason = reason;
      return;
    }
    this.cancelDebounceTimer();
    if (delayMs <= 0) {
      void this.runSync(reason);
      return;
    }
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      void this.runSync(reason);
    }, delayMs);
  }

  private handleAuthChange(): void {
    const status = this.auth.getState().status;
    if (status === 'signedIn') {
      void this.activateForCurrentSession(true);
    } else if (status === 'signedOut' || status === 'unconfigured') {
      this.deactivate();
    }
  }

  private deactivate(): void {
    this.activationGeneration += 1;
    this.cancelTimers();
    this.queuedReason = null;
    this.activeUserId = null;
    this.activeState = null;
    this.syncing = false;
    this.lastCycle = { pushed: 0, pulled: 0 };
    this.lastRunReason = null;
    this.clearDeviceOwner();
    this.emit();
  }

  private async ensureDeviceState(): Promise<SyncDeviceState> {
    if (!this.deviceState) {
      this.deviceState = await loadSyncDeviceState(this.storage);
    }
    return this.deviceState;
  }

  private persistDevice(): Promise<void> {
    const device = this.deviceState;
    if (!device) return this.persistQueue;
    const snapshot: SyncDeviceState = { ...device };
    const storage = this.storage;
    this.persistQueue = this.persistQueue
      .then(() => saveSyncDeviceState(snapshot, storage))
      .catch(() => undefined);
    return this.persistQueue;
  }

  private clearDeviceOwner(): void {
    if (!this.deviceState) return;
    this.deviceState = { ownerUserId: null, epoch: this.deviceState.epoch + 1 };
    void this.persistDevice();
  }

  /**
   * Re-base le snapshot d'un compte sur l'état local courant (partagé par tous
   * les comptes de l'appareil) tout en restaurant l'ancienne valeur de snapshot
   * pour les seules clés présentes dans son outbox (file propre au compte).
   */
  private rebaseSnapshot(record: SyncUserState, state: AppState): void {
    const model = buildLocalSyncModel(state);
    const snapshot: SyncSnapshot = {
      settings: model.settingsFingerprint,
      programs: { ...model.programs },
      logs: { ...model.logs },
    };
    for (const operation of record.outbox) {
      if (operation.entity === 'settings') {
        snapshot.settings = record.snapshot.settings;
      } else if (operation.entity === 'program') {
        const previous = record.snapshot.programs[operation.entityId];
        if (previous === undefined) delete snapshot.programs[operation.entityId];
        else snapshot.programs[operation.entityId] = previous;
      } else {
        const previous = record.snapshot.logs[operation.entityId];
        if (previous === undefined) delete snapshot.logs[operation.entityId];
        else snapshot.logs[operation.entityId] = previous;
      }
    }
    record.snapshot = snapshot;
  }

  private async activateForCurrentSession(triggerSync: boolean): Promise<boolean> {
    const client = this.client;
    if (!client) return false;
    const generation = ++this.activationGeneration;
    try {
      const sessionResult = await client.auth.getSession();
      if (generation !== this.activationGeneration) return false;
      if (sessionResult.error) return false;
      const rawId = sessionResult.data.session?.user?.id;
      const userId = typeof rawId === 'string' && rawId.length > 0 ? rawId : null;
      if (!userId) {
        if (this.activeUserId) this.deactivate();
        return false;
      }
      if (this.activeUserId === userId && this.activeState) {
        if (triggerSync) this.requestSync(0, 'auth');
        return true;
      }
      const loaded = await loadSyncUserState(userId, this.storage);
      if (generation !== this.activationGeneration) return false;
      const device = await this.ensureDeviceState();
      if (generation !== this.activationGeneration) return false;
      this.cancelTimers();
      this.queuedReason = null;
      const state = this.store.getState();
      let record: SyncUserState;
      let deviceTouched = false;
      if (!loaded) {
        record = createUserState(userId, state);
        const epoch = device.ownerUserId === userId ? device.epoch : device.epoch + 1;
        if (device.ownerUserId !== userId || device.epoch !== epoch) {
          this.deviceState = { ownerUserId: userId, epoch };
          deviceTouched = true;
        }
        record.baselineOwnerId = userId;
        record.baselineEpoch = epoch;
      } else {
        record = loaded;
        const sameBaseline =
          device.ownerUserId === userId &&
          record.baselineOwnerId === userId &&
          record.baselineEpoch === device.epoch;
        if (!sameBaseline) {
          this.rebaseSnapshot(record, state);
          const epoch = device.ownerUserId === userId ? device.epoch : device.epoch + 1;
          this.deviceState = { ownerUserId: userId, epoch };
          record.baselineOwnerId = userId;
          record.baselineEpoch = epoch;
          deviceTouched = true;
        }
      }
      this.activeUserId = userId;
      this.activeState = record;
      this.syncing = false;
      this.lastCycle = { pushed: 0, pulled: 0 };
      this.lastRunReason = null;
      this.reconcileOutbox(state);
      if (deviceTouched) await this.persistDevice();
      await this.persistActive();
      if (generation !== this.activationGeneration) return false;
      this.emit();
      if (triggerSync) this.requestSync(0, 'auth');
      return true;
    } catch {
      return false;
    }
  }

  private handleStateChange(state: AppState): void {
    if (!this.activeUserId || !this.activeState || this.suppressCapture) return;
    const changed = this.reconcileOutbox(state);
    const deferredReady = this.activeState.deferredProgramKeys.length > 0 && state.active === null;
    if (!changed && !deferredReady) return;
    if (changed) {
      void this.persistActive();
      this.emit();
    }
    this.requestSync(this.debounceMs, 'change');
  }

  /**
   * Recalcule l'outbox à partir du diff snapshot ↔ état local : chaque entité
   * modifiée/supprimée localement devient une opération dirty (une seule par
   * entité, avec un numéro de version incrémenté à chaque changement).
   */
  private reconcileOutbox(state: AppState): boolean {
    const record = this.activeState;
    if (!record) return false;
    const model = buildLocalSyncModel(state);
    interface DesiredOperation {
      entity: SyncOperation['entity'];
      entityId: string;
      kind: SyncOperation['kind'];
      fingerprint: string | null;
    }
    const desired: DesiredOperation[] = [];
    if (model.settingsFingerprint !== record.snapshot.settings) {
      desired.push({
        entity: 'settings',
        entityId: 'settings',
        kind: 'upsert',
        fingerprint: model.settingsFingerprint,
      });
    }
    const programKeys = new Set([
      ...Object.keys(record.snapshot.programs),
      ...Object.keys(model.programs),
    ]);
    for (const key of Array.from(programKeys).sort()) {
      const localFingerprint = model.programs[key];
      const snapshotFingerprint = record.snapshot.programs[key];
      if (localFingerprint !== undefined) {
        if (localFingerprint !== snapshotFingerprint) {
          desired.push({
            entity: 'program',
            entityId: key,
            kind: 'upsert',
            fingerprint: localFingerprint,
          });
        }
      } else if (snapshotFingerprint !== undefined) {
        desired.push({ entity: 'program', entityId: key, kind: 'delete', fingerprint: null });
      }
    }
    const logKeys = new Set([...Object.keys(record.snapshot.logs), ...Object.keys(model.logs)]);
    for (const key of Array.from(logKeys).sort()) {
      const localFingerprint = model.logs[key];
      const snapshotFingerprint = record.snapshot.logs[key];
      if (localFingerprint !== undefined) {
        if (localFingerprint !== snapshotFingerprint) {
          desired.push({
            entity: 'log',
            entityId: key,
            kind: 'upsert',
            fingerprint: localFingerprint,
          });
        }
      } else if (snapshotFingerprint !== undefined) {
        desired.push({ entity: 'log', entityId: key, kind: 'delete', fingerprint: null });
      }
    }

    const existing = new Map<string, SyncOperation>();
    for (const operation of record.outbox) {
      existing.set(operationKey(operation.entity, operation.entityId), operation);
    }
    const timestamp = this.now();
    const nextOutbox: SyncOperation[] = [];
    for (const item of desired) {
      const key = operationKey(item.entity, item.entityId);
      const current = existing.get(key);
      if (
        current &&
        current.kind === item.kind &&
        (current.fingerprint ?? null) === (item.fingerprint ?? null)
      ) {
        nextOutbox.push(current);
      } else {
        record.operationCounter += 1;
        nextOutbox.push({
          entity: item.entity,
          entityId: item.entityId,
          kind: item.kind,
          fingerprint: item.fingerprint,
          version: record.operationCounter,
          updatedAt: timestamp,
        });
      }
    }
    const previous = record.outbox;
    const same =
      previous.length === nextOutbox.length &&
      previous.every((operation, index) => {
        const candidate = nextOutbox[index];
        return (
          candidate !== undefined &&
          operation.entity === candidate.entity &&
          operation.entityId === candidate.entityId &&
          operation.kind === candidate.kind &&
          (operation.fingerprint ?? null) === (candidate.fingerprint ?? null) &&
          operation.version === candidate.version
        );
      });
    if (same) return false;
    record.outbox = nextOutbox;
    return true;
  }

  private persistActive(): Promise<void> {
    const record = this.activeState;
    if (!record) return this.persistQueue;
    const storage = this.storage;
    this.persistQueue = this.persistQueue
      .then(() => saveSyncUserState(record, storage))
      .catch(() => undefined);
    return this.persistQueue;
  }

  private runSync(reason: SyncRunReason): Promise<SyncRunResult> {
    if (this.runningPromise) return this.runningPromise;
    if (!this.client) {
      return Promise.resolve({
        ok: false,
        reason: 'unconfigured',
        error: SYNC_ERROR_MESSAGES.unconfigured,
      });
    }
    if (!this.activeUserId || !this.activeState) {
      return Promise.resolve({
        ok: false,
        reason: 'noSession',
        error: SYNC_ERROR_MESSAGES.noSession,
      });
    }
    const promise = this.executeSync(reason).finally(() => {
      this.runningPromise = null;
      const queued = this.queuedReason;
      this.queuedReason = null;
      if (queued && this.client && this.activeUserId && this.activeState) {
        void this.runSync(queued);
      }
    });
    this.runningPromise = promise;
    return promise;
  }

  private cancelledResult(): SyncRunResult {
    return { ok: false, reason: 'cancelled', error: null };
  }

  private async executeSync(reason: SyncRunReason): Promise<SyncRunResult> {
    const client = this.client;
    const record = this.activeState;
    const userId = this.activeUserId;
    if (!client || !record || !userId) {
      return { ok: false, reason: 'noSession', error: SYNC_ERROR_MESSAGES.noSession };
    }
    const activation = this.activationGeneration;
    const isCurrent = (): boolean =>
      this.activationGeneration === activation &&
      this.activeUserId === userId &&
      this.activeState === record;

    this.cancelRetryTimer();
    this.syncing = true;
    this.lastRunReason = reason;
    this.emit();

    let pushed = 0;
    let pulled = 0;
    try {
      const sessionResult = await client.auth.getSession();
      if (!isCurrent()) return this.cancelledResult();
      if (sessionResult.error) {
        return this.finishFailure(
          record,
          createSyncError(sessionResult.error, this.now()),
          isCurrent,
          {
            pushed,
            pulled,
          }
        );
      }
      const sessionUserId = sessionResult.data.session?.user?.id;
      if (typeof sessionUserId !== 'string' || sessionUserId.length === 0) {
        this.syncing = false;
        this.emit();
        return { ok: false, reason: 'noSession', error: SYNC_ERROR_MESSAGES.noSession };
      }
      if (sessionUserId !== userId) {
        this.syncing = false;
        this.emit();
        return this.cancelledResult();
      }

      if (this.reconcileOutbox(this.store.getState())) {
        await this.persistActive();
        if (!isCurrent()) return this.cancelledResult();
      }

      const pushOutcome = await this.pushOutbox(client, userId, record, isCurrent);
      if (!isCurrent()) return this.cancelledResult();
      pushed = pushOutcome.pushed;
      if (pushOutcome.fatalError) {
        return this.finishFailure(record, pushOutcome.fatalError, isCurrent, { pushed, pulled });
      }

      const pullOutcome = await this.pullRemote(client, userId, record, isCurrent);
      if (!isCurrent()) return this.cancelledResult();
      pulled = pullOutcome.pulled;
      if (pullOutcome.error) {
        return this.finishFailure(record, pullOutcome.error, isCurrent, { pushed, pulled });
      }

      if (pushOutcome.validationError) {
        return this.finishFailure(record, pushOutcome.validationError, isCurrent, {
          pushed,
          pulled,
        });
      }

      this.reconcileOutbox(this.store.getState());
      const finishedAt = this.now();
      record.lastAttemptAt = finishedAt;
      record.lastSyncedAt = finishedAt;
      record.lastError = null;
      record.status = 'idle';
      record.attempts = 0;
      record.retryAt = null;
      record.counters = {
        pushed: record.counters.pushed + pushed,
        pulled: record.counters.pulled + pulled,
      };
      this.lastCycle = { pushed, pulled };
      this.syncing = false;
      await this.persistActive();
      if (!isCurrent()) return this.cancelledResult();
      this.emit();
      if (record.outbox.length > 0) {
        this.requestSync(0, 'followup');
      }
      return { ok: true, pushed, pulled };
    } catch (error) {
      if (!isCurrent()) return this.cancelledResult();
      return this.finishFailure(record, createSyncError(error, this.now()), isCurrent, {
        pushed,
        pulled,
      });
    } finally {
      if (this.syncing && isCurrent()) {
        this.syncing = false;
        this.emit();
      }
    }
  }

  private async finishFailure(
    record: SyncUserState,
    error: SyncErrorInfo,
    isCurrent: () => boolean,
    counts: { pushed: number; pulled: number }
  ): Promise<SyncRunResult> {
    if (!isCurrent()) return this.cancelledResult();
    const now = this.now();
    const validation = error.kind === 'validation';
    record.lastAttemptAt = now;
    record.lastError = error;
    record.status = 'error';
    record.attempts += 1;
    const delay =
      this.backoffMs[Math.min(record.attempts - 1, Math.max(0, this.backoffMs.length - 1))] ??
      120_000;
    record.retryAt = validation ? null : now + delay;
    record.counters = {
      pushed: record.counters.pushed + counts.pushed,
      pulled: record.counters.pulled + counts.pulled,
    };
    this.lastCycle = { pushed: counts.pushed, pulled: counts.pulled };
    this.syncing = false;
    await this.persistActive();
    this.emit();
    if (!validation) {
      this.scheduleRetry(delay);
    }
    return { ok: false, reason: 'error', error: error.message, errorKind: error.kind };
  }

  private failureFromCloudError(error: CloudErrorLike | null): PushFailure {
    const info = createSyncError(error, this.now());
    if (info.kind === 'validation') return { kind: 'validation', error: info };
    return { kind: 'fatal', error: info };
  }

  private async pushOutbox(
    client: SyncCloudClient,
    userId: string,
    record: SyncUserState,
    isCurrent: () => boolean
  ): Promise<PushOutcome> {
    let pushed = 0;
    let validationError: SyncErrorInfo | null = null;
    const initialKeys = record.outbox.map((operation) =>
      operationKey(operation.entity, operation.entityId)
    );

    for (const key of initialKeys) {
      if (!isCurrent()) {
        return { pushed, fatalError: null, validationError };
      }
      this.reconcileOutbox(this.store.getState());
      const index = record.outbox.findIndex(
        (operation) => operationKey(operation.entity, operation.entityId) === key
      );
      if (index < 0) continue;
      const operation = record.outbox[index];
      if (!operation) continue;
      const sentVersion = operation.version;

      let step: PushStep;
      let appliedFingerprint: string | null = operation.fingerprint;
      if (operation.entity === 'settings') {
        if (operation.kind === 'delete') {
          step = { ok: true };
        } else {
          const settings = this.store.getState().settings;
          const row = buildSettingsRow(userId, settings);
          const result = await client.pushUserSettings(row);
          if (!isCurrent()) return { pushed, fatalError: null, validationError };
          if (result.error) step = { ok: false, failure: this.failureFromCloudError(result.error) };
          else {
            step = { ok: true };
            appliedFingerprint = fingerprintSettings(settings);
          }
        }
      } else if (operation.entity === 'program') {
        if (operation.kind === 'delete') {
          const findResult = await client.findProgramByClientKey(userId, operation.entityId);
          if (!isCurrent()) return { pushed, fatalError: null, validationError };
          if (findResult.error) {
            step = { ok: false, failure: this.failureFromCloudError(findResult.error) };
          } else if (!findResult.data || findResult.data.deleted_at !== null) {
            step = { ok: true };
          } else {
            const deletedAt = new Date(this.now()).toISOString();
            const update = await client.updateProgram(findResult.data.id, {
              deleted_at: deletedAt,
            });
            if (!isCurrent()) return { pushed, fatalError: null, validationError };
            step = update.error
              ? { ok: false, failure: this.failureFromCloudError(update.error) }
              : { ok: true };
          }
        } else {
          const state = this.store.getState();
          const programIndex = state.programs.findIndex(
            (candidate) => normalizeEntityKey(candidate.id) === operation.entityId
          );
          const program = programIndex >= 0 ? state.programs[programIndex] : undefined;
          if (!program) {
            this.reconcileOutbox(state);
            continue;
          }
          const payloadResult = buildProgramPayload(userId, program, programIndex);
          if (!payloadResult.ok) {
            step = {
              ok: false,
              failure: { kind: 'validation', error: createValidationSyncError(this.now()) },
            };
          } else {
            appliedFingerprint = payloadResult.value.fingerprint;
            step = await this.pushProgramAggregate(client, userId, payloadResult.value, isCurrent);
          }
        }
      } else {
        if (operation.kind === 'delete') {
          const findResult = await client.findWorkoutLogByClientKey(userId, operation.entityId);
          if (!isCurrent()) return { pushed, fatalError: null, validationError };
          if (findResult.error) {
            step = { ok: false, failure: this.failureFromCloudError(findResult.error) };
          } else if (!findResult.data || findResult.data.deleted_at !== null) {
            step = { ok: true };
          } else {
            const deletedAt = new Date(this.now()).toISOString();
            const update = await client.updateWorkoutLog(findResult.data.id, {
              deleted_at: deletedAt,
            });
            if (!isCurrent()) return { pushed, fatalError: null, validationError };
            step = update.error
              ? { ok: false, failure: this.failureFromCloudError(update.error) }
              : { ok: true };
          }
        } else {
          const log = findLogInState(this.store.getState(), operation.entityId);
          if (!log) {
            this.reconcileOutbox(this.store.getState());
            continue;
          }
          const rowResult = buildWorkoutLogInsert(userId, log);
          if (!rowResult.ok) {
            step = {
              ok: false,
              failure: { kind: 'validation', error: createValidationSyncError(this.now()) },
            };
          } else {
            appliedFingerprint = fingerprintLog(log);
            const findResult = await client.findWorkoutLogByClientKey(
              userId,
              rowResult.value.client_key
            );
            if (!isCurrent()) return { pushed, fatalError: null, validationError };
            if (findResult.error) {
              step = { ok: false, failure: this.failureFromCloudError(findResult.error) };
            } else if (findResult.data) {
              const update = await client.updateWorkoutLog(
                findResult.data.id,
                workoutLogUpdateFromInsert(rowResult.value)
              );
              if (!isCurrent()) return { pushed, fatalError: null, validationError };
              step = update.error
                ? { ok: false, failure: this.failureFromCloudError(update.error) }
                : { ok: true };
            } else {
              const inserted = await client.insertWorkoutLog(rowResult.value);
              if (!isCurrent()) return { pushed, fatalError: null, validationError };
              if (inserted.error) {
                step = { ok: false, failure: this.failureFromCloudError(inserted.error) };
              } else if (!inserted.data?.id) {
                step = { ok: false, failure: this.failureFromCloudError(null) };
              } else {
                step = { ok: true };
              }
            }
          }
        }
      }

      if (!isCurrent()) return { pushed, fatalError: null, validationError };
      if (!step.ok) {
        if (step.failure.kind === 'cancelled') {
          return { pushed, fatalError: null, validationError };
        }
        if (step.failure.kind === 'validation') {
          validationError =
            validationError ??
            withSyncErrorEntity(step.failure.error, operation.entity, operation.entityId);
          continue;
        }
        return { pushed, fatalError: step.failure.error, validationError };
      }

      if (operation.kind === 'upsert') {
        if (operation.entity === 'settings') {
          record.snapshot.settings = appliedFingerprint;
        } else if (operation.entity === 'program') {
          if (appliedFingerprint) record.snapshot.programs[operation.entityId] = appliedFingerprint;
        } else if (appliedFingerprint) {
          record.snapshot.logs[operation.entityId] = appliedFingerprint;
        }
      } else if (operation.entity === 'settings') {
        record.snapshot.settings = null;
      } else if (operation.entity === 'program') {
        delete record.snapshot.programs[operation.entityId];
      } else if (operation.entity === 'log') {
        delete record.snapshot.logs[operation.entityId];
      }
      const currentIndex = record.outbox.findIndex(
        (candidate) =>
          candidate.entity === operation.entity &&
          candidate.entityId === operation.entityId &&
          candidate.version === sentVersion
      );
      if (currentIndex >= 0) {
        record.outbox.splice(currentIndex, 1);
        pushed += 1;
      }
      this.reconcileOutbox(this.store.getState());
      await this.persistActive();
      if (!isCurrent()) return { pushed, fatalError: null, validationError };
    }
    return { pushed, fatalError: null, validationError };
  }

  private async pushProgramAggregate(
    client: SyncCloudClient,
    userId: string,
    payload: ProgramPayload,
    isCurrent: () => boolean
  ): Promise<PushStep> {
    const deletedAt = new Date(this.now()).toISOString();
    const cancelled: PushStep = { ok: false, failure: { kind: 'cancelled' } };
    const failed = (error: CloudErrorLike | null): PushStep => ({
      ok: false,
      failure: this.failureFromCloudError(error),
    });

    const found = await client.findProgramByClientKey(userId, payload.program.client_key);
    if (!isCurrent()) return cancelled;
    if (found.error) return failed(found.error);

    let programId: string;
    if (found.data) {
      programId = found.data.id;
      const patch: SyncProgramUpdate = {
        client_key: payload.program.client_key,
        name: payload.program.name,
        position: payload.program.position,
        deleted_at: null,
      };
      const update = await client.updateProgram(programId, patch);
      if (!isCurrent()) return cancelled;
      if (update.error) return failed(update.error);
    } else {
      const inserted = await client.insertProgram(payload.program);
      if (!isCurrent()) return cancelled;
      if (inserted.error) return failed(inserted.error);
      if (!inserted.data?.id) return failed(null);
      programId = inserted.data.id;
    }

    const sessionsResult = await client.listProgramSessions(programId);
    if (!isCurrent()) return cancelled;
    if (sessionsResult.error) return failed(sessionsResult.error);
    const serverSessions = sessionsResult.data ?? [];
    const claimedSessions = new Set<string>();
    const usedSessions = new Set<string>();

    for (const session of payload.sessions) {
      const match = matchServerSession(serverSessions, session, claimedSessions);
      let serverSessionId: string;
      if (match) {
        serverSessionId = match.id;
        const patch: SyncSessionUpdate = {
          client_key: session.clientKey,
          name: session.name,
          position: session.position,
          deleted_at: null,
        };
        const update = await client.updateProgramSession(serverSessionId, patch);
        if (!isCurrent()) return cancelled;
        if (update.error) return failed(update.error);
      } else {
        const inserted = await client.insertProgramSession(toSessionInsert(programId, session));
        if (!isCurrent()) return cancelled;
        if (inserted.error) return failed(inserted.error);
        if (!inserted.data?.id) return failed(null);
        serverSessionId = inserted.data.id;
      }
      claimedSessions.add(serverSessionId);
      usedSessions.add(serverSessionId);

      const exercisesResult = await client.listProgramExercises(serverSessionId);
      if (!isCurrent()) return cancelled;
      if (exercisesResult.error) return failed(exercisesResult.error);
      const serverExercises = exercisesResult.data ?? [];
      const claimedExercises = new Set<string>();
      const usedExercises = new Set<string>();

      for (const exercise of session.exercises) {
        const matchExercise = matchServerExercise(serverExercises, exercise, claimedExercises);
        if (matchExercise) {
          const patch: SyncExerciseUpdate = {
            client_key: exercise.clientKey,
            exercise_id: exercise.exercise_id,
            sets: exercise.sets,
            reps: exercise.reps,
            rest: exercise.rest,
            position: exercise.position,
            deleted_at: null,
          };
          const update = await client.updateProgramExercise(matchExercise.id, patch);
          if (!isCurrent()) return cancelled;
          if (update.error) return failed(update.error);
          claimedExercises.add(matchExercise.id);
          usedExercises.add(matchExercise.id);
        } else {
          const inserted = await client.insertProgramExercise(
            toExerciseInsert(serverSessionId, exercise)
          );
          if (!isCurrent()) return cancelled;
          if (inserted.error) return failed(inserted.error);
          if (!inserted.data?.id) return failed(null);
          claimedExercises.add(inserted.data.id);
          usedExercises.add(inserted.data.id);
        }
      }

      for (const serverExercise of serverExercises) {
        if (serverExercise.deleted_at !== null || usedExercises.has(serverExercise.id)) continue;
        const update = await client.updateProgramExercise(serverExercise.id, {
          deleted_at: deletedAt,
        });
        if (!isCurrent()) return cancelled;
        if (update.error) return failed(update.error);
      }
    }

    for (const serverSession of serverSessions) {
      if (serverSession.deleted_at !== null || usedSessions.has(serverSession.id)) continue;
      const update = await client.updateProgramSession(serverSession.id, { deleted_at: deletedAt });
      if (!isCurrent()) return cancelled;
      if (update.error) return failed(update.error);
    }

    return { ok: true };
  }

  private async pullRemote(
    client: SyncCloudClient,
    userId: string,
    record: SyncUserState,
    isCurrent: () => boolean
  ): Promise<PullOutcome> {
    const since = record.lastPulledAt;
    const serverTimeResult = await client.getServerTime();
    if (!isCurrent()) return { pulled: 0, error: null };
    let serverTime: string | null = null;
    if (serverTimeResult.error) {
      if (!isMissingFunctionError(serverTimeResult.error)) {
        return { pulled: 0, error: createSyncError(serverTimeResult.error, this.now()) };
      }
    } else if (serverTimeResult.data) {
      serverTime = serverTimeResult.data;
    }

    const settingsResult = await client.pullUserSettings(userId, since);
    if (!isCurrent()) return { pulled: 0, error: null };
    if (settingsResult.error) {
      return { pulled: 0, error: createSyncError(settingsResult.error, this.now()) };
    }
    const programsResult = await client.pullPrograms(userId, since);
    if (!isCurrent()) return { pulled: 0, error: null };
    if (programsResult.error) {
      return { pulled: 0, error: createSyncError(programsResult.error, this.now()) };
    }
    const logsResult = await client.pullWorkoutLogs(userId, since);
    if (!isCurrent()) return { pulled: 0, error: null };
    if (logsResult.error) {
      return { pulled: 0, error: createSyncError(logsResult.error, this.now()) };
    }

    const serverPrograms = programsResult.data ?? [];
    const serverLogs = logsResult.data ?? [];

    let nextCursor = since;
    if (serverTime) {
      nextCursor = serverTime;
    } else {
      // Repli sans RPC serveur : curseur = max(updated_at) reçu moins 1 ms
      // (les lignes à la même milliseconde sont re-tirées, merge idempotent).
      // Si aucune ligne n'est revenue, le curseur reste inchangé (jamais
      // d'horloge cliente qui pourrait masquer une modification distante).
      const timestamps: string[] = [];
      if (settingsResult.data?.updated_at) timestamps.push(settingsResult.data.updated_at);
      for (const program of serverPrograms) timestamps.push(program.updated_at);
      for (const log of serverLogs) timestamps.push(log.updated_at);
      let maxMs = -1;
      for (const timestamp of timestamps) {
        const ms = parseIsoDateMs(timestamp);
        if (ms !== null && ms > maxMs) maxMs = ms;
      }
      if (maxMs >= 0) {
        nextCursor = new Date(Math.max(0, maxMs - 1)).toISOString();
      }
    }

    const merge = mergeRemoteSyncData(this.store.getState(), record, {
      settings: settingsResult.data,
      programs: serverPrograms,
      logs: serverLogs,
    });
    if (!merge.ok) {
      return { pulled: 0, error: createValidationSyncError(this.now()) };
    }
    if (merge.state !== this.store.getState()) {
      this.suppressCapture = true;
      try {
        this.store.setState(merge.state);
      } finally {
        this.suppressCapture = false;
      }
    }
    record.deferredProgramKeys = merge.deferredProgramKeys;
    if (merge.deferredProgramKeys.length === 0) {
      record.lastPulledAt = nextCursor;
    }
    record.snapshot = merge.snapshot;
    return { pulled: merge.pulled, error: null };
  }
}

/** Instance partagée par l'app, démarrée dans `app/_layout.tsx`. */
export const syncEngine = new SyncEngine();
