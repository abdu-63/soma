import { AppState as RNAppState } from 'react-native';

import { authService as defaultAuthService, type AuthService } from '@/auth';
import {
  defaultSyncCloudClient,
  type CloudErrorLike,
  type CloudProgramAggregateRow,
  type SyncCloudClient,
  type SyncWorkoutLogUpdate,
} from '@/cloud';
import {
  MAX_HISTORY,
  customProgramSchema,
  defaultAppState,
  defaultReminderSettings,
  reconcileProgramSelection,
  reconcileReminderTarget,
  type AppState,
  type CustomProgram,
  type Settings,
  type WorkoutLog,
} from '@/domain';
import { reconcileRemoteConsent, syncPendingConsentRecord } from '@/cloud/consentSync';
import { createStorageConsentGate, type ConsentGate } from '@/legal/consentStore';
import { stateStore, type StateStore } from '@/storage';
import { asyncStorageAdapter, type StorageAdapter } from '@/storage/adapter';

import {
  createConflictSyncError,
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
  convertServerReminders,
  convertServerSettings,
  convertServerWorkoutLog,
  fingerprintLog,
  fingerprintProgram,
  fingerprintSettings,
  normalizeEntityKey,
  parseIsoDateMs,
  sameReminderSettings,
} from './syncMapping';
import { mergeRemoteSyncData } from './syncMerge';
import { reconcileProgramAggregate, type ProgramReconcilePlan } from './syncProgramReconcile';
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
  TOMBSTONE_RETENTION_DAYS,
  TOMBSTONE_RETENTION_MS,
  type SyncBases,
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
const MAX_CAS_ATTEMPTS = 4;

export interface SyncEngineOptions {
  client?: SyncCloudClient | null;
  storage?: StorageAdapter;
  store?: StateStore;
  auth?: AuthService;
  now?: () => number;
  debounceMs?: number;
  backoffMs?: readonly number[];
  /** Porte de consentement P1.5 : sans accord valide, aucun cycle réseau n'est lancé. */
  consent?: ConsentGate;
}

type OpOutcome =
  | {
      status: 'ok';
      conflicts: number;
      /** true = ne pas retirer l'opération (séance active, réessai après la séance). */
      deferred?: boolean;
      /**
       * Empreinte locale poussée (à poser comme snapshot) ; `undefined` signifie
       * que le handler a déjà posé snapshot/base/local (serveur gagnant, tombstone).
       */
      localFingerprint?: string | null;
    }
  | { status: 'validation'; error: SyncErrorInfo }
  | { status: 'fatal'; error: SyncErrorInfo }
  | { status: 'cancelled' };

interface PushOutcome {
  pushed: number;
  conflicts: number;
  deferred: boolean;
  fatalError: SyncErrorInfo | null;
  validationError: SyncErrorInfo | null;
}

interface PullOutcome {
  pulled: number;
  conflicts: number;
  error: SyncErrorInfo | null;
}

function emptyBases(): SyncBases {
  return {
    settings: null,
    programs: {},
    logs: {},
    syncedPrograms: {},
    syncedLogs: {},
  };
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
    a.lastCycle.conflicts === b.lastCycle.conflicts &&
    a.counters.pushed === b.counters.pushed &&
    a.counters.pulled === b.counters.pulled &&
    a.counters.conflicts === b.counters.conflicts &&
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
    settingsRemindersSupported: true,
    bases: emptyBases(),
    outbox: [],
    operationCounter: 0,
    lastError: null,
    lastSyncedAt: null,
    lastAttemptAt: null,
    attempts: 0,
    retryAt: null,
    counters: { pushed: 0, pulled: 0, conflicts: 0 },
    deferredProgramKeys: [],
  };
}

function operationKey(entity: SyncOperation['entity'], entityId: string): string {
  return `${entity}:${entityId}`;
}

function findLogInState(state: AppState, key: string): WorkoutLog | null {
  return state.history.find((log) => normalizeEntityKey(log.id) === key) ?? null;
}

