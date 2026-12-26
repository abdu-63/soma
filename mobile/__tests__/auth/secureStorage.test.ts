import {
  createSecureStoreAdapter,
  SECURE_STORE_CHUNK_BYTES,
  splitUtf8Chunks,
  type SecureKeyValueBackend,
} from '@/auth';

function utf8Length(value: string): number {
  return Buffer.byteLength(value, 'utf8');
}

function createFakeBackend(limitBytes = 2048) {
  const values = new Map<string, string>();
  const backend: SecureKeyValueBackend = {
    getItemAsync: jest.fn(async (key: string) => values.get(key) ?? null),
    setItemAsync: jest.fn(async (key: string, value: string) => {
      if (utf8Length(value) > limitBytes) {
        throw new Error('Valeur trop grande pour SecureStore');
      }
      values.set(key, value);
    }),
    deleteItemAsync: jest.fn(async (key: string) => {
      values.delete(key);
    }),
  };
  return { values, backend };
}

describe('Adaptateur SecureStore découpé', () => {
  it('stocke une petite valeur directement sous sa clé puis la supprime', async () => {
    const { values, backend } = createFakeBackend();
    const adapter = createSecureStoreAdapter(backend);
    const key = 'sb-soma-auth-token';

    await adapter.setItem(key, '{"token":"court"}');

    expect(values.size).toBe(1);
    expect(values.has(key)).toBe(true);
    await expect(adapter.getItem(key)).resolves.toBe('{"token":"court"}');

    await adapter.removeItem(key);
    expect(values.size).toBe(0);
    await expect(adapter.getItem(key)).resolves.toBeNull();
  });

  it('découpe une valeur de plus de 2048 octets en morceaux lisibles et la supprime', async () => {
    const { values, backend } = createFakeBackend(2048);
    const adapter = createSecureStoreAdapter(backend);
    const key = 'sb-soma-auth-token';
    const value = JSON.stringify({
      access_token: 'a'.repeat(2600),
      refresh_token: 'b'.repeat(1400),
      user: { email: 'alice@example.fr' },
    });
    expect(utf8Length(value)).toBeGreaterThan(2048);

    await adapter.setItem(key, value);

    expect(values.size).toBeGreaterThan(1);
    for (const stored of values.values()) {
      expect(utf8Length(stored)).toBeLessThanOrEqual(SECURE_STORE_CHUNK_BYTES);
    }
    expect(values.has(key)).toBe(false);
    await expect(adapter.getItem(key)).resolves.toBe(value);

    await adapter.removeItem(key);
    expect(values.size).toBe(0);
    await expect(adapter.getItem(key)).resolves.toBeNull();
  });

  it('écrase proprement une ancienne valeur découpée par une autre, puis par une courte', async () => {
    const { values, backend } = createFakeBackend(2048);
    const adapter = createSecureStoreAdapter(backend);
    const key = 'sb-soma-auth-token';
    const largeA = `A${'x'.repeat(4500)}`;
    const largeB = `B${'y'.repeat(6000)}`;

    await adapter.setItem(key, largeA);
    await adapter.setItem(key, largeB);

    await expect(adapter.getItem(key)).resolves.toBe(largeB);
    const keysAfterLargeB = [...values.keys()];
    expect(keysAfterLargeB.some((storedKey) => storedKey.endsWith('.chunk.7'))).toBe(false);

    await adapter.setItem(key, 'petite-valeur');
    expect(values.size).toBe(1);
    await expect(adapter.getItem(key)).resolves.toBe('petite-valeur');

    await adapter.setItem(key, largeA);
    await expect(adapter.getItem(key)).resolves.toBe(largeA);
    await adapter.removeItem(key);
    expect(values.size).toBe(0);
  });

  it('ne coupe jamais un caractère UTF-8 multi-octets et conserve le contenu exact', async () => {
    const { values, backend } = createFakeBackend(2048);
    const adapter = createSecureStoreAdapter(backend, 64);
    const key = 'sb-soma-auth-token';
    const value = 'é😀àü'.repeat(400);
    expect(utf8Length(value)).toBeGreaterThan(2048);

    await adapter.setItem(key, value);

    for (const stored of values.values()) {
      expect(utf8Length(stored)).toBeLessThanOrEqual(64);
      expect(stored).not.toContain('\uFFFD');
    }
    await expect(adapter.getItem(key)).resolves.toBe(value);
  });

  it('retourne null et nettoie si un morceau manque', async () => {
    const { values, backend } = createFakeBackend(2048);
    const adapter = createSecureStoreAdapter(backend);
    const key = 'sb-soma-auth-token';
    await adapter.setItem(key, 'z'.repeat(5000));
    const firstChunk = [...values.keys()].find((storedKey) => storedKey.endsWith('.chunk.0'));
    expect(firstChunk).toBeDefined();
    if (firstChunk) values.delete(firstChunk);

    await expect(adapter.getItem(key)).resolves.toBeNull();
    expect(values.size).toBe(0);
  });

  it('purge les morceaux orphelins sans manifeste .meta', async () => {
    const { values, backend } = createFakeBackend(2048);
    const adapter = createSecureStoreAdapter(backend);
    const key = 'sb-soma-auth-token';
    values.set(`${key}.chunk.0`, 'orphelin-0');
    values.set(`${key}.chunk.5`, 'orphelin-5');
    values.set(`${key}.chunk.31`, 'orphelin-31');

    await adapter.setItem(key, 'courte-valeur');

    expect(values.has(`${key}.chunk.0`)).toBe(false);
    expect(values.has(`${key}.chunk.5`)).toBe(false);
    expect(values.has(`${key}.chunk.31`)).toBe(false);
    await expect(adapter.getItem(key)).resolves.toBe('courte-valeur');

    values.set(`${key}.chunk.7`, 'orphelin-7');
    values.set(`${key}.chunk.31`, 'orphelin-31');
    await adapter.removeItem(key);

    expect(values.size).toBe(0);
  });

  it('découpe une chaîne vide ou courte sans perte', () => {
    expect(splitUtf8Chunks('', 10)).toEqual(['']);
    expect(splitUtf8Chunks('abc', 10)).toEqual(['abc']);
    expect(splitUtf8Chunks('abcdef', 4)).toEqual(['abcd', 'ef']);
  });
});
