import { useSyncExternalStore } from 'react';

import {
  isPresetProgramId,
  resolveWorkoutSession,
  type AppState,
  type WorkoutTarget,
} from '@/domain';
import { asyncStorageAdapter, type StorageAdapter } from '@/storage/adapter';

import {
  ReminderCalendarAccessError,
  expoReminderCalendarGateway,
  isReminderCalendarUnavailableError,
  type ReminderCalendarEventInput,
  type ReminderCalendarGateway,
  type ReminderCalendarPermissionState,
} from './calendarGateway';
import { nextReminderOccurrences, resolveReminderTimezone } from './occurrences';
import {
  REMINDER_HORIZON_WEEKS,
  REMINDER_MAX_SCHEDULED,
  buildReminderDeepLink,
  hashString,
  resolveReminderTarget,
} from './plan';

/** Identifiant, calendrier cible et empreinte du dernier plan calendrier (P3.3). */
export const REMINDER_CALENDAR_STORAGE_KEY = 'soma.reminders.calendar.v1';

export const CALENDAR_PERMISSION_DENIED_MESSAGE =
  'Accès au calendrier refusé. Autorise l’accès dans les réglages de l’appareil pour ajouter tes séances.';
export const CALENDAR_PERMISSION_UNDETERMINED_MESSAGE =
  'Autorise l’accès au calendrier pour ajouter tes séances.';
export const CALENDAR_PERMISSION_ERROR_MESSAGE =
  'Impossible de vérifier l’autorisation du calendrier. Réessaie dans un instant.';
export const CALENDAR_DELETE_PERMISSION_MESSAGE =
  "L’accès écriture seule au calendrier ne permet pas de retirer les séances déjà ajoutées. Supprime-les dans l’app Calendrier puis confirme « J'ai supprimé les séances dans Calendrier ».";
export const CALENDAR_PARTIAL_CREATION_MESSAGE =
  "L’ajout au calendrier s’est interrompu et certaines séances n’ont pas pu être retirées automatiquement. Supprime-les dans l’app Calendrier puis confirme « J'ai supprimé les séances dans Calendrier ».";
export const CALENDAR_REMINDERS_OFF_MESSAGE =
  'Active les rappels pour ajouter tes séances au calendrier.';
export const CALENDAR_UNAVAILABLE_MESSAGE =
  'Nécessite un dev build (expo-calendar indisponible dans Expo Go).';

export type ReminderCalendarStatusState =
  'unknown' | 'scheduled' | 'disabled' | 'permission' | 'scheduling' | 'recovery' | 'unavailable';

const CALENDAR_STATUS_STATES: readonly ReminderCalendarStatusState[] = [
  'unknown',
  'scheduled',
  'disabled',
  'permission',
  'scheduling',
  'recovery',
  'unavailable',
];

export interface ReminderCalendarRecord {
  version: 1;
  /** Option « Ajouter mes séances à mon calendrier ». */
  enabled: boolean;
  calendarId: string | null;
  eventIds: string[];
  signature: string | null;
  timeZone: string | null;
  status: ReminderCalendarStatusState;
  message: string | null;
  /** Vrai si la permission peut encore être redemandée (bouton « Autoriser »). */
  canAskAgain: boolean;
  updatedAt: number;
}

export interface ReminderCalendarStatus {
  enabled: boolean;
  state: ReminderCalendarStatusState;
  message: string | null;
  eventCount: number;
  canAskAgain: boolean;
  updatedAt: number | null;
}

export function emptyReminderCalendarRecord(): ReminderCalendarRecord {
  return {
    version: 1,
    enabled: false,
    calendarId: null,
    eventIds: [],
    signature: null,
    timeZone: null,
    status: 'unknown',
    message: null,
    canAskAgain: true,
    updatedAt: 0,
  };
}

function isCalendarStatusState(value: unknown): value is ReminderCalendarStatusState {
  return typeof value === 'string' && (CALENDAR_STATUS_STATES as readonly string[]).includes(value);
}

