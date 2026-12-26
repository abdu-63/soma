import {
  SYNC_DEVICE_STORAGE_KEY,
  SYNC_STORAGE_KEY,
  clearSyncUserState,
  loadSyncDeviceState,
  loadSyncUserState,
  loadSyncUserStates,
  parseSyncDeviceState,
  parseSyncUserStates,
  saveSyncDeviceState,
  saveSyncUserState,
  type SyncUserState,
} from '@/sync';

import { createMemoryStorage } from '../../test-utils/cloud';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
  },
}));

function userState(userId: string, overrides: Partial<SyncUserState> = {}): SyncUserState {
  return {
    userId,
    status: 'idle',
    baselineOwnerId: userId,
    baselineEpoch: 1,
    lastPulledAt: '2026-12-26T10:00:00.000Z',
    snapshot: { settings: 'fp-settings', programs: { 'prog-1': 'fp-prog' }, logs: {} },
    settingsRemindersSupported: true,
    bases: {
      settings: { revision: 1, updatedAt: '2026-12-26T10:00:00.000Z' },
      programs: {
        'prog-1': {
          revision: 2,
          updatedAt: '2026-12-26T10:00:00.000Z',
          name: 'Programme',
          position: 0,
          sessions: {},
          exercises: {},
        },
      },
      logs: {},
      syncedPrograms: { 'prog-1': true },
      syncedLogs: {},
    },
    outbox: [
      {
        entity: 'program',
        entityId: 'prog-1',
        kind: 'upsert',
        fingerprint: 'fp-prog-2',
        version: 1,
        updatedAt: 1000,
      },
    ],
    operationCounter: 1,
    lastError: null,
    lastSyncedAt: 1000,
    lastAttemptAt: 1000,
    attempts: 0,
    retryAt: null,
    counters: { pushed: 2, pulled: 3, conflicts: 1 },
    deferredProgramKeys: [],
    ...overrides,
  };
}

describe('syncStore — persistance de l’état de synchronisation', () => {
  it('sauvegarde et recharge l’outbox par utilisateur sans mélange', async () => {
    const storage = createMemoryStorage();
    const alice = userState('user-1');
    const bob = userState('user-2', {
      outbox: [],
      snapshot: { settings: 'fp-bob', programs: {}, logs: {} },
      bases: {
        settings: null,
        programs: {},
        logs: {},
        syncedPrograms: {},
        syncedLogs: {},
      },
      operationCounter: 0,
    });

    await saveSyncUserState(alice, storage);
    await saveSyncUserState(bob, storage);

    await expect(loadSyncUserStates(storage)).resolves.toEqual({
      'user-1': alice,
      'user-2': bob,
    });
    await expect(loadSyncUserState('user-1', storage)).resolves.toEqual(alice);
    await expect(loadSyncUserState('user-3', storage)).resolves.toBeNull();

    const raw = storage.values.get(SYNC_STORAGE_KEY);
    expect(raw).toBeDefined();
    expect(JSON.parse(raw ?? '{}')).toMatchObject({ version: 1 });
  });

  it('conserve l’outbox après relecture (« kill ») et ignore les entrées corrompues', async () => {
    const storage = createMemoryStorage();
    const state = userState('user-1');
    await saveSyncUserState(state, storage);
    const reloaded = parseSyncUserStates(storage.values.get(SYNC_STORAGE_KEY));
    expect(reloaded['user-1']?.outbox).toEqual(state.outbox);
    expect(reloaded['user-1']?.lastPulledAt).toBe(state.lastPulledAt);

    expect(parseSyncUserStates('pas-json')).toEqual({});
    expect(parseSyncUserStates(JSON.stringify({ version: 2, users: {} }))).toEqual({});
    expect(
      parseSyncUserStates(
        JSON.stringify({
          version: 1,
          users: {
            'user-1': { ...state, outbox: [{ entity: 'inconnue' }] },
            'user-2': state,
          },
        })
      )
    ).toEqual({});
  });

  it('purge l’état d’un utilisateur sans toucher les autres', async () => {
    const storage = createMemoryStorage();
    await saveSyncUserState(userState('user-1'), storage);
    await saveSyncUserState(userState('user-2'), storage);

    await clearSyncUserState('user-1', storage);
    await expect(loadSyncUserStates(storage)).resolves.toEqual({
      'user-2': userState('user-2'),
    });

    await clearSyncUserState('user-2', storage);
    expect(storage.values.has(SYNC_STORAGE_KEY)).toBe(false);
  });

  it('tolère un stockage illisible et gère l’état d’appareil (owner/epoch)', async () => {
    const failing = {
      getItem: jest.fn(async () => {
        throw new Error('storage indisponible');
      }),
      setItem: jest.fn(async () => undefined),
      removeItem: jest.fn(async () => undefined),
    };
    await expect(loadSyncUserStates(failing)).resolves.toEqual({});
    await expect(loadSyncUserState('user-1', failing)).resolves.toBeNull();
    await expect(saveSyncUserState(userState('user-1'), failing)).resolves.toBeUndefined();
    await expect(loadSyncDeviceState(failing)).resolves.toEqual({ ownerUserId: null, epoch: 0 });
    await expect(
      saveSyncDeviceState({ ownerUserId: 'user-1', epoch: 2 }, failing)
    ).resolves.toBeUndefined();

    const storage = createMemoryStorage();
    await saveSyncDeviceState({ ownerUserId: 'user-1', epoch: 2 }, storage);
    expect(storage.values.has(SYNC_DEVICE_STORAGE_KEY)).toBe(true);
    await expect(loadSyncDeviceState(storage)).resolves.toEqual({
      ownerUserId: 'user-1',
      epoch: 2,
    });
    expect(parseSyncDeviceState('{invalide')).toEqual({ ownerUserId: null, epoch: 0 });
    expect(
      parseSyncDeviceState(JSON.stringify({ version: 1, ownerUserId: null, epoch: 3 }))
    ).toEqual({ ownerUserId: null, epoch: 3 });
  });
});
