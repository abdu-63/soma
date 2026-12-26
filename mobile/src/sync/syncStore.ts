import { asyncStorageAdapter, type StorageAdapter } from '@/storage/adapter';

import {
  SYNC_STORAGE_KEY,
  type SyncBases,
  type SyncCounters,
  type SyncEntity,
  type SyncEntityVersion,
  type SyncErrorInfo,
  type SyncErrorKind,
  type SyncExerciseVersion,
  type SyncOperation,
  type SyncOperationKind,
  type SyncProgramBase,
  type SyncSessionVersion,
  type SyncSnapshot,
  type SyncUserState,
} from './syncTypes';

const STORAGE_VERSION = 1 as const;
const DEVICE_STORAGE_VERSION = 1 as const;

export const SYNC_DEVICE_STORAGE_KEY = 'soma.sync.device.v1';

export type SyncUserStates = Record<string, SyncUserState>;

interface StoredSyncStates {
  version: typeof STORAGE_VERSION;
  users: SyncUserStates;
}

/** Propriétaire d'appareil courant de l'état local partagé et époque associée. */
export interface SyncDeviceState {
  ownerUserId: string | null;
  epoch: number;
}

interface StoredDeviceState {
  version: typeof DEVICE_STORAGE_VERSION;
  ownerUserId: string | null;
  epoch: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function parseNonNegativeInt(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;
}

function parseNullableTimestamp(value: unknown): number | null | undefined {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return value;
  return undefined;
}

function isEntity(value: unknown): value is SyncEntity {
  return value === 'settings' || value === 'program' || value === 'log';
}

function isOperationKind(value: unknown): value is SyncOperationKind {
  return value === 'upsert' || value === 'delete';
}

function isErrorKind(value: unknown): value is SyncErrorKind {
  return value === 'network' || value === 'auth' || value === 'validation' || value === 'server';
}

function parseStringMap(value: unknown): Record<string, string> | null {
  if (!isRecord(value)) return null;
  const result: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry !== 'string') return null;
    result[key] = entry;
  }
  return result;
}

function parseSnapshot(value: unknown): SyncSnapshot | null {
  if (!isRecord(value)) return null;
  const settings = value.settings;
  if (settings !== null && typeof settings !== 'string') return null;
  const programs = parseStringMap(value.programs);
  const logs = parseStringMap(value.logs);
  if (!programs || !logs) return null;
  return { settings, programs, logs };
}

function parseEntityVersion(value: unknown): SyncEntityVersion | null {
  if (!isRecord(value)) return null;
  const revision = parseNonNegativeInt(value.revision);
  const updatedAt = value.updatedAt;
  if (revision === null || !isNonEmptyString(updatedAt)) return null;
  return { revision, updatedAt };
}

function parseSessionVersion(value: unknown): SyncSessionVersion | null {
  const base = parseEntityVersion(value);
  if (!base || !isRecord(value)) return null;
  if (typeof value.name !== 'string') return null;
  const position = value.position;
  if (typeof position !== 'number' || !Number.isInteger(position) || position < 0) return null;
  return { ...base, name: value.name.trim(), position };
}

function parseExerciseVersion(value: unknown): SyncExerciseVersion | null {
  const base = parseEntityVersion(value);
  if (!base || !isRecord(value) || typeof value.fingerprint !== 'string') return null;
  return { ...base, fingerprint: value.fingerprint };
}

function parseVersionMap<T>(
  value: unknown,
  parse: (entry: unknown) => T | null
): Record<string, T> | null {
  if (!isRecord(value)) return null;
  const result: Record<string, T> = {};
  for (const [key, entry] of Object.entries(value)) {
    const parsed = parse(entry);
    if (!parsed) return null;
    result[key] = parsed;
  }
  return result;
}

function parseProgramBase(value: unknown): SyncProgramBase | null {
  const base = parseEntityVersion(value);
  if (!base || !isRecord(value)) return null;
  if (typeof value.name !== 'string') return null;
  const position = value.position;
  if (typeof position !== 'number' || !Number.isInteger(position) || position < 0) return null;
  const sessions = parseVersionMap(value.sessions, parseSessionVersion);
  const exercises = parseVersionMap(value.exercises, parseExerciseVersion);
  if (!sessions || !exercises) return null;
  return { ...base, name: value.name.trim(), position, sessions, exercises };
}

function parseTrueMap(value: unknown): Record<string, true> | null {
  if (!isRecord(value)) return null;
  const result: Record<string, true> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (entry !== true) return null;
    result[key] = true;
  }
  return result;
}