export function parseReminderCalendarRecord(
  raw: string | null | undefined
): ReminderCalendarRecord {
  if (typeof raw !== 'string' || raw.trim() === '') return emptyReminderCalendarRecord();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return emptyReminderCalendarRecord();
    }
    const record = parsed as Record<string, unknown>;
    if (record.version !== 1) return emptyReminderCalendarRecord();
    const eventIds = Array.isArray(record.eventIds)
      ? record.eventIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
      : [];
    return {
      version: 1,
      enabled: record.enabled === true,
      calendarId:
        typeof record.calendarId === 'string' && record.calendarId.length > 0
          ? record.calendarId
          : null,
      eventIds: Array.from(new Set(eventIds)),
      signature: typeof record.signature === 'string' ? record.signature : null,
      timeZone: typeof record.timeZone === 'string' ? record.timeZone : null,
      status: isCalendarStatusState(record.status) ? record.status : 'unknown',
      message: typeof record.message === 'string' ? record.message : null,
      canAskAgain: record.canAskAgain !== false,
      updatedAt:
        typeof record.updatedAt === 'number' && Number.isFinite(record.updatedAt)
          ? record.updatedAt
          : 0,
    };
  } catch {
    return emptyReminderCalendarRecord();
  }
}

export async function loadReminderCalendarRecord(
  storage: StorageAdapter = asyncStorageAdapter
): Promise<ReminderCalendarRecord> {
  try {
    const raw = await storage.getItem(REMINDER_CALENDAR_STORAGE_KEY);
    return parseReminderCalendarRecord(raw);
  } catch {
    return emptyReminderCalendarRecord();
  }
}

export async function saveReminderCalendarRecord(
  record: ReminderCalendarRecord,
  storage: StorageAdapter = asyncStorageAdapter
): Promise<void> {
  try {
    await storage.setItem(REMINDER_CALENDAR_STORAGE_KEY, JSON.stringify(record));
  } catch {
    // Stockage indisponible : les événements restent créés côté calendrier système.
  }
}

const INITIAL_CALENDAR_STATUS: ReminderCalendarStatus = {
  enabled: false,
  state: 'unknown',
  message: null,
  eventCount: 0,
  canAskAgain: true,
  updatedAt: null,
};

let calendarStatus: ReminderCalendarStatus = INITIAL_CALENDAR_STATUS;
const calendarStatusListeners = new Set<() => void>();

function emitCalendarStatus(): void {
  calendarStatusListeners.forEach((listener) => listener());
}

export function getReminderCalendarStatus(): ReminderCalendarStatus {
  return calendarStatus;
}

export function subscribeReminderCalendarStatus(listener: () => void): () => void {
  calendarStatusListeners.add(listener);
  return () => {
    calendarStatusListeners.delete(listener);
  };
}

export function setReminderCalendarStatus(next: ReminderCalendarStatus): void {
  if (
    calendarStatus.enabled === next.enabled &&
    calendarStatus.state === next.state &&
    calendarStatus.message === next.message &&
    calendarStatus.eventCount === next.eventCount &&
    calendarStatus.canAskAgain === next.canAskAgain &&
    calendarStatus.updatedAt === next.updatedAt
  ) {
    return;
  }
  calendarStatus = next;
  emitCalendarStatus();
}

export function resetReminderCalendarStatus(): void {
  calendarStatus = INITIAL_CALENDAR_STATUS;
  emitCalendarStatus();
}

export function useReminderCalendarStatus(): ReminderCalendarStatus {
  return useSyncExternalStore(
    subscribeReminderCalendarStatus,
    getReminderCalendarStatus,
    getReminderCalendarStatus
  );
}

function publishCalendarRecord(record: ReminderCalendarRecord): void {
  setReminderCalendarStatus({
    enabled: record.enabled,
    state: record.status === 'unknown' && !record.enabled ? 'disabled' : record.status,
    message: record.message,
    eventCount: record.eventIds.length,
    canAskAgain: record.canAskAgain,
    updatedAt: record.updatedAt > 0 ? record.updatedAt : null,
  });
}

/** Recharge l'état calendrier persisté dans le store observé par l'UI. */
export async function hydrateReminderCalendarStatus(
  storage: StorageAdapter = asyncStorageAdapter
): Promise<ReminderCalendarRecord> {
  const record = await loadReminderCalendarRecord(storage);
  publishCalendarRecord(record);
  return record;
}

