import * as SecureStore from 'expo-secure-store';

/**
 * Contrat minimal d'un stockage chiffré clé/valeur (expo-secure-store en prod,
 * backend en mémoire dans les tests).
 */
export interface SecureKeyValueBackend {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

export interface SecureChunkedStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

/** Marge sous la limite SecureStore (~2048 octets par valeur). */
export const SECURE_STORE_CHUNK_BYTES = 1800;

/** Borne du balayage des morceaux orphelins (`key.chunk.0` … `key.chunk.31`). */
const ORPHAN_CHUNK_SCAN_COUNT = 32;

const META_SUFFIX = '.meta';
const CHUNK_SUFFIX = '.chunk.';

function metaKey(key: string): string {
  return `${key}${META_SUFFIX}`;
}

function chunkKey(key: string, index: number): string {
  return `${key}${CHUNK_SUFFIX}${index}`;
}

function codePointByteLength(codePoint: number): number {
  if (codePoint <= 0x7f) return 1;
  if (codePoint <= 0x7ff) return 2;
  if (codePoint <= 0xffff) return 3;
  return 4;
}

/** Découpe une chaîne en morceaux dont la taille UTF-8 ne dépasse pas `maxBytes`. */
export function splitUtf8Chunks(value: string, maxBytes: number): string[] {
  if (maxBytes < 4) {
    throw new Error('La taille de morceau doit permettre un caractère UTF-8 complet.');
  }
  if (value.length === 0) return [''];
  const chunks: string[] = [];
  let current = '';
  let currentBytes = 0;
  for (const character of value) {
    const codePoint = character.codePointAt(0) ?? 0;
    const characterBytes = codePointByteLength(codePoint);
    if (currentBytes + characterBytes > maxBytes && current.length > 0) {
      chunks.push(current);
      current = '';
      currentBytes = 0;
    }
    current += character;
    currentBytes += characterBytes;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

function parseChunkCount(raw: string | null): number {
  if (raw === null) return 0;
  if (!/^\d+$/.test(raw)) return 0;
  const count = Number.parseInt(raw, 10);
  return Number.isInteger(count) && count > 0 ? count : 0;
}

/**
 * Adaptateur Supabase Auth sur SecureStore. Les valeurs dépassant la limite
 * (~2048 octets) sont réparties en morceaux suffixés `.chunk.N`, avec un
 * manifeste `.meta` contenant le nombre de morceaux. Une valeur courte reste
 * stockée directement sous sa clé.
 */
export function createSecureStoreAdapter(
  backend: SecureKeyValueBackend,
  chunkBytes: number = SECURE_STORE_CHUNK_BYTES
): SecureChunkedStorage {
  const readChunkCount = async (key: string): Promise<number> => {
    const raw = await backend.getItemAsync(metaKey(key));
    return parseChunkCount(raw);
  };

  const deleteChunkRange = async (
    key: string,
    from: number,
    toExclusive: number
  ): Promise<void> => {
    for (let index = from; index < toExclusive; index += 1) {
      await backend.deleteItemAsync(chunkKey(key, index));
    }
  };

  /** Supprime le manifeste et tous les morceaux connus ou orphelins (balayage borné). */
  const removeChunkArtifacts = async (key: string, count: number): Promise<void> => {
    await backend.deleteItemAsync(metaKey(key));
    await deleteChunkRange(key, 0, Math.max(count, ORPHAN_CHUNK_SCAN_COUNT));
  };

  return {
    async getItem(key: string): Promise<string | null> {
      const count = await readChunkCount(key);
      if (count > 0) {
        const parts = await Promise.all(
          Array.from({ length: count }, (_, index) => backend.getItemAsync(chunkKey(key, index)))
        );
        if (parts.some((part) => part === null)) {
          await removeChunkArtifacts(key, count);
          await backend.deleteItemAsync(key);
          return null;
        }
        return parts.join('');
      }
      return backend.getItemAsync(key);
    },

    async setItem(key: string, value: string): Promise<void> {
      let previousCount = 0;
      try {
        previousCount = await readChunkCount(key);
      } catch {
        previousCount = 0;
      }
      const chunks = splitUtf8Chunks(value, chunkBytes);
      if (chunks.length <= 1) {
        await backend.setItemAsync(key, value);
        await removeChunkArtifacts(key, previousCount);
        return;
      }
      for (let index = 0; index < chunks.length; index += 1) {
        await backend.setItemAsync(chunkKey(key, index), chunks[index]);
      }
      await backend.setItemAsync(metaKey(key), String(chunks.length));
      await backend.deleteItemAsync(key);
      await deleteChunkRange(key, chunks.length, Math.max(previousCount, ORPHAN_CHUNK_SCAN_COUNT));
    },

    async removeItem(key: string): Promise<void> {
      let previousCount = 0;
      try {
        previousCount = await readChunkCount(key);
      } catch {
        previousCount = 0;
      }
      await backend.deleteItemAsync(key);
      await removeChunkArtifacts(key, previousCount);
    },
  };
}

const secureStoreBackend: SecureKeyValueBackend = {
  getItemAsync: (key) =>
    SecureStore.getItemAsync(key, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK }),
  setItemAsync: (key, value) =>
    SecureStore.setItemAsync(key, value, {
      keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
    }),
  deleteItemAsync: (key) =>
    SecureStore.deleteItemAsync(key, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK }),
};

/** Adaptateur de session Supabase : stockage chiffré hors AsyncStorage. */
export const secureStoreAdapter = createSecureStoreAdapter(secureStoreBackend);