function parseBases(value: unknown): SyncBases {
  const empty: SyncBases = {
    settings: null,
    programs: {},
    logs: {},
    syncedPrograms: {},
    syncedLogs: {},
  };
  if (!isRecord(value)) return empty;
  const settings =
    value.settings === null || value.settings === undefined
      ? null
      : parseEntityVersion(value.settings);
  const programs =
    value.programs === undefined ? {} : parseVersionMap(value.programs, parseProgramBase);
  const logs = value.logs === undefined ? {} : parseVersionMap(value.logs, parseEntityVersion);
  if (!programs || !logs) return empty;
  const parsedSyncedPrograms =
    value.syncedPrograms === undefined ? null : parseTrueMap(value.syncedPrograms);
  const parsedSyncedLogs = value.syncedLogs === undefined ? null : parseTrueMap(value.syncedLogs);
  if (parsedSyncedPrograms === null && value.syncedPrograms !== undefined) return empty;
  if (parsedSyncedLogs === null && value.syncedLogs !== undefined) return empty;
  const syncedPrograms: Record<string, true> =
    parsedSyncedPrograms ?? Object.fromEntries(Object.keys(programs).map((key) => [key, true]));
  const syncedLogs: Record<string, true> =
    parsedSyncedLogs ?? Object.fromEntries(Object.keys(logs).map((key) => [key, true]));
  return { settings, programs, logs, syncedPrograms, syncedLogs };
}

function parseOperation(value: unknown): SyncOperation | null {
  if (!isRecord(value)) return null;
  if (!isEntity(value.entity) || !isOperationKind(value.kind)) return null;
  if (!isNonEmptyString(value.entityId)) return null;
  if (value.fingerprint !== null && typeof value.fingerprint !== 'string') return null;
  const version = parseNonNegativeInt(value.version);
  const updatedAt = parseNullableTimestamp(value.updatedAt);
  if (version === null || updatedAt === null || updatedAt === undefined) return null;
  if (value.kind === 'delete' && value.fingerprint !== null) return null;
  return {
    entity: value.entity,
    entityId: value.entityId,
    kind: value.kind,
    fingerprint: value.fingerprint,
    version,
    updatedAt,
  };
}

function parseError(value: unknown): SyncErrorInfo | null {
  if (value === null || value === undefined) return null;
  if (!isRecord(value) || !isErrorKind(value.kind) || typeof value.message !== 'string') {
    return null;
  }
  const at = parseNullableTimestamp(value.at);
  if (at === null || at === undefined) return null;
  if (value.entity !== undefined && !isEntity(value.entity)) return null;
  if (value.entityId !== undefined && !isNonEmptyString(value.entityId)) return null;
  const parsed: SyncErrorInfo = { kind: value.kind, message: value.message, at };
  if (value.entity !== undefined) parsed.entity = value.entity;
  if (value.entityId !== undefined) parsed.entityId = value.entityId;
  return parsed;
}

function parseCounters(value: unknown): SyncCounters {
  if (!isRecord(value)) return { pushed: 0, pulled: 0, conflicts: 0 };
  const pushed = parseNonNegativeInt(value.pushed);
  const pulled = parseNonNegativeInt(value.pulled);
  const conflicts = parseNonNegativeInt(value.conflicts);
  return { pushed: pushed ?? 0, pulled: pulled ?? 0, conflicts: conflicts ?? 0 };
}

function parseUserState(key: string, value: unknown): SyncUserState | null {
  if (!isRecord(value)) return null;
  if (!isNonEmptyString(value.userId) || value.userId !== key) return null;
  const rawStatus = value.status;
  if (
    rawStatus !== undefined &&
    rawStatus !== 'idle' &&
    rawStatus !== 'error' &&
    rawStatus !== 'syncing'
  ) {
    return null;
  }
  const status: SyncUserState['status'] = rawStatus === 'error' ? 'error' : 'idle';
  const snapshot = parseSnapshot(value.snapshot);
  if (!snapshot) return null;
  const bases = parseBases(value.bases);
  if (!Array.isArray(value.outbox)) return null;
  const outbox: SyncOperation[] = [];
  for (const rawOperation of value.outbox) {
    const operation = parseOperation(rawOperation);
    if (!operation) return null;
    outbox.push(operation);
  }
  const lastPulledAt = value.lastPulledAt;
  if (lastPulledAt !== null && typeof lastPulledAt !== 'string') return null;
  const operationCounter = parseNonNegativeInt(value.operationCounter);
  const lastSyncedAt = parseNullableTimestamp(value.lastSyncedAt);
  const lastAttemptAt = parseNullableTimestamp(value.lastAttemptAt);
  const attempts = parseNonNegativeInt(value.attempts);
  const retryAt = parseNullableTimestamp(value.retryAt);
  const baselineEpoch = parseNonNegativeInt(value.baselineEpoch ?? 0);
  const rawBaselineOwner = value.baselineOwnerId;
  if (
    rawBaselineOwner !== undefined &&
    rawBaselineOwner !== null &&
    !isNonEmptyString(rawBaselineOwner)
  ) {
    return null;
  }
  const rawDeferred = value.deferredProgramKeys ?? [];
  if (!Array.isArray(rawDeferred)) return null;
  const deferredProgramKeys: string[] = [];
  for (const entry of rawDeferred) {
    if (!isNonEmptyString(entry)) return null;
    if (!deferredProgramKeys.includes(entry)) deferredProgramKeys.push(entry);
  }
  const rawRemindersSupported = value.settingsRemindersSupported;
  if (rawRemindersSupported !== undefined && typeof rawRemindersSupported !== 'boolean')
    return null;
  const settingsRemindersSupported = rawRemindersSupported !== false;
  if (
    operationCounter === null ||
    baselineEpoch === null ||
    lastSyncedAt === undefined ||
    lastAttemptAt === undefined ||
    attempts === null ||
    retryAt === undefined
  ) {
    return null;
  }
  return {
    userId: key,
    status,
    baselineOwnerId: rawBaselineOwner ?? null,
    baselineEpoch,
    lastPulledAt: lastPulledAt || null,
    snapshot,
    settingsRemindersSupported,
    bases,
    outbox,
    operationCounter,
    lastError: parseError(value.lastError),
    lastSyncedAt,
    lastAttemptAt,
    attempts,
    retryAt,
    counters: parseCounters(value.counters),
    deferredProgramKeys,
  };
}