export interface ReminderCalendarPlan {
  items: ReminderCalendarEventInput[];
  signature: string;
  timeZone: string;
  target: WorkoutTarget | null;
}

export interface BuildReminderCalendarPlanOptions {
  deviceTimeZone?: string;
}

/** Titre français de l'événement calendrier (« Soma — Séance A »). */
export function reminderCalendarEventTitle(
  programId: string,
  sessionId: string,
  sessionName: string
): string {
  if (isPresetProgramId(programId)) {
    return `Soma — ${sessionName.trim() || `Séance ${sessionId}`}`;
  }
  const trimmed = sessionName.trim();
  if (trimmed.length === 0) return 'Soma — Séance';
  const label = /^séance\b/i.test(trimmed) ? trimmed : `Séance ${trimmed}`;
  return `Soma — ${label}`;
}

export function reminderCalendarEventNotes(
  programName: string,
  exerciseCount: number,
  estimateMinutes: number,
  url: string
): string {
  const details =
    exerciseCount > 0
      ? `${exerciseCount} exercice${exerciseCount > 1 ? 's' : ''} · ~${estimateMinutes} min`
      : 'séance à compléter';
  return `« ${programName} » — ${details}. Ouvre Soma pour t'entraîner : ${url}`;
}

/**
 * Construit les événements calendrier des 8 prochaines semaines à partir des
 * mêmes occurrences, fuseau et cible que les notifications. Occurrences datées
 * (pas de règle de récurrence) : heure murale et heure d'été identiques aux
 * rappels, suppression par identifiant système et signature idempotente.
 */
export function buildReminderCalendarPlan(
  state: Pick<AppState, 'history' | 'programs' | 'reminders'>,
  now: number,
  options: BuildReminderCalendarPlanOptions = {}
): ReminderCalendarPlan {
  const reminders = state.reminders;
  const timeZone = resolveReminderTimezone(reminders, options.deviceTimeZone);
  if (!reminders.enabled) {
    return { items: [], signature: 'disabled', timeZone, target: null };
  }
  const target = resolveReminderTarget(state, reminders);
  if (!target) {
    return { items: [], signature: 'no-target', timeZone, target: null };
  }
  const resolved = resolveWorkoutSession(target.programId, target.sessionId, state.programs);
  if (!resolved) {
    return { items: [], signature: 'no-target', timeZone, target: null };
  }
  const daysCount = Math.max(1, new Set(reminders.days).size);
  const count = Math.max(1, Math.min(REMINDER_HORIZON_WEEKS * daysCount, REMINDER_MAX_SCHEDULED));
  const occurrences = nextReminderOccurrences(reminders, {
    from: now,
    count,
    deviceTimeZone: options.deviceTimeZone,
  });
  if (occurrences.length === 0) {
    return { items: [], signature: `empty:${timeZone}`, timeZone, target };
  }
  const title = reminderCalendarEventTitle(
    resolved.programId,
    resolved.sessionId,
    resolved.sessionName
  );
  const durationMinutes = resolved.estimateMinutes > 0 ? resolved.estimateMinutes : 45;
  const durationMs = durationMinutes * 60 * 1000;
  const url = buildReminderDeepLink(resolved.programId, resolved.sessionId);
  const notes = reminderCalendarEventNotes(
    resolved.programName,
    resolved.exercises.length,
    durationMinutes,
    url
  );
  const items: ReminderCalendarEventInput[] = occurrences.map((date) => ({
    title,
    startDate: date,
    endDate: date + durationMs,
    timeZone,
    notes,
    url,
  }));
  const signature = hashString(
    JSON.stringify({
      kind: 'soma-calendar',
      timeZone,
      title,
      notes,
      url,
      durationMinutes,
      dates: occurrences,
      programId: resolved.programId,
      sessionId: resolved.sessionId,
    })
  );
  return { items, signature, timeZone, target };
}

export type ReminderCalendarReplanResult =
  | {
      ok: true;
      enabled: boolean;
      scheduled: number;
      removed: number;
      skipped: boolean;
      signature: string;
      timeZone: string;
    }
  | {
      ok: false;
      reason: 'permission' | 'scheduling' | 'deletion' | 'unavailable';
      error: string;
      removed: number;
    };

