import { asyncStorageAdapter, type StorageAdapter } from '@/storage/adapter';

/** Identifiants planifiés et empreinte du dernier plan (P3.2), séparés de l'état métier. */
export const REMINDER_SCHEDULE_STORAGE_KEY = 'soma.reminders.v1';

export interface ReminderScheduleRecord {
  version: 1;
  ids: string[];
  signature: string | null;
  timeZone: string | null;
  updatedAt: number;
}

export function emptyReminderScheduleRecord(): ReminderScheduleRecord {
  return { version: 1, ids: [], signature: null, timeZone: null, updatedAt: 0 };
}

export function parseReminderScheduleRecord(
  raw: string | null | undefined
): ReminderScheduleRecord {
  if (typeof raw !== 'string' || raw.trim() === '') return emptyReminderScheduleRecord();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return emptyReminderScheduleRecord();
    }
    const record = parsed as Record<string, unknown>;
    if (record.version !== 1) return emptyReminderScheduleRecord();
    const ids = Array.isArray(record.ids)
      ? record.ids.filter((id): id is string => typeof id === 'string' && id.length > 0)
      : [];
    return {
      version: 1,
      ids: Array.from(new Set(ids)),
      signature: typeof record.signature === 'string' ? record.signature : null,
      timeZone: typeof record.timeZone === 'string' ? record.timeZone : null,
      updatedAt:
        typeof record.updatedAt === 'number' && Number.isFinite(record.updatedAt)
          ? record.updatedAt
          : 0,
    };
  } catch {
    return emptyReminderScheduleRecord();
  }
}

export async function loadReminderSchedule(
  storage: StorageAdapter = asyncStorageAdapter
): Promise<ReminderScheduleRecord> {
  try {
    const raw = await storage.getItem(REMINDER_SCHEDULE_STORAGE_KEY);
    return parseReminderScheduleRecord(raw);
  } catch {
    return emptyReminderScheduleRecord();
  }
}

export async function saveReminderSchedule(
  record: ReminderScheduleRecord,
  storage: StorageAdapter = asyncStorageAdapter
): Promise<void> {
  try {
    await storage.setItem(REMINDER_SCHEDULE_STORAGE_KEY, JSON.stringify(record));
  } catch {
    // Stockage indisponible : les notifications restent planifiées côté OS.
  }
}

export async function clearReminderSchedule(
  storage: StorageAdapter = asyncStorageAdapter
): Promise<void> {
  try {
    await storage.removeItem(REMINDER_SCHEDULE_STORAGE_KEY);
  } catch {
    // Nettoyage best-effort.
  }
}
