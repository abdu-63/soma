import { asyncStorageAdapter, type StorageAdapter } from '@/storage/adapter';

/**
 * Clé AsyncStorage dédiée au suivi de la liaison local → compte. Volontairement
 * séparée de `fullbody.v1` pour ne jamais modifier le schéma de l'état métier.
 */
export const ACCOUNT_LINK_STORAGE_KEY = 'soma.account.link.v1';

const STORAGE_VERSION = 2 as const;

export interface LocalLinkCounts {
  /** Séances terminées dans l'historique local (`state.history`). */
  sessions: number;
  /** Programmes personnalisés locaux (`state.programs`). */
  programs: number;
}

export interface LocalLinkRecord {
  userId: string;
  /** Horodatage (ms epoch) de la dernière liaison réussie. */
  linkedAt: number;
  counts: LocalLinkCounts;
  /** Empreinte déterministe des données locales importées (détection « à mettre à jour »). */
  fingerprint: string;
}

/** Suivi de liaison par compte : un second compte n'écrase pas le premier. */
export type LocalLinkRecords = Record<string, LocalLinkRecord>;

interface StoredLinkRecords {
  version: typeof STORAGE_VERSION;
  users: LocalLinkRecords;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseCount(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;
}

function parseRecordObject(value: unknown): LocalLinkRecord | null {
  if (!isRecord(value) || !isRecord(value.counts)) return null;
  const userId = value.userId;
  const linkedAt = value.linkedAt;
  const fingerprint = value.fingerprint;
  const sessions = parseCount(value.counts.sessions);
  const programs = parseCount(value.counts.programs);
  if (typeof userId !== 'string' || userId.length === 0) return null;
  if (typeof linkedAt !== 'number' || !Number.isFinite(linkedAt) || linkedAt < 0) return null;
  if (typeof fingerprint !== 'string' || fingerprint.length === 0) return null;
  if (sessions === null || programs === null) return null;
  return { userId, linkedAt, counts: { sessions, programs }, fingerprint };
}

/** Valide une valeur stockée d'un enregistrement isolé (legacy v1 ou test unitaire). */
export function parseLocalLinkRecord(raw: string | null | undefined): LocalLinkRecord | null {
  if (typeof raw !== 'string' || raw.trim() === '') return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
  return parseRecordObject(parsed);
}

/**
 * Parse la carte par utilisateur (`{ version: 2, users: { … } }`), avec
 * rétrocompatibilité pour l'ancien format v1 mono-utilisateur
 * (`{ userId, linkedAt, counts, fingerprint }`).
 */
export function parseLocalLinkRecords(raw: string | null | undefined): LocalLinkRecords {
  if (typeof raw !== 'string' || raw.trim() === '') return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return {};
  }
  const records: LocalLinkRecords = {};
  if (isRecord(parsed) && parsed.version === STORAGE_VERSION && isRecord(parsed.users)) {
    for (const [key, value] of Object.entries(parsed.users)) {
      const record = parseRecordObject(value);
      if (record && record.userId === key) records[key] = record;
    }
    return records;
  }
  const legacy = parseRecordObject(parsed);
  if (legacy) records[legacy.userId] = legacy;
  return records;
}

function serializeRecords(records: LocalLinkRecords): string {
  const payload: StoredLinkRecords = { version: STORAGE_VERSION, users: records };
  return JSON.stringify(payload);
}

export async function loadLocalLinkRecords(
  storage: StorageAdapter = asyncStorageAdapter
): Promise<LocalLinkRecords> {
  try {
    return parseLocalLinkRecords(await storage.getItem(ACCOUNT_LINK_STORAGE_KEY));
  } catch {
    return {};
  }
}

export async function loadLocalLinkRecord(
  userId: string,
  storage: StorageAdapter = asyncStorageAdapter
): Promise<LocalLinkRecord | null> {
  if (!userId) return null;
  const records = await loadLocalLinkRecords(storage);
  return records[userId] ?? null;
}

export async function saveLocalLinkRecord(
  record: LocalLinkRecord,
  storage: StorageAdapter = asyncStorageAdapter
): Promise<void> {
  try {
    const records = await loadLocalLinkRecords(storage);
    records[record.userId] = record;
    await storage.setItem(ACCOUNT_LINK_STORAGE_KEY, serializeRecords(records));
  } catch {
    // Le stockage local peut être indisponible : la liaison serveur reste valide.
  }
}

export async function clearLocalLinkRecord(
  userId: string,
  storage: StorageAdapter = asyncStorageAdapter
): Promise<void> {
  if (!userId) return;
  try {
    const records = await loadLocalLinkRecords(storage);
    if (!(userId in records)) return;
    delete records[userId];
    if (Object.keys(records).length === 0) {
      await storage.removeItem(ACCOUNT_LINK_STORAGE_KEY);
      return;
    }
    await storage.setItem(ACCOUNT_LINK_STORAGE_KEY, serializeRecords(records));
  } catch {
    // Rien à faire si le stockage local est déjà indisponible.
  }
}

export async function clearAllLocalLinkRecords(
  storage: StorageAdapter = asyncStorageAdapter
): Promise<void> {
  try {
    await storage.removeItem(ACCOUNT_LINK_STORAGE_KEY);
  } catch {
    // Rien à faire si le stockage local est déjà indisponible.
  }
}