export interface ReminderCalendarOptions {
  state: Pick<AppState, 'history' | 'programs' | 'reminders'>;
  now?: number;
  storage?: StorageAdapter;
  gateway?: ReminderCalendarGateway;
  deviceTimeZone?: string;
}

interface RemovalResult {
  removed: number;
  remainingIds: string[];
  forbidden: boolean;
  unexpectedError: unknown | null;
}

interface DeletionIssue {
  reason: 'permission' | 'deletion' | 'unavailable';
  status: 'permission' | 'recovery' | 'unavailable';
  message: string;
  canAskAgain: boolean;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Erreur inconnue';
}

/** Supprime uniquement les identifiants d'événements créés par Soma. */
async function removeStoredEvents(
  eventIds: readonly string[],
  gateway: ReminderCalendarGateway
): Promise<RemovalResult> {
  let removed = 0;
  const remainingIds: string[] = [];
  let forbidden = false;
  let unexpectedError: unknown | null = null;
  for (const eventId of eventIds) {
    if (forbidden || unexpectedError !== null) {
      remainingIds.push(eventId);
      continue;
    }
    try {
      await gateway.deleteEvent(eventId);
      removed += 1;
    } catch (error) {
      if (error instanceof ReminderCalendarAccessError) {
        forbidden = true;
        remainingIds.push(eventId);
      } else {
        unexpectedError = error;
        remainingIds.push(eventId);
      }
    }
  }
  return { removed, remainingIds, forbidden, unexpectedError };
}

async function classifyDeletionIssue(gateway: ReminderCalendarGateway): Promise<DeletionIssue> {
  let permission: ReminderCalendarPermissionState;
  try {
    permission = await gateway.getPermissions();
  } catch {
    permission = { status: 'undetermined', canAskAgain: true };
  }
  if (permission.status === 'unavailable') {
    return {
      reason: 'unavailable',
      status: 'unavailable',
      message: CALENDAR_UNAVAILABLE_MESSAGE,
      canAskAgain: false,
    };
  }
  if (permission.status !== 'granted') {
    const denied = permission.status === 'denied';
    return {
      reason: 'permission',
      status: 'permission',
      message: denied
        ? CALENDAR_PERMISSION_DENIED_MESSAGE
        : CALENDAR_PERMISSION_UNDETERMINED_MESSAGE,
      canAskAgain: permission.canAskAgain,
    };
  }
  return {
    reason: 'deletion',
    status: 'recovery',
    message: CALENDAR_DELETE_PERMISSION_MESSAGE,
    canAskAgain: false,
  };
}

function permissionFailure(permission: ReminderCalendarPermissionState): {
  reason: 'permission' | 'unavailable';
  status: 'permission' | 'unavailable';
  message: string;
  canAskAgain: boolean;
} {
  if (permission.status === 'unavailable') {
    return {
      reason: 'unavailable',
      status: 'unavailable',
      message: CALENDAR_UNAVAILABLE_MESSAGE,
      canAskAgain: false,
    };
  }
  if (permission.status === 'undetermined') {
    return {
      reason: 'permission',
      status: 'permission',
      message: CALENDAR_PERMISSION_UNDETERMINED_MESSAGE,
      canAskAgain: permission.canAskAgain,
    };
  }
  return {
    reason: 'permission',
    status: 'permission',
    message: CALENDAR_PERMISSION_DENIED_MESSAGE,
    canAskAgain: permission.canAskAgain,
  };
}

async function applyRemovalFailure(
  removal: RemovalResult,
  gateway: ReminderCalendarGateway,
  record: ReminderCalendarRecord,
  patch: Partial<ReminderCalendarRecord>,
  storage: StorageAdapter,
  now: number
): Promise<ReminderCalendarReplanResult | null> {
  if (removal.unexpectedError !== null) {
    const message = errorMessage(removal.unexpectedError);
    const next: ReminderCalendarRecord = {
      ...record,
      ...patch,
      eventIds: removal.remainingIds,
      signature: null,
      status: 'scheduling',
      message,
      canAskAgain: true,
      updatedAt: now,
    };
    await saveReminderCalendarRecord(next, storage);
    publishCalendarRecord(next);
    return { ok: false, reason: 'scheduling', error: message, removed: removal.removed };
  }
  if (!removal.forbidden) return null;
  const issue = await classifyDeletionIssue(gateway);
  const next: ReminderCalendarRecord = {
    ...record,
    ...patch,
    eventIds: removal.remainingIds,
    signature: null,
    status: issue.status,
    message: issue.message,
    canAskAgain: issue.canAskAgain,
    updatedAt: now,
  };
  await saveReminderCalendarRecord(next, storage);
  publishCalendarRecord(next);
  return { ok: false, reason: issue.reason, error: issue.message, removed: removal.removed };
}

