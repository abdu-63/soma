import { asyncStorageAdapter, type StorageAdapter } from '@/storage/adapter';

/**
 * Suivi local des programmes importés depuis un partage (clé dédiée, hors état
 * métier et hors synchronisation). Sert uniquement à afficher « déjà importé »
 * même sans compte ou hors ligne ; la copie elle-même vit dans `AppState.programs`.
 */
export const SHARE_IMPORT_STORAGE_KEY = 'soma.share.imports.v1';

const STORAGE_VERSION = 1 as const;

export interface LocalShareImportRecord {
  shareId: string;
  programName: string;
  importedAt: number;
  importedProgramId: string | null;
}

export type LocalShareImports = Record<string, LocalShareImportRecord>;

interface StoredShareImports {
  version: typeof STORAGE_VERSION;
  imports: LocalShareImports;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseRecord(value: unknown): LocalShareImportRecord | null {
  if (!isRecord(value)) return null;
  if (typeof value.shareId !== 'string' || value.shareId.length === 0) return null;
  if (typeof value.programName !== 'string' || value.programName.trim().length === 0) return null;
  if (
    typeof value.importedAt !== 'number' ||
    !Number.isFinite(value.importedAt) ||
    value.importedAt < 0
  ) {
    return null;
  }
  const programId =
    typeof value.importedProgramId === 'string' && value.importedProgramId.length > 0
      ? value.importedProgramId
      : null;
  return {
    shareId: value.shareId,
    programName: value.programName,
    importedAt: value.importedAt,
    importedProgramId: programId,
  };
}

export function parseLocalShareImports(raw: string | null | undefined): LocalShareImports {
  if (typeof raw !== 'string' || raw.trim() === '') return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return {};
  }
  if (!isRecord(parsed) || parsed.version !== STORAGE_VERSION || !isRecord(parsed.imports)) {
    return {};
  }
  const imports: LocalShareImports = {};
  for (const [key, value] of Object.entries(parsed.imports)) {
    const record = parseRecord(value);
    if (record && record.shareId === key) imports[key] = record;
  }
  return imports;
}

function serializeImports(imports: LocalShareImports): string {
  const payload: StoredShareImports = { version: STORAGE_VERSION, imports };
  return JSON.stringify(payload);
}

export async function loadLocalShareImports(
  storage: StorageAdapter = asyncStorageAdapter
): Promise<LocalShareImports> {
  try {
    return parseLocalShareImports(await storage.getItem(SHARE_IMPORT_STORAGE_KEY));
  } catch {
    return {};
  }
}

export async function loadLocalShareImport(
  shareId: string | null | undefined,
  storage: StorageAdapter = asyncStorageAdapter
): Promise<LocalShareImportRecord | null> {
  if (!shareId) return null;
  const imports = await loadLocalShareImports(storage);
  return imports[shareId] ?? null;
}

export async function saveLocalShareImport(
  record: LocalShareImportRecord,
  storage: StorageAdapter = asyncStorageAdapter
): Promise<boolean> {
  try {
    const imports = await loadLocalShareImports(storage);
    imports[record.shareId] = record;
    await storage.setItem(SHARE_IMPORT_STORAGE_KEY, serializeImports(imports));
    return true;
  } catch {
    // Stockage local indisponible : la copie locale reste valide, seule la trace « déjà importé » manque.
    return false;
  }
}

/** Efface toutes les traces locales d'import (utilisé par « Effacer mes données »). */
export async function clearLocalShareImports(
  storage: StorageAdapter = asyncStorageAdapter
): Promise<boolean> {
  try {
    await storage.removeItem(SHARE_IMPORT_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}