export function parseSyncUserStates(raw: string | null | undefined): SyncUserStates {
  if (typeof raw !== 'string' || raw.trim() === '') return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return {};
  }
  if (!isRecord(parsed) || parsed.version !== STORAGE_VERSION || !isRecord(parsed.users)) {
    return {};
  }
  const users: SyncUserStates = {};
  for (const [key, value] of Object.entries(parsed.users)) {
    const state = parseUserState(key, value);
    if (state) users[key] = state;
  }
  return users;
}

function serializeSyncUserStates(users: SyncUserStates): string {
  const payload: StoredSyncStates = { version: STORAGE_VERSION, users };
  return JSON.stringify(payload);
}

export async function loadSyncUserStates(
  storage: StorageAdapter = asyncStorageAdapter
): Promise<SyncUserStates> {
  try {
    return parseSyncUserStates(await storage.getItem(SYNC_STORAGE_KEY));
  } catch {
    return {};
  }
}

export async function loadSyncUserState(
  userId: string,
  storage: StorageAdapter = asyncStorageAdapter
): Promise<SyncUserState | null> {
  if (!userId) return null;
  const users = await loadSyncUserStates(storage);
  return users[userId] ?? null;
}

export async function saveSyncUserState(
  state: SyncUserState,
  storage: StorageAdapter = asyncStorageAdapter
): Promise<void> {
  try {
    const users = await loadSyncUserStates(storage);
    users[state.userId] = state;
    await storage.setItem(SYNC_STORAGE_KEY, serializeSyncUserStates(users));
  } catch {
    // Le stockage local peut être indisponible : l'état mémoire reste valide.
  }
}

export async function clearSyncUserState(
  userId: string,
  storage: StorageAdapter = asyncStorageAdapter
): Promise<void> {
  if (!userId) return;
  try {
    const users = await loadSyncUserStates(storage);
    if (!(userId in users)) return;
    delete users[userId];
    if (Object.keys(users).length === 0) {
      await storage.removeItem(SYNC_STORAGE_KEY);
      return;
    }
    await storage.setItem(SYNC_STORAGE_KEY, serializeSyncUserStates(users));
  } catch {
    // Rien à faire si le stockage local est déjà indisponible.
  }
}

export function parseSyncDeviceState(raw: string | null | undefined): SyncDeviceState {
  if (typeof raw !== 'string' || raw.trim() === '') {
    return { ownerUserId: null, epoch: 0 };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return { ownerUserId: null, epoch: 0 };
  }
  if (!isRecord(parsed) || parsed.version !== DEVICE_STORAGE_VERSION) {
    return { ownerUserId: null, epoch: 0 };
  }
  const owner = parsed.ownerUserId;
  const epoch = parseNonNegativeInt(parsed.epoch);
  if (owner !== null && !isNonEmptyString(owner)) return { ownerUserId: null, epoch: 0 };
  if (epoch === null) return { ownerUserId: null, epoch: 0 };
  return { ownerUserId: owner, epoch };
}

export async function loadSyncDeviceState(
  storage: StorageAdapter = asyncStorageAdapter
): Promise<SyncDeviceState> {
  try {
    return parseSyncDeviceState(await storage.getItem(SYNC_DEVICE_STORAGE_KEY));
  } catch {
    return { ownerUserId: null, epoch: 0 };
  }
}

export async function saveSyncDeviceState(
  state: SyncDeviceState,
  storage: StorageAdapter = asyncStorageAdapter
): Promise<void> {
  try {
    const payload: StoredDeviceState = {
      version: DEVICE_STORAGE_VERSION,
      ownerUserId: state.ownerUserId,
      epoch: state.epoch,
    };
    await storage.setItem(SYNC_DEVICE_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Le stockage local peut être indisponible : l'état mémoire reste valide.
  }
}