type CalendarOperationMode = 'replan' | 'enable' | 'disable';

async function runCalendarOperation(
  mode: CalendarOperationMode,
  options: ReminderCalendarOptions,
  preloadedRecord?: ReminderCalendarRecord
): Promise<ReminderCalendarReplanResult> {
  const gateway = options.gateway ?? expoReminderCalendarGateway;
  const storage = options.storage ?? asyncStorageAdapter;
  const now = options.now ?? Date.now();
  const record = preloadedRecord ?? (await loadReminderCalendarRecord(storage));
  const initialTimeZone =
    record.timeZone ?? resolveReminderTimezone(options.state.reminders, options.deviceTimeZone);
  const enabled = mode === 'enable' ? true : mode === 'disable' ? false : record.enabled;

  if (!enabled) {
    if (
      !record.enabled &&
      record.eventIds.length === 0 &&
      (record.status === 'disabled' || record.status === 'unknown') &&
      record.message === null &&
      record.signature === null &&
      mode === 'replan'
    ) {
      publishCalendarRecord(record);
      return {
        ok: true,
        enabled: false,
        scheduled: 0,
        removed: 0,
        skipped: false,
        signature: 'disabled',
        timeZone: initialTimeZone,
      };
    }
    const removal = await removeStoredEvents(record.eventIds, gateway);
    const failure = await applyRemovalFailure(
      removal,
      gateway,
      record,
      { enabled: false, timeZone: null },
      storage,
      now
    );
    if (failure) return failure;
    const next: ReminderCalendarRecord = {
      ...record,
      enabled: false,
      eventIds: [],
      signature: null,
      timeZone: null,
      status: 'disabled',
      message: null,
      canAskAgain: true,
      updatedAt: now,
    };
    await saveReminderCalendarRecord(next, storage);
    publishCalendarRecord(next);
    return {
      ok: true,
      enabled: false,
      scheduled: 0,
      removed: removal.removed,
      skipped: false,
      signature: 'disabled',
      timeZone: initialTimeZone,
    };
  }

  // La permission est toujours vérifiée avant le plan, y compris quand les
  // rappels sont désactivés (aucune occurrence) : l'activation demande l'accès
  // système dès le dialogue validé, et la replanification distingue
  // undetermined / denied / unavailable sans jamais ouvrir de prompt.
  let permission = await gateway.getPermissions();
  if (
    permission.status !== 'granted' &&
    permission.status !== 'unavailable' &&
    mode === 'enable' &&
    permission.canAskAgain
  ) {
    permission = await gateway.requestPermissions();
  }
  if (permission.status !== 'granted') {
    const failure = permissionFailure(permission);
    const next: ReminderCalendarRecord = {
      ...record,
      enabled: mode === 'enable' ? false : record.enabled,
      status: failure.status,
      message: failure.message,
      canAskAgain: failure.canAskAgain,
      updatedAt: now,
    };
    await saveReminderCalendarRecord(next, storage);
    publishCalendarRecord(next);
    return { ok: false, reason: failure.reason, error: failure.message, removed: 0 };
  }

  const plan = buildReminderCalendarPlan(options.state, now, {
    deviceTimeZone: options.deviceTimeZone,
  });

  if (plan.items.length === 0) {
    const removal = await removeStoredEvents(record.eventIds, gateway);
    const waitingMessage = options.state.reminders.enabled ? null : CALENDAR_REMINDERS_OFF_MESSAGE;
    const failure = await applyRemovalFailure(
      removal,
      gateway,
      record,
      { enabled: true, timeZone: plan.timeZone },
      storage,
      now
    );
    if (failure) return failure;
    const next: ReminderCalendarRecord = {
      ...record,
      enabled: true,
      eventIds: [],
      signature: plan.signature,
      timeZone: plan.timeZone,
      status: 'disabled',
      message: waitingMessage,
      canAskAgain: true,
      updatedAt: now,
    };
    await saveReminderCalendarRecord(next, storage);
    publishCalendarRecord(next);
    return {
      ok: true,
      enabled: true,
      scheduled: 0,
      removed: removal.removed,
      skipped: false,
      signature: plan.signature,
      timeZone: plan.timeZone,
    };
  }

  if (
    record.enabled &&
    record.signature === plan.signature &&
    record.timeZone === plan.timeZone &&
    record.eventIds.length === plan.items.length &&
    record.eventIds.length > 0 &&
    record.calendarId !== null
  ) {
    let calendarStillExists = false;
    try {
      calendarStillExists = await gateway.calendarExists(record.calendarId);
    } catch {
      calendarStillExists = false;
    }
    if (calendarStillExists) {
      const next: ReminderCalendarRecord = {
        ...record,
        enabled: true,
        status: 'scheduled',
        message: null,
        canAskAgain: true,
        updatedAt: now,
      };
      if (record.status !== 'scheduled' || record.message !== null) {
        await saveReminderCalendarRecord(next, storage);
      }
      publishCalendarRecord(next);
      return {
        ok: true,
        enabled: true,
        scheduled: 0,
        removed: 0,
        skipped: true,
        signature: plan.signature,
        timeZone: plan.timeZone,
      };
    }
  }

  const removal = await removeStoredEvents(record.eventIds, gateway);
  const removalFailure = await applyRemovalFailure(
    removal,
    gateway,
    record,
    { enabled: true },
    storage,
    now
  );
  if (removalFailure) return removalFailure;

  let calendarId: string;
  try {
    const target = await gateway.ensureCalendar(record.calendarId);
    calendarId = target.calendarId;
  } catch (error) {
    const message = errorMessage(error);
    const unavailable = isReminderCalendarUnavailableError(error);
    const next: ReminderCalendarRecord = {
      ...record,
      enabled: true,
      calendarId: null,
      eventIds: [],
      signature: null,
      timeZone: plan.timeZone,
      status: unavailable ? 'unavailable' : 'scheduling',
      message: unavailable ? CALENDAR_UNAVAILABLE_MESSAGE : message,
      canAskAgain: !unavailable,
      updatedAt: now,
    };
    await saveReminderCalendarRecord(next, storage);
    publishCalendarRecord(next);
    return {
      ok: false,
      reason: unavailable ? 'unavailable' : 'scheduling',
      error: unavailable ? CALENDAR_UNAVAILABLE_MESSAGE : message,
      removed: removal.removed,
    };
  }

  const eventIds: string[] = [];
  try {
    for (const item of plan.items) {
      const eventId = await gateway.createEvent(calendarId, item);
      eventIds.push(eventId);
      // Persistance incrémentale : un arrêt en cours de création ne perd
      // aucun identifiant déjà créé côté calendrier système.
      await saveReminderCalendarRecord(
        {
          ...record,
          version: 1,
          enabled: true,
          calendarId,
          eventIds: [...eventIds],
          signature: null,
          timeZone: plan.timeZone,
          status: 'scheduling',
          message: null,
          canAskAgain: true,
          updatedAt: now,
        },
        storage
      );
    }
  } catch (error) {
    const message = errorMessage(error);
    const remainingIds: string[] = [];
    for (const eventId of eventIds) {
      try {
        await gateway.deleteEvent(eventId);
      } catch {
        remainingIds.push(eventId);
      }
    }
    const partial = remainingIds.length > 0;
    const failureMessage = partial ? CALENDAR_PARTIAL_CREATION_MESSAGE : message;
    const next: ReminderCalendarRecord = {
      ...record,
      version: 1,
      enabled: true,
      calendarId,
      eventIds: remainingIds,
      signature: null,
      timeZone: plan.timeZone,
      status: partial ? 'recovery' : 'scheduling',
      message: failureMessage,
      canAskAgain: !partial,
      updatedAt: now,
    };
    await saveReminderCalendarRecord(next, storage);
    publishCalendarRecord(next);
    return {
      ok: false,
      reason: partial ? 'deletion' : 'scheduling',
      error: failureMessage,
      removed: removal.removed,
    };
  }

  const next: ReminderCalendarRecord = {
    version: 1,
    enabled: true,
    calendarId,
    eventIds,
    signature: plan.signature,
    timeZone: plan.timeZone,
    status: 'scheduled',
    message: null,
    canAskAgain: true,
    updatedAt: now,
  };
  await saveReminderCalendarRecord(next, storage);
  publishCalendarRecord(next);
  return {
    ok: true,
    enabled: true,
    scheduled: eventIds.length,
    removed: removal.removed,
    skipped: false,
    signature: plan.signature,
    timeZone: plan.timeZone,
  };
}