function findProgramInState(state: AppState, key: string): CustomProgram | null {
  return state.programs.find((program) => normalizeEntityKey(program.id) === key) ?? null;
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

function isUniqueViolation(error: CloudErrorLike | null | undefined): boolean {
  if (!error) return false;
  const code = (error.code ?? '').toLowerCase();
  const message = (error.message ?? '').toLowerCase();
  return code === '23505' || message.includes('duplicate key');
}

function isLimitViolation(error: CloudErrorLike | null | undefined): boolean {
  if (!error) return false;
  const code = (error.code ?? '').toLowerCase();
  const message = (error.message ?? '').toLowerCase();
  return (
    code === '23514' ||
    message.includes('check constraint') ||
    message.includes('maximum') ||
    message.includes('limite')
  );
}

function sortHistory(logs: readonly WorkoutLog[]): WorkoutLog[] {
  return logs
    .slice()
    .sort((a, b) => {
      if (b.finishedAt !== a.finishedAt) return b.finishedAt - a.finishedAt;
      if (b.startedAt !== a.startedAt) return b.startedAt - a.startedAt;
      return a.id.localeCompare(b.id);
    })
    .slice(0, MAX_HISTORY);
}

function sameSettings(a: Settings, b: Settings): boolean {
  return a.theme === b.theme && a.sound === b.sound;
}

/**
 * Moteur de synchronisation offline-first P1.4a/P1.4b :
 * - détecte les changements locaux par diff d'empreintes et alimente une
 *   outbox persistée par utilisateur (avec horodatage local de mutation) ;
 * - pousse avec CAS (`revision` de base) et arbitre les conflits de façon
 *   déterministe (tombstone distant prioritaire, sinon horodatage local vs
 *   serveur, égalité = serveur ; enfants de programme fusionnés finement) ;
 * - tire les lignes modifiées depuis le curseur serveur, applique les
 *   tombstones et purge les tombstones anciens (serveur + reprise complète) ;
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
  private readonly consent: ConsentGate;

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
  private lastCycle: SyncCounters = { pushed: 0, pulled: 0, conflicts: 0 };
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
    this.consent = options.consent ?? createStorageConsentGate(this.storage);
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

  /**
   * Applique un effacement local (Progrès → Effacer mes données) sans générer
   * d'opération de synchronisation ni toucher au serveur : la capture est
   * suspendue pendant l'action, puis l'outbox est vidée et le snapshot/les bases
   * sont re-basés sur le nouvel état. `lastPulledAt` est remis à null pour qu'un
   * pull complet puisse restituer les données du compte au prochain cycle.
   */
  async runLocalOnlyReset(action: () => Promise<void> | void): Promise<void> {
    await this.persistQueue;
    this.cancelTimers();
    this.queuedReason = null;
    this.suppressCapture = true;
    try {
      await action();
    } finally {
      this.suppressCapture = false;
    }
    const record = this.activeState;
    if (!this.activeUserId || !record) {
      this.emit();
      return;
    }
    const state = this.store.getState();
    const model = buildLocalSyncModel(state, {
      remindersSupported: record.settingsRemindersSupported,
    });
    record.snapshot = {
      settings: model.settingsFingerprint,
      programs: { ...model.programs },
      logs: { ...model.logs },
    };
    record.bases = emptyBases();
    record.outbox = [];
    record.lastPulledAt = null;
    record.deferredProgramKeys = [];
    record.lastError = null;
    record.status = 'idle';
    record.attempts = 0;
    record.retryAt = null;
    this.lastRunReason = null;
    await this.persistActive();
    this.emit();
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

  private isOperationDeferred(record: SyncUserState, operation: SyncOperation): boolean {
    return (
      operation.entity === 'program' && record.deferredProgramKeys.includes(operation.entityId)
    );
  }

  private requestSync(delayMs: number, reason: SyncRunReason): void {
    if (!this.client || !this.activeUserId || !this.activeState) return;
    if (this.activeState.lastError?.kind === 'validation' && reason !== 'manual') {
      // Entité bloquée en validation/conflit : réessai manuel uniquement.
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
    this.lastCycle = { pushed: 0, pulled: 0, conflicts: 0 };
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
    const model = buildLocalSyncModel(state, {
      remindersSupported: record.settingsRemindersSupported,
    });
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
      await syncPendingConsentRecord(client, userId, this.storage);
      if (generation !== this.activationGeneration) return false;
      const remoteConsent = await reconcileRemoteConsent(client, userId, this.storage, this.now());
      if (generation !== this.activationGeneration) return false;
      if (remoteConsent === 'revoked') {
        if (this.activeUserId) this.deactivate();
        try {
          await this.auth.clearLocalSession();
        } catch {
          // La session locale sera considérée comme absente au prochain démarrage.
        }
        return false;
      }
      const consentGranted = await this.consent.hasConsent(userId).catch(() => false);
      if (generation !== this.activationGeneration) return false;
      if (!consentGranted) {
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
      this.lastCycle = { pushed: 0, pulled: 0, conflicts: 0 };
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
    // Fin de séance active : rejoue immédiatement le pull/les changements différés.
    this.requestSync(deferredReady ? 0 : this.debounceMs, 'change');
  }

  /**
   * Recalcule l'outbox à partir du diff snapshot ↔ état local : chaque entité
   * modifiée/supprimée localement devient une opération dirty (une seule par
   * entité, avec un numéro de version incrémenté à chaque changement).
   */
  private reconcileOutbox(state: AppState): boolean {
    const record = this.activeState;
    if (!record) return false;
    const model = buildLocalSyncModel(state, {
      remindersSupported: record.settingsRemindersSupported,
    });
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

  /** Applique une mutation interne (pull/conflit) sans la capturer comme changement local. */
  private applyInternalState(mutator: (current: AppState) => AppState): void {
    const current = this.store.getState();
    const next = mutator(current);
    if (next === current) return;
    this.suppressCapture = true;
    try {
      this.store.setState(next);
    } finally {
      this.suppressCapture = false;
    }
  }

  private pruneObsoleteLocalEntries(record: SyncUserState, state: AppState): void {
    const model = buildLocalSyncModel(state, {
      remindersSupported: record.settingsRemindersSupported,
    });
    for (const key of Object.keys(record.snapshot.programs)) {
      if (
        !(key in model.programs) &&
        !record.outbox.some((op) => operationKey(op.entity, op.entityId) === `program:${key}`)
      ) {
        delete record.snapshot.programs[key];
        delete record.bases.programs[key];
        delete record.bases.syncedPrograms[key];
      }
    }
    for (const key of Object.keys(record.bases.programs)) {
      if (
        !(key in model.programs) &&
        !record.outbox.some((op) => operationKey(op.entity, op.entityId) === `program:${key}`)
      ) {
        delete record.bases.programs[key];
      }
    }
    for (const key of Object.keys(record.bases.syncedPrograms)) {
      if (
        !(key in model.programs) &&
        !record.outbox.some((op) => operationKey(op.entity, op.entityId) === `program:${key}`)
      ) {
        delete record.bases.syncedPrograms[key];
      }
    }
    for (const key of Object.keys(record.snapshot.logs)) {
      if (
        !(key in model.logs) &&
        !record.outbox.some((op) => operationKey(op.entity, op.entityId) === `log:${key}`)
      ) {
        delete record.snapshot.logs[key];
        delete record.bases.logs[key];
        delete record.bases.syncedLogs[key];
      }
    }
    for (const key of Object.keys(record.bases.logs)) {
      if (
        !(key in model.logs) &&
        !record.outbox.some((op) => operationKey(op.entity, op.entityId) === `log:${key}`)
      ) {
        delete record.bases.logs[key];
      }
    }
    for (const key of Object.keys(record.bases.syncedLogs)) {
      if (
        !(key in model.logs) &&
        !record.outbox.some((op) => operationKey(op.entity, op.entityId) === `log:${key}`)
      ) {
        delete record.bases.syncedLogs[key];
      }
    }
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
    let conflicts = 0;
    try {
      const sessionResult = await client.auth.getSession();
      if (!isCurrent()) return this.cancelledResult();
      if (sessionResult.error) {
        return this.finishFailure(
          record,
          createSyncError(sessionResult.error, this.now()),
          isCurrent,
          { pushed, pulled, conflicts }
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
      await syncPendingConsentRecord(client, userId, this.storage);
      if (!isCurrent()) return this.cancelledResult();
      const remoteConsent = await reconcileRemoteConsent(client, userId, this.storage, this.now());
      if (!isCurrent()) return this.cancelledResult();
      if (remoteConsent === 'revoked') {
        this.syncing = false;
        this.emit();
        try {
          await this.auth.clearLocalSession();
        } catch {
          // La session locale sera considérée comme absente au prochain démarrage.
        }
        return { ok: false, reason: 'consent', error: SYNC_ERROR_MESSAGES.consentRevoked };
      }
      const consentGranted = await this.consent.hasConsent(userId).catch(() => false);
      if (!isCurrent()) return this.cancelledResult();
      if (!consentGranted) {
        this.syncing = false;
        this.emit();
        return { ok: false, reason: 'consent', error: SYNC_ERROR_MESSAGES.consent };
      }

      if (this.reconcileOutbox(this.store.getState())) {
        await this.persistActive();
        if (!isCurrent()) return this.cancelledResult();
      }

      const pushOutcome = await this.pushOutbox(client, userId, record, isCurrent);
      if (!isCurrent()) return this.cancelledResult();
      pushed = pushOutcome.pushed;
      conflicts = pushOutcome.conflicts;
      if (pushOutcome.fatalError) {
        return this.finishFailure(record, pushOutcome.fatalError, isCurrent, {
          pushed,
          pulled,
          conflicts,
        });
      }

      const pullOutcome = await this.pullRemote(client, userId, record, isCurrent);
      if (!isCurrent()) return this.cancelledResult();
      pulled = pullOutcome.pulled;
      conflicts += pullOutcome.conflicts;
      if (pullOutcome.error) {
        return this.finishFailure(record, pullOutcome.error, isCurrent, {
          pushed,
          pulled,
          conflicts,
        });
      }

      if (pushOutcome.validationError) {
        return this.finishFailure(record, pushOutcome.validationError, isCurrent, {
          pushed,
          pulled,
          conflicts,
        });
      }

      this.reconcileOutbox(this.store.getState());
      this.pruneObsoleteLocalEntries(record, this.store.getState());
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
        conflicts: record.counters.conflicts + conflicts,
      };
      this.lastCycle = { pushed, pulled, conflicts };
      this.syncing = false;
      await this.persistActive();
      if (!isCurrent()) return this.cancelledResult();
      this.emit();
      const hasActionable = record.outbox.some(
        (operation) => !this.isOperationDeferred(record, operation)
      );
      if (hasActionable) {
        this.requestSync(0, 'followup');
      }
      return { ok: true, pushed, pulled, conflicts };
    } catch (error) {
      if (!isCurrent()) return this.cancelledResult();
      return this.finishFailure(record, createSyncError(error, this.now()), isCurrent, {
        pushed,
        pulled,
        conflicts,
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
    counts: { pushed: number; pulled: number; conflicts: number }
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
      conflicts: record.counters.conflicts + counts.conflicts,
    };
    this.lastCycle = {
      pushed: counts.pushed,
      pulled: counts.pulled,
      conflicts: counts.conflicts,
    };
    this.syncing = false;
    await this.persistActive();
    this.emit();
    if (!validation) {
      this.scheduleRetry(delay);
    }
    return { ok: false, reason: 'error', error: error.message, errorKind: error.kind };
  }

  private failureFromCloudError(error: CloudErrorLike | null): OpOutcome {
    const info = createSyncError(error, this.now());
    if (info.kind === 'validation') return { status: 'validation', error: info };
    return { status: 'fatal', error: info };
  }

  private async pushOutbox(
    client: SyncCloudClient,
    userId: string,
    record: SyncUserState,
    isCurrent: () => boolean
  ): Promise<PushOutcome> {
    let pushed = 0;
    let conflicts = 0;
    let deferred = false;
    let validationError: SyncErrorInfo | null = null;
    const initialKeys = record.outbox.map((operation) =>
      operationKey(operation.entity, operation.entityId)
    );

    for (const key of initialKeys) {
      if (!isCurrent()) {
        return { pushed, conflicts, deferred, fatalError: null, validationError };
      }
      this.reconcileOutbox(this.store.getState());
      const index = record.outbox.findIndex(
        (operation) => operationKey(operation.entity, operation.entityId) === key
      );
      if (index < 0) continue;
      const operation = record.outbox[index];
      if (!operation) continue;
      const sentVersion = operation.version;

      let outcome: OpOutcome;
      if (operation.entity === 'settings') {
        if (operation.kind === 'delete') {
          outcome = { status: 'ok', conflicts: 0, localFingerprint: null };
        } else {
          outcome = await this.pushSettingsOperation(client, userId, record, operation, isCurrent);
        }
      } else if (operation.entity === 'program') {
        if (operation.kind === 'delete') {
          outcome = await this.pushProgramDelete(client, userId, record, operation, isCurrent);
        } else {
          outcome = await this.pushProgramOperation(client, userId, record, operation, isCurrent);
        }
      } else if (operation.kind === 'delete') {
        outcome = await this.pushLogDelete(client, userId, record, operation, isCurrent);
      } else {
        outcome = await this.pushLogUpsert(client, userId, record, operation, isCurrent);
      }

      if (!isCurrent()) {
        return { pushed, conflicts, deferred, fatalError: null, validationError };
      }
      if (outcome.status === 'cancelled') {
        return { pushed, conflicts, deferred, fatalError: null, validationError };
      }
      if (outcome.status === 'validation') {
        validationError =
          validationError ??
          withSyncErrorEntity(outcome.error, operation.entity, operation.entityId);
        continue;
      }
      if (outcome.status === 'fatal') {
        return {
          pushed,
          conflicts,
          deferred,
          fatalError: outcome.error,
          validationError,
        };
      }

      conflicts += outcome.conflicts;
      if (outcome.deferred) {
        deferred = true;
        if (
          operation.entity === 'program' &&
          !record.deferredProgramKeys.includes(operation.entityId)
        ) {
          record.deferredProgramKeys = [...record.deferredProgramKeys, operation.entityId].sort();
        }
        await this.persistActive();
        continue;
      }

      if (operation.entity === 'settings') {
        if (outcome.localFingerprint !== undefined) {
          record.snapshot.settings = outcome.localFingerprint;
        }
      } else if (operation.entity === 'program') {
        if (operation.kind === 'delete') {
          delete record.snapshot.programs[operation.entityId];
          delete record.bases.programs[operation.entityId];
        } else if (outcome.localFingerprint !== undefined) {
          if (outcome.localFingerprint === null) {
            delete record.snapshot.programs[operation.entityId];
          } else {
            record.snapshot.programs[operation.entityId] = outcome.localFingerprint;
          }
        }
      } else if (operation.kind === 'delete') {
        delete record.snapshot.logs[operation.entityId];
        delete record.bases.logs[operation.entityId];
      } else if (outcome.localFingerprint !== undefined) {
        if (outcome.localFingerprint === null) {
          delete record.snapshot.logs[operation.entityId];
        } else {
          record.snapshot.logs[operation.entityId] = outcome.localFingerprint;
        }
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
      if (!isCurrent()) {
        return { pushed, conflicts, deferred, fatalError: null, validationError };
      }
    }
    return { pushed, conflicts, deferred, fatalError: null, validationError };
  }

  private async pushSettingsOperation(
    client: SyncCloudClient,
    userId: string,
    record: SyncUserState,
    operation: SyncOperation,
    isCurrent: () => boolean
  ): Promise<OpOutcome> {
    const now = this.now();
    const state = this.store.getState();
    const settings = state.settings;
    const reminders = state.reminders;
    const row = buildSettingsRow(userId, settings, reminders);
    const localSupportsReminders = record.settingsRemindersSupported !== false;
    const appliedFingerprint = fingerprintSettings(
      settings,
      localSupportsReminders ? reminders : null
    );
    let conflicts = 0;

    for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt += 1) {
      const base = record.bases.settings;
      const result = await client.pushUserSettings(row, base?.revision ?? null);
      if (!isCurrent()) return { status: 'cancelled' };
      if (result.error) {
        if (isUniqueViolation(result.error)) {
          record.bases.settings = null;
          continue;
        }
        return this.failureFromCloudError(result.error);
      }
      if (result.data?.updated) {
        const serverSupportsReminders = result.data.remindersSupported !== false;
        record.settingsRemindersSupported = serverSupportsReminders;
        record.bases.settings = {
          revision: result.data.revision ?? (base?.revision ?? 0) + 1,
          updatedAt: result.data.updated_at ?? new Date(now).toISOString(),
        };
        return {
          status: 'ok',
          conflicts,
          localFingerprint: fingerprintSettings(
            settings,
            serverSupportsReminders ? reminders : null
          ),
        };
      }

      const serverResult = await client.pullUserSettings(userId, null);
      if (!isCurrent()) return { status: 'cancelled' };
      if (serverResult.error) return this.failureFromCloudError(serverResult.error);
      const serverRow = serverResult.data;
      if (!serverRow) {
        record.bases.settings = null;
        continue;
      }
      const serverSupportsReminders = serverRow.remindersSupported !== false;
      record.settingsRemindersSupported = serverSupportsReminders;
      if (serverRow.deleted_at !== null) {
        conflicts += 1;
        const fallback = defaultAppState().settings;
        const fallbackReminders = defaultReminderSettings();
        const currentState = this.store.getState();
        if (
          fingerprintSettings(
            currentState.settings,
            localSupportsReminders ? currentState.reminders : null
          ) === appliedFingerprint
        ) {
          this.applyInternalState((current) => {
            const nextReminders = serverSupportsReminders
              ? reconcileReminderTarget(fallbackReminders, current.programs)
              : current.reminders;
            if (
              sameSettings(current.settings, fallback) &&
              sameReminderSettings(current.reminders, nextReminders)
            ) {
              return current;
            }
            return { ...current, settings: fallback, reminders: nextReminders };
          });
        }
        record.snapshot.settings = fingerprintSettings(
          fallback,
          serverSupportsReminders ? fallbackReminders : null
        );
        record.bases.settings = null;
        return { status: 'ok', conflicts };
      }
      const serverSettings = convertServerSettings(serverRow);
      if (!serverSettings) return { status: 'validation', error: createValidationSyncError(now) };
      const serverReminders = serverSupportsReminders
        ? reconcileReminderTarget(convertServerReminders(serverRow), this.store.getState().programs)
        : reminders;
      const serverBase = { revision: serverRow.revision, updatedAt: serverRow.updated_at };
      const sameSettingsAndReminders =
        sameSettings(settings, serverSettings) &&
        (!serverSupportsReminders || sameReminderSettings(reminders, serverReminders));
      if (sameSettingsAndReminders) {
        record.bases.settings = serverBase;
        record.snapshot.settings = fingerprintSettings(
          serverSettings,
          serverSupportsReminders ? serverReminders : null
        );
        return { status: 'ok', conflicts };
      }

      let localWins: boolean;
      if (base === null) {
        // Première synchro / adoption : le local est autoritaire.
        localWins = true;
      } else {
        const serverMs = parseIsoDateMs(serverRow.updated_at) ?? -Infinity;
        localWins = operation.updatedAt > serverMs;
      }
      if (localWins) {
        if (base !== null) conflicts += 1;
        record.bases.settings = serverBase;
        continue;
      }

      conflicts += 1;
      const currentState = this.store.getState();
      if (
        fingerprintSettings(
          currentState.settings,
          localSupportsReminders ? currentState.reminders : null
        ) === appliedFingerprint
      ) {
        this.applyInternalState((current) => {
          const nextReminders = serverSupportsReminders
            ? reconcileReminderTarget(serverReminders, current.programs)
            : current.reminders;
          if (
            sameSettings(current.settings, serverSettings) &&
            sameReminderSettings(current.reminders, nextReminders)
          ) {
            return current;
          }
          return { ...current, settings: serverSettings, reminders: nextReminders };
        });
      }
      record.snapshot.settings = fingerprintSettings(
        serverSettings,
        serverSupportsReminders ? serverReminders : null
      );
      record.bases.settings = serverBase;
      return { status: 'ok', conflicts };
    }
    return {
      status: 'validation',
      error: createConflictSyncError(now, 'settings', 'settings'),
    };
  }

  private async pushLogUpsert(
    client: SyncCloudClient,
    userId: string,
    record: SyncUserState,
    operation: SyncOperation,
    isCurrent: () => boolean
  ): Promise<OpOutcome> {
    const now = this.now();
    const log = findLogInState(this.store.getState(), operation.entityId);
    if (!log) {
      return { status: 'ok', conflicts: 0, localFingerprint: null };
    }
    const rowResult = buildWorkoutLogInsert(userId, log);
    if (!rowResult.ok) {
      return { status: 'validation', error: createValidationSyncError(now) };
    }
    const row = rowResult.value;
    const appliedFingerprint = fingerprintLog(log);
    const key = operation.entityId;
    let conflicts = 0;

    for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt += 1) {
      const base = record.bases.logs[key];
      const findResult = await client.findWorkoutLogByClientKey(userId, row.client_key);
      if (!isCurrent()) return { status: 'cancelled' };
      if (findResult.error) return this.failureFromCloudError(findResult.error);
      const ref = findResult.data;

      if (!ref) {
        if (base !== undefined || record.bases.syncedLogs[key] === true) {
          // Ligne déjà synchronisée puis supprimée (tombstone éventuellement purgé) :
          // la suppression distante gagne, le local n'est pas recréé.
          conflicts += 1;
          this.applyInternalState((current) => ({
            ...current,
            history: current.history.filter((item) => normalizeEntityKey(item.id) !== key),
          }));
          delete record.snapshot.logs[key];
          delete record.bases.logs[key];
          delete record.bases.syncedLogs[key];
          return { status: 'ok', conflicts };
        }
        const inserted = await client.insertWorkoutLog(row);
        if (!isCurrent()) return { status: 'cancelled' };
        if (inserted.error) {
          if (isUniqueViolation(inserted.error)) {
            conflicts += 1;
            continue;
          }
          return this.failureFromCloudError(inserted.error);
        }
        if (!inserted.data?.id) return this.failureFromCloudError(null);
        delete record.bases.logs[key];
        record.bases.syncedLogs[key] = true;
        return { status: 'ok', conflicts, localFingerprint: appliedFingerprint };
      }

      if (ref.deleted_at !== null) {
        conflicts += 1;
        this.applyInternalState((current) => ({
          ...current,
          history: current.history.filter((item) => normalizeEntityKey(item.id) !== key),
        }));
        delete record.snapshot.logs[key];
        delete record.bases.logs[key];
        delete record.bases.syncedLogs[key];
        return { status: 'ok', conflicts };
      }

      const baseMatches = base !== undefined && base.revision === ref.revision;
      if (baseMatches && base) {
        const update = await client.updateWorkoutLog(
          ref.id,
          workoutLogUpdateFromInsert(row),
          base.revision
        );
        if (!isCurrent()) return { status: 'cancelled' };
        if (update.error) return this.failureFromCloudError(update.error);
        if (!update.data?.updated) {
          conflicts += 1;
          continue;
        }
        record.bases.logs[key] = {
          revision: update.data.revision ?? base.revision + 1,
          updatedAt: update.data.updated_at ?? ref.updated_at,
        };
        record.bases.syncedLogs[key] = true;
        return { status: 'ok', conflicts, localFingerprint: appliedFingerprint };
      }

      if (base === undefined) {
        const update = await client.updateWorkoutLog(
          ref.id,
          workoutLogUpdateFromInsert(row),
          ref.revision
        );
        if (!isCurrent()) return { status: 'cancelled' };
        if (update.error) {
          if (isUniqueViolation(update.error)) {
            conflicts += 1;
            continue;
          }
          return this.failureFromCloudError(update.error);
        }
        if (!update.data?.updated) {
          conflicts += 1;
          continue;
        }
        record.bases.logs[key] = {
          revision: update.data.revision ?? ref.revision + 1,
          updatedAt: update.data.updated_at ?? ref.updated_at,
        };
        record.bases.syncedLogs[key] = true;
        return { status: 'ok', conflicts, localFingerprint: appliedFingerprint };
      }

      const serverResult = await client.getWorkoutLogByClientKey(userId, row.client_key);
      if (!isCurrent()) return { status: 'cancelled' };
      if (serverResult.error) return this.failureFromCloudError(serverResult.error);
      const serverRow = serverResult.data;
      if (!serverRow) continue;
      if (serverRow.deleted_at !== null) {
        conflicts += 1;
        this.applyInternalState((current) => ({
          ...current,
          history: current.history.filter((item) => normalizeEntityKey(item.id) !== key),
        }));
        delete record.snapshot.logs[key];
        delete record.bases.logs[key];
        delete record.bases.syncedLogs[key];
        return { status: 'ok', conflicts };
      }
      const serverMs = parseIsoDateMs(serverRow.updated_at) ?? -Infinity;
      if (operation.updatedAt > serverMs) {
        conflicts += 1;
        record.bases.logs[key] = {
          revision: serverRow.revision,
          updatedAt: serverRow.updated_at,
        };
        continue;
      }
      const converted = convertServerWorkoutLog(serverRow);
      if (!converted) return { status: 'validation', error: createValidationSyncError(now) };
      conflicts += 1;
      if (
        fingerprintLog(
          this.store.getState().history.find((item) => normalizeEntityKey(item.id) === key) ?? log
        ) === appliedFingerprint
      ) {
        this.applyInternalState((current) => ({
          ...current,
          history: sortHistory([
            ...current.history.filter((item) => normalizeEntityKey(item.id) !== key),
            converted,
          ]),
        }));
      }
      record.snapshot.logs[key] = fingerprintLog(converted);
      record.bases.logs[key] = {
        revision: serverRow.revision,
        updatedAt: serverRow.updated_at,
      };
      record.bases.syncedLogs[key] = true;
      return { status: 'ok', conflicts };
    }
    return { status: 'validation', error: createConflictSyncError(now, 'log', operation.entityId) };
  }

  private async pushLogDelete(
    client: SyncCloudClient,
    userId: string,
    record: SyncUserState,
    operation: SyncOperation,
    isCurrent: () => boolean
  ): Promise<OpOutcome> {
    const now = this.now();
    const key = operation.entityId;
    let conflicts = 0;
    for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt += 1) {
      const findResult = await client.findWorkoutLogByClientKey(userId, operation.entityId);
      if (!isCurrent()) return { status: 'cancelled' };
      if (findResult.error) return this.failureFromCloudError(findResult.error);
      const ref = findResult.data;
      if (!ref || ref.deleted_at !== null) {
        delete record.snapshot.logs[key];
        delete record.bases.logs[key];
        delete record.bases.syncedLogs[key];
        return { status: 'ok', conflicts };
      }
      const base = record.bases.logs[key];
      if (base && base.revision !== ref.revision) conflicts += 1;
      const deletedAt = new Date(this.now()).toISOString();
      const update = await client.updateWorkoutLog(ref.id, { deleted_at: deletedAt }, ref.revision);
      if (!isCurrent()) return { status: 'cancelled' };
      if (update.error) return this.failureFromCloudError(update.error);
      if (!update.data?.updated) {
        conflicts += 1;
        continue;
      }
      delete record.snapshot.logs[key];
      delete record.bases.logs[key];
      delete record.bases.syncedLogs[key];
      return { status: 'ok', conflicts };
    }
    return { status: 'validation', error: createConflictSyncError(now, 'log', operation.entityId) };
  }

  private async pushProgramDelete(
    client: SyncCloudClient,
    userId: string,
    record: SyncUserState,
    operation: SyncOperation,
    isCurrent: () => boolean
  ): Promise<OpOutcome> {
    const now = this.now();
    const state = this.store.getState();
    const activeOnProgram =
      state.active !== null && normalizeEntityKey(state.active.programId) === operation.entityId;
    if (activeOnProgram) {
      return { status: 'ok', conflicts: 0, deferred: true };
    }
    let conflicts = 0;
    for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt += 1) {
      const findResult = await client.findProgramByClientKey(userId, operation.entityId);
      if (!isCurrent()) return { status: 'cancelled' };
      if (findResult.error) return this.failureFromCloudError(findResult.error);
      const ref = findResult.data;
      if (!ref || ref.deleted_at !== null) {
        delete record.snapshot.programs[operation.entityId];
        delete record.bases.programs[operation.entityId];
        delete record.bases.syncedPrograms[operation.entityId];
        return { status: 'ok', conflicts };
      }
      const base = record.bases.programs[operation.entityId];
      if (base && base.revision !== ref.revision) conflicts += 1;
      const deletedAt = new Date(this.now()).toISOString();
      const update = await client.updateProgram(ref.id, { deleted_at: deletedAt }, ref.revision);
      if (!isCurrent()) return { status: 'cancelled' };
      if (update.error) return this.failureFromCloudError(update.error);
      if (!update.data?.updated) {
        conflicts += 1;
        continue;
      }
      delete record.snapshot.programs[operation.entityId];
      delete record.bases.programs[operation.entityId];
      delete record.bases.syncedPrograms[operation.entityId];
      return { status: 'ok', conflicts };
    }
    return {
      status: 'validation',
      error: createConflictSyncError(now, 'program', operation.entityId),
    };
  }

  private applyCanonicalProgram(
    plan: ProgramReconcilePlan,
    record: SyncUserState,
    server: CloudProgramAggregateRow,
    sentFingerprint: string,
    key: string
  ): OpOutcome {
    const currentProgram = findProgramInState(this.store.getState(), key);
    const currentFingerprint = currentProgram ? fingerprintProgram(currentProgram) : null;
    const candidate: CustomProgram = {
      id: plan.canonical.clientKey,
      name: plan.canonical.name,
      sessions: plan.canonical.sessions.map((session) => ({
        id: session.clientKey,
        name: session.name,
        exercises: session.exercises.map((exercise) => ({
          id: exercise.clientKey,
          exerciseId: exercise.exercise_id,
          sets: exercise.sets,
          reps: exercise.reps,
          rest: exercise.rest,
        })),
      })),
      createdAt: currentProgram?.createdAt ?? parseIsoDateMs(server.created_at) ?? 0,
      updatedAt: currentProgram?.updatedAt ?? Math.max(0, parseIsoDateMs(server.updated_at) ?? 0),
    };
    const parsed = customProgramSchema.safeParse(candidate);
    if (!parsed.success) {
      return {
        status: 'validation',
        error: createConflictSyncError(this.now(), 'program', key),
      };
    }
    const canonical = parsed.data;
    const canonicalFingerprint = fingerprintProgram(canonical);
    if (currentFingerprint === sentFingerprint) {
      const active = this.store.getState().active;
      this.applyInternalState((current) => {
        const programs = current.programs.slice();
        const index = programs.findIndex((program) => normalizeEntityKey(program.id) === key);
        if (index >= 0) programs[index] = canonical;
        else programs.push(canonical);
        let selectedProgramId = current.selectedProgramId;
        let selectedProgramSessionId = current.selectedProgramSessionId;
        if (!active) {
          const selection = reconcileProgramSelection(
            programs,
            selectedProgramId,
            selectedProgramSessionId
          );
          selectedProgramId = selection.selectedProgramId;
          selectedProgramSessionId = selection.selectedProgramSessionId;
        }
        return {
          ...current,
          programs,
          selectedProgramId,
          selectedProgramSessionId,
        };
      });
      record.snapshot.programs[key] = canonicalFingerprint;
    } else {
      // Une modification locale plus récente est arrivée pendant le push :
      // le snapshot reste la version poussée, la nouvelle reste dirty.
      record.snapshot.programs[key] = canonicalFingerprint;
    }
    delete record.bases.programs[key];
    record.bases.syncedPrograms[key] = true;
    return {
      status: 'ok',
      conflicts: plan.conflicts,
      localFingerprint: undefined,
    };
  }

  private removeLocalProgram(key: string, record: SyncUserState): void {
    this.applyInternalState((state) => {
      const programs = state.programs.filter(
        (candidate) => normalizeEntityKey(candidate.id) !== key
      );
      const selection = reconcileProgramSelection(
        programs,
        state.selectedProgramId,
        state.selectedProgramSessionId
      );
      return {
        ...state,
        programs,
        selectedProgramId: selection.selectedProgramId,
        selectedProgramSessionId: selection.selectedProgramSessionId,
      };
    });
    delete record.snapshot.programs[key];
    delete record.bases.programs[key];
    delete record.bases.syncedPrograms[key];
  }

  private async pushProgramOperation(
    client: SyncCloudClient,
    userId: string,
    record: SyncUserState,
    operation: SyncOperation,
    isCurrent: () => boolean
  ): Promise<OpOutcome> {
    const now = this.now();
    const key = operation.entityId;
    let conflicts = 0;

    for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt += 1) {
      const state = this.store.getState();
      const programIndex = state.programs.findIndex(
        (candidate) => normalizeEntityKey(candidate.id) === key
      );
      const program = programIndex >= 0 ? state.programs[programIndex] : undefined;
      if (!program) {
        return { status: 'ok', conflicts: 0, localFingerprint: null };
      }
      const payloadResult = buildProgramPayload(userId, program, programIndex);
      if (!payloadResult.ok) {
        return { status: 'validation', error: createValidationSyncError(now) };
      }
      const payload = payloadResult.value;
      const appliedFingerprint = payload.fingerprint;
      const active = state.active;
      const activeOnProgram = active !== null && normalizeEntityKey(active.programId) === key;
      const activeSessionKey = activeOnProgram ? normalizeEntityKey(active.session) : null;

      const aggregateResult = await client.getProgramAggregateByClientKey(
        userId,
        payload.program.client_key
      );
      if (!isCurrent()) return { status: 'cancelled' };
      if (aggregateResult.error) return this.failureFromCloudError(aggregateResult.error);
      const server = aggregateResult.data;

      if (!server) {
        const wasSynced =
          record.bases.programs[key] !== undefined || record.bases.syncedPrograms[key] === true;
        if (wasSynced) {
          // Programme déjà synchronisé puis supprimé (tombstone éventuellement purgé).
          if (activeOnProgram) {
            return { status: 'ok', conflicts: 0, deferred: true };
          }
          conflicts += 1;
          this.removeLocalProgram(key, record);
          return { status: 'ok', conflicts };
        }
        const inserted = await client.insertProgram(payload.program);
        if (!isCurrent()) return { status: 'cancelled' };
        if (inserted.error) {
          if (isUniqueViolation(inserted.error)) {
            conflicts += 1;
            continue;
          }
          if (isLimitViolation(inserted.error)) {
            return {
              status: 'validation',
              error: createConflictSyncError(now, 'program', key),
            };
          }
          return this.failureFromCloudError(inserted.error);
        }
        if (!inserted.data?.id) return this.failureFromCloudError(null);
        continue;
      }

      if (server.deleted_at !== null) {
        if (activeOnProgram) {
          return { status: 'ok', conflicts: 0, deferred: true };
        }
        conflicts += 1;
        this.removeLocalProgram(key, record);
        return { status: 'ok', conflicts };
      }

      const plan = reconcileProgramAggregate({
        local: payload,
        localMutationAt: operation.updatedAt,
        server,
        base: record.bases.programs[key],
        activeSessionKey,
      });
      if (plan.deferred) {
        return { status: 'ok', conflicts: 0, deferred: true };
      }

      const deletedAt = new Date(this.now()).toISOString();
      let retry = false;
      const handleError = (error: CloudErrorLike | null): boolean => {
        if (!error) return false;
        if (isUniqueViolation(error) || isLimitViolation(error)) {
          retry = true;
          return true;
        }
        return false;
      };

      if (plan.deleteProgram) {
        const update = await client.updateProgram(
          server.id,
          { deleted_at: deletedAt },
          server.revision
        );
        if (!isCurrent()) return { status: 'cancelled' };
        if (update.error) {
          if (handleError(update.error)) {
            conflicts += 1;
            continue;
          }
          return this.failureFromCloudError(update.error);
        }
        if (!update.data?.updated) {
          conflicts += 1;
          continue;
        }
        conflicts += plan.conflicts;
        this.removeLocalProgram(key, record);
        return { status: 'ok', conflicts };
      }

      if (plan.programPatch && plan.programExpectedRevision !== null) {
        const update = await client.updateProgram(
          server.id,
          plan.programPatch,
          plan.programExpectedRevision
        );
        if (!isCurrent()) return { status: 'cancelled' };
        if (update.error) {
          if (handleError(update.error)) continue;
          return this.failureFromCloudError(update.error);
        }
        if (!update.data?.updated) {
          conflicts += 1;
          continue;
        }
      }

      for (const deletion of plan.sessionDeletes) {
        const update = await client.updateProgramSession(
          deletion.id,
          { deleted_at: deletedAt },
          deletion.expectedRevision
        );
        if (!isCurrent()) return { status: 'cancelled' };
        if (update.error) {
          if (handleError(update.error)) {
            retry = true;
            break;
          }
          return this.failureFromCloudError(update.error);
        }
        if (!update.data?.updated) {
          retry = true;
          break;
        }
      }
      if (retry) {
        conflicts += 1;
        continue;
      }

      for (const updatePlan of plan.sessionUpdates) {
        const update = await client.updateProgramSession(
          updatePlan.id,
          updatePlan.patch,
          updatePlan.expectedRevision
        );
        if (!isCurrent()) return { status: 'cancelled' };
        if (update.error) {
          if (handleError(update.error)) {
            retry = true;
            break;
          }
          return this.failureFromCloudError(update.error);
        }
        if (!update.data?.updated) {
          retry = true;
          break;
        }
      }
      if (retry) {
        conflicts += 1;
        continue;
      }

      const insertedSessionIds = new Map<string, string>();
      for (const sessionInsert of plan.sessionInserts) {
        const inserted = await client.insertProgramSession({
          program_id: server.id,
          client_key: sessionInsert.clientKey,
          name: sessionInsert.name,
          position: sessionInsert.position,
        });
        if (!isCurrent()) return { status: 'cancelled' };
        if (inserted.error) {
          if (handleError(inserted.error)) {
            retry = true;
            break;
          }
          return this.failureFromCloudError(inserted.error);
        }
        if (!inserted.data?.id) return this.failureFromCloudError(null);
        insertedSessionIds.set(sessionInsert.clientKey, inserted.data.id);
        for (const exercise of sessionInsert.exercises) {
          const exerciseInsert = await client.insertProgramExercise({
            session_id: inserted.data.id,
            client_key: exercise.clientKey,
            exercise_id: exercise.exercise_id,
            sets: exercise.sets,
            reps: exercise.reps,
            rest: exercise.rest,
            position: exercise.position,
          });
          if (!isCurrent()) return { status: 'cancelled' };
          if (exerciseInsert.error) {
            if (handleError(exerciseInsert.error)) {
              retry = true;
              break;
            }
            return this.failureFromCloudError(exerciseInsert.error);
          }
          if (!exerciseInsert.data?.id) return this.failureFromCloudError(null);
        }
        if (retry) break;
      }
      if (retry) {
        conflicts += 1;
        continue;
      }

      for (const deletion of plan.exerciseDeletes) {
        const update = await client.updateProgramExercise(
          deletion.id,
          { deleted_at: deletedAt },
          deletion.expectedRevision
        );
        if (!isCurrent()) return { status: 'cancelled' };
        if (update.error) {
          if (handleError(update.error)) {
            retry = true;
            break;
          }
          return this.failureFromCloudError(update.error);
        }
        if (!update.data?.updated) {
          retry = true;
          break;
        }
      }
      if (retry) {
        conflicts += 1;
        continue;
      }

      for (const updatePlan of plan.exerciseUpdates) {
        const update = await client.updateProgramExercise(
          updatePlan.id,
          updatePlan.patch,
          updatePlan.expectedRevision
        );
        if (!isCurrent()) return { status: 'cancelled' };
        if (update.error) {
          if (handleError(update.error)) {
            retry = true;
            break;
          }
          return this.failureFromCloudError(update.error);
        }
        if (!update.data?.updated) {
          retry = true;
          break;
        }
      }
      if (retry) {
        conflicts += 1;
        continue;
      }

      for (const insertPlan of plan.exerciseInserts) {
        const inserted = await client.insertProgramExercise({
          session_id: insertedSessionIds.get(insertPlan.sessionId) ?? insertPlan.sessionId,
          client_key: insertPlan.exercise.client_key,
          exercise_id: insertPlan.exercise.exercise_id,
          sets: insertPlan.exercise.sets,
          reps: insertPlan.exercise.reps,
          rest: insertPlan.exercise.rest,
          position: insertPlan.exercise.position,
        });
        if (!isCurrent()) return { status: 'cancelled' };
        if (inserted.error) {
          if (handleError(inserted.error)) {
            retry = true;
            break;
          }
          return this.failureFromCloudError(inserted.error);
        }
        if (!inserted.data?.id) return this.failureFromCloudError(null);
      }
      if (retry) {
        conflicts += 1;
        continue;
      }

      const applied = this.applyCanonicalProgram(plan, record, server, appliedFingerprint, key);
      if (applied.status === 'ok') {
        return { ...applied, conflicts: applied.conflicts + conflicts };
      }
      return applied;
    }
    return {
      status: 'validation',
      error: createConflictSyncError(now, 'program', key),
    };
  }

  private async pullRemote(
    client: SyncCloudClient,
    userId: string,
    record: SyncUserState,
    isCurrent: () => boolean
  ): Promise<PullOutcome> {
    const since = record.lastPulledAt;
    const serverTimeResult = await client.getServerTime();
    if (!isCurrent()) return { pulled: 0, conflicts: 0, error: null };
    let serverTime: string | null = null;
    if (serverTimeResult.error) {
      if (!isMissingFunctionError(serverTimeResult.error)) {
        return {
          pulled: 0,
          conflicts: 0,
          error: createSyncError(serverTimeResult.error, this.now()),
        };
      }
    } else if (serverTimeResult.data) {
      serverTime = serverTimeResult.data;
    }

    const sinceMs = parseIsoDateMs(since);
    // Sans RPC d'horodatage serveur, on n'active pas la reprise complète
    // (aucune comparaison fiable avec l'horloge cliente) : pull incrémental.
    const referenceMs = parseIsoDateMs(serverTime);
    const purgeRecovery =
      since !== null &&
      sinceMs !== null &&
      referenceMs !== null &&
      referenceMs - sinceMs > TOMBSTONE_RETENTION_MS;
    const querySince = purgeRecovery ? null : since;

    const settingsResult = await client.pullUserSettings(userId, querySince);
    if (!isCurrent()) return { pulled: 0, conflicts: 0, error: null };
    if (settingsResult.error) {
      return { pulled: 0, conflicts: 0, error: createSyncError(settingsResult.error, this.now()) };
    }
    const programsResult = await client.pullPrograms(userId, querySince);
    if (!isCurrent()) return { pulled: 0, conflicts: 0, error: null };
    if (programsResult.error) {
      return { pulled: 0, conflicts: 0, error: createSyncError(programsResult.error, this.now()) };
    }
    const logsResult = await client.pullWorkoutLogs(userId, querySince);
    if (!isCurrent()) return { pulled: 0, conflicts: 0, error: null };
    if (logsResult.error) {
      return { pulled: 0, conflicts: 0, error: createSyncError(logsResult.error, this.now()) };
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

    const merge = mergeRemoteSyncData(
      this.store.getState(),
      record,
      {
        settings: settingsResult.data,
        programs: serverPrograms,
        logs: serverLogs,
      },
      { purgeRecovery }
    );
    if (!merge.ok) {
      return { pulled: 0, conflicts: 0, error: createValidationSyncError(this.now()) };
    }
    if (merge.state !== this.store.getState()) {
      this.suppressCapture = true;
      try {
        this.store.setState(merge.state);
      } finally {
        this.suppressCapture = false;
      }
    }
    if (merge.droppedOutboxKeys.length > 0) {
      const dropped = new Set(merge.droppedOutboxKeys);
      record.outbox = record.outbox.filter(
        (operation) => !dropped.has(operationKey(operation.entity, operation.entityId))
      );
    }
    const previousDeferred = record.deferredProgramKeys;
    const nextDeferred = new Set(merge.deferredProgramKeys);
    const mergedState = this.store.getState();
    const activeProgramKey =
      mergedState.active !== null ? normalizeEntityKey(mergedState.active.programId) : null;
    if (
      activeProgramKey !== null &&
      previousDeferred.includes(activeProgramKey) &&
      record.outbox.some(
        (operation) => operation.entity === 'program' && operation.entityId === activeProgramKey
      )
    ) {
      // Suppression/édition locale d'un programme pendant sa séance active :
      // le pull ne doit pas lever le verrou différé (sinon boucle de followup).
      nextDeferred.add(activeProgramKey);
    }
    record.deferredProgramKeys = Array.from(nextDeferred).sort();
    if (record.deferredProgramKeys.length === 0) {
      record.lastPulledAt = nextCursor;
    }
    record.settingsRemindersSupported = merge.settingsRemindersSupported;
    record.snapshot = merge.snapshot;
    record.bases = merge.bases;

    // Purge best-effort des tombstones anciens côté serveur (RPC absente avant
    // migration 0005 ou erreur passagère : jamais bloquante pour la synchro).
    await client.purgeTombstones(TOMBSTONE_RETENTION_DAYS);
    if (!isCurrent()) return { pulled: merge.pulled, conflicts: merge.conflicts, error: null };
    return { pulled: merge.pulled, conflicts: merge.conflicts, error: null };
  }
}

/** Instance partagée par l'app, démarrée dans `app/_layout.tsx`. */
export const syncEngine = new SyncEngine();
