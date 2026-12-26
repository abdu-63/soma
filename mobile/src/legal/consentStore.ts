import { asyncStorageAdapter, type StorageAdapter } from '@/storage/adapter';

import { PRIVACY_POLICY_TYPE, PRIVACY_POLICY_VERSION, formatLegalDate } from './policy';

/**
 * Preuve locale de consentement (clé AsyncStorage dédiée, une entrée par compte).
 * Volontairement séparée de `fullbody.v1` pour ne jamais modifier l'état métier.
 */
export const CONSENT_STORAGE_KEY = 'soma.consent.v1';

const STORAGE_VERSION = 1 as const;

export type ConsentStatus = 'granted' | 'revoked';

export interface LocalConsentRecord {
  userId: string;
  type: string;
  version: string;
  status: ConsentStatus;
  /** Horodatage du dernier accord (ms epoch). */
  grantedAt: number;
  /** Horodatage du retrait (ms epoch), `null` si le consentement est actif. */
  revokedAt: number | null;
  documentUrl: string | null;
  /** Vrai si la ligne a été confirmée côté serveur (table `consents`). */
  serverSynced: boolean;
}

export type LocalConsentRecords = Record<string, LocalConsentRecord>;

interface StoredConsentRecords {
  version: typeof STORAGE_VERSION;
  users: LocalConsentRecords;
}

export interface ConsentGate {
  hasConsent(userId: string): Promise<boolean>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function parseTimestamp(value: unknown): number | null | undefined {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return value;
  return undefined;
}

function parseRecord(value: unknown): LocalConsentRecord | null {
  if (!isRecord(value)) return null;
  if (!isNonEmptyString(value.userId)) return null;
  if (!isNonEmptyString(value.type) || !isNonEmptyString(value.version)) return null;
  if (value.status !== 'granted' && value.status !== 'revoked') return null;
  const grantedAt = parseTimestamp(value.grantedAt);
  const revokedAt = parseTimestamp(value.revokedAt);
  if (grantedAt === null || grantedAt === undefined) return null;
  if (revokedAt === undefined) return null;
  const rawUrl = value.documentUrl;
  if (rawUrl !== null && rawUrl !== undefined && typeof rawUrl !== 'string') return null;
  if (typeof value.serverSynced !== 'boolean') return null;
  return {
    userId: value.userId,
    type: value.type,
    version: value.version,
    status: value.status,
    grantedAt,
    revokedAt,
    documentUrl: typeof rawUrl === 'string' && rawUrl.length > 0 ? rawUrl : null,
    serverSynced: value.serverSynced,
  };
}

export function parseLocalConsentRecords(raw: string | null | undefined): LocalConsentRecords {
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
  const records: LocalConsentRecords = {};
  for (const [key, value] of Object.entries(parsed.users)) {
    const record = parseRecord(value);
    if (record && record.userId === key) records[key] = record;
  }
  return records;
}

function serializeRecords(records: LocalConsentRecords): string {
  const payload: StoredConsentRecords = { version: STORAGE_VERSION, users: records };
  return JSON.stringify(payload);
}

export async function loadLocalConsentRecords(
  storage: StorageAdapter = asyncStorageAdapter
): Promise<LocalConsentRecords> {
  try {
    return parseLocalConsentRecords(await storage.getItem(CONSENT_STORAGE_KEY));
  } catch {
    return {};
  }
}

export async function loadLocalConsentRecord(
  userId: string | null | undefined,
  storage: StorageAdapter = asyncStorageAdapter
): Promise<LocalConsentRecord | null> {
  if (!userId) return null;
  const records = await loadLocalConsentRecords(storage);
  return records[userId] ?? null;
}

export async function saveLocalConsentRecord(
  record: LocalConsentRecord,
  storage: StorageAdapter = asyncStorageAdapter
): Promise<void> {
  try {
    const records = await loadLocalConsentRecords(storage);
    records[record.userId] = record;
    await storage.setItem(CONSENT_STORAGE_KEY, serializeRecords(records));
  } catch {
    // Le stockage local peut être indisponible : l'état mémoire de l'écran reste valide.
  }
}

export async function clearLocalConsentRecord(
  userId: string,
  storage: StorageAdapter = asyncStorageAdapter
): Promise<void> {
  if (!userId) return;
  try {
    const records = await loadLocalConsentRecords(storage);
    if (!(userId in records)) return;
    delete records[userId];
    if (Object.keys(records).length === 0) {
      await storage.removeItem(CONSENT_STORAGE_KEY);
      return;
    }
    await storage.setItem(CONSENT_STORAGE_KEY, serializeRecords(records));
  } catch {
    // Rien à faire si le stockage local est déjà indisponible.
  }
}

export async function clearAllLocalConsentRecords(
  storage: StorageAdapter = asyncStorageAdapter
): Promise<void> {
  try {
    await storage.removeItem(CONSENT_STORAGE_KEY);
  } catch {
    // Rien à faire si le stockage local est déjà indisponible.
  }
}

/** Dernière preuve locale connue (tous comptes confondus), utile hors connexion / export. */
export async function loadLatestLocalConsentRecord(
  storage: StorageAdapter = asyncStorageAdapter
): Promise<LocalConsentRecord | null> {
  const records = await loadLocalConsentRecords(storage);
  let latest: LocalConsentRecord | null = null;
  let latestAt = -1;
  for (const record of Object.values(records)) {
    const at = Math.max(record.grantedAt, record.revokedAt ?? 0);
    if (at >= latestAt) {
      latest = record;
      latestAt = at;
    }
  }
  return latest;
}

/**
 * Vrai uniquement pour un accord actif sur la version courante de la politique
 * (un retrait ou une version obsolète impose de redemander le consentement).
 */
export function isCurrentConsent(record: LocalConsentRecord | null | undefined): boolean {
  return (
    record !== null &&
    record !== undefined &&
    record.status === 'granted' &&
    record.type === PRIVACY_POLICY_TYPE &&
    record.version === PRIVACY_POLICY_VERSION
  );
}

export async function hasValidConsent(
  userId: string | null | undefined,
  storage: StorageAdapter = asyncStorageAdapter
): Promise<boolean> {
  if (!userId) return false;
  const record = await loadLocalConsentRecord(userId, storage);
  return isCurrentConsent(record);
}

/** Porte de consentement par défaut (stockage local) pour le moteur de synchro. */
export function createStorageConsentGate(
  storage: StorageAdapter = asyncStorageAdapter
): ConsentGate {
  return {
    hasConsent: (userId) => hasValidConsent(userId, storage),
  };
}

export function consentStatusLabel(record: LocalConsentRecord | null): string {
  if (!record) return 'Aucun consentement enregistré';
  if (record.status === 'revoked') {
    return `Consentement retiré le ${formatLegalDate(record.revokedAt ?? record.grantedAt)}`;
  }
  return `Consentement accepté le ${formatLegalDate(record.grantedAt)}`;
}