/**
 * Récupération après suppression manuelle dans l'app Calendrier (iOS 17+
 * écriture seule ou événements orphelins) : oublie les identifiants stockés
 * sans tenter de les supprimer, puis replanifie si l'option est active.
 */
async function runCalendarRecover(
  options: ReminderCalendarOptions
): Promise<ReminderCalendarReplanResult> {
  const storage = options.storage ?? asyncStorageAdapter;
  const now = options.now ?? Date.now();
  const record = await loadReminderCalendarRecord(storage);
  const cleared: ReminderCalendarRecord = {
    ...record,
    eventIds: [],
    signature: null,
    calendarId: null,
    timeZone: null,
    status: record.enabled ? 'scheduling' : 'disabled',
    message: null,
    canAskAgain: true,
    updatedAt: now,
  };
  await saveReminderCalendarRecord(cleared, storage);
  publishCalendarRecord(cleared);
  if (!record.enabled) {
    return {
      ok: true,
      enabled: false,
      scheduled: 0,
      removed: 0,
      skipped: false,
      signature: 'disabled',
      timeZone: resolveReminderTimezone(options.state.reminders, options.deviceTimeZone),
    };
  }
  return runCalendarOperation('replan', options, { ...cleared, enabled: true });
}

let calendarQueue: Promise<void> = Promise.resolve();

function enqueueCalendar(
  mode: CalendarOperationMode | 'recover',
  options: ReminderCalendarOptions
): Promise<ReminderCalendarReplanResult> {
  const runTask = async (): Promise<ReminderCalendarReplanResult> => {
    try {
      if (mode === 'recover') return await runCalendarRecover(options);
      return await runCalendarOperation(mode, options);
    } catch (error) {
      const message = errorMessage(error);
      setReminderCalendarStatus({
        ...getReminderCalendarStatus(),
        state: 'scheduling',
        message,
        updatedAt: Date.now(),
      });
      return { ok: false, reason: 'scheduling', error: message, removed: 0 };
    }
  };
  const run = calendarQueue.then(runTask, runTask);
  calendarQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

/**
 * Replanifie le calendrier système à partir des occurrences de rappel :
 * désactivé → supprime uniquement les événements créés par Soma ; activé →
 * supprime les anciens IDs Soma, puis recrée les prochaines occurrences
 * (signature identique et calendrier présent → aucune recréation, aucun doublon).
 */
export function replanReminderCalendar(
  options: ReminderCalendarOptions
): Promise<ReminderCalendarReplanResult> {
  return enqueueCalendar('replan', options);
}

/**
 * Active ou désactive l'option « Ajouter mes séances à mon calendrier ».
 * L'activation est le seul moment où la permission système peut être demandée.
 */
export function setReminderCalendarEnabled(
  enabled: boolean,
  options: ReminderCalendarOptions
): Promise<ReminderCalendarReplanResult> {
  return enqueueCalendar(enabled ? 'enable' : 'disable', options);
}

/**
 * Action explicite « J'ai supprimé les séances dans Calendrier » : vide les
 * identifiants/empreinte stockés puis replanifie si l'option est active.
 */
export function recoverReminderCalendar(
  options: ReminderCalendarOptions
): Promise<ReminderCalendarReplanResult> {
  return enqueueCalendar('recover', options);
}

/** Attend la fin des opérations calendrier en cours (tests, fermeture). */
export function waitForReminderCalendarReplans(): Promise<void> {
  return calendarQueue;
}
