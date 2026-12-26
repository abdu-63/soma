import { AuthService } from '@/auth';
import { defaultAppState } from '@/domain';
import {
  PRIVACY_POLICY_TYPE,
  PRIVACY_POLICY_VERSION,
  loadLocalConsentRecord,
  saveLocalConsentRecord,
} from '@/legal';
import { StateRepository, StateStore, stateStore } from '@/storage';
import { SYNC_ERROR_MESSAGES, SyncEngine } from '@/sync';

import { createFakeAuthClient, makeSession } from '../../test-utils/auth';
import { createMemoryStorage } from '../../test-utils/cloud';
import { makeConsentRecord } from '../../test-utils/legal';
import { createFakeSyncServer } from '../../test-utils/sync';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
  },
}));

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

async function settle(engine: SyncEngine): Promise<void> {
  for (let index = 0; index < 80; index += 1) {
    await tick();
    const snapshot = engine.getSnapshot();
    if (snapshot.userId && snapshot.status !== 'syncing') {
      await tick();
      return;
    }
  }
}

describe('SyncEngine — porte de consentement P1.5', () => {
  it('ne lance aucun appel réseau sans accord valide, puis synchronise après accord et bloque après retrait', async () => {
    stateStore.setState(defaultAppState());
    await stateStore.flush();
    const storage = createMemoryStorage();
    const server = createFakeSyncServer({ userId: 'user-1' });
    const fakeAuth = createFakeAuthClient(makeSession('alice@example.fr'));
    const auth = new AuthService(fakeAuth.client);
    await auth.init();
    const engine = new SyncEngine({
      client: server.client,
      storage,
      auth,
      debounceMs: 60_000,
    });
    try {
      engine.start();
      for (let index = 0; index < 10; index += 1) await tick();
      expect(engine.getSnapshot().userId).toBeNull();
      expect(server.mocks.getServerTime).not.toHaveBeenCalled();
      expect(server.mocks.pullUserSettings).not.toHaveBeenCalled();
      expect(server.mocks.pullPrograms).not.toHaveBeenCalled();
      expect(server.mocks.pullWorkoutLogs).not.toHaveBeenCalled();
      expect(server.mocks.pushUserSettings).not.toHaveBeenCalled();

      await saveLocalConsentRecord(makeConsentRecord(), storage);
      const accepted = await engine.syncNow();
      expect(accepted).toMatchObject({ ok: true });
      expect(engine.getSnapshot().userId).toBe('user-1');
      expect(server.mocks.pullUserSettings).toHaveBeenCalledTimes(1);
      const pullsAfterAccept = server.mocks.pullUserSettings.mock.calls.length;
      const pushesAfterAccept = server.mocks.pushUserSettings.mock.calls.length;

      await saveLocalConsentRecord(
        makeConsentRecord({ status: 'revoked', revokedAt: Date.now(), serverSynced: true }),
        storage
      );
      const blocked = await engine.syncNow();
      expect(blocked).toEqual({
        ok: false,
        reason: 'consent',
        error: SYNC_ERROR_MESSAGES.consent,
      });
      expect(server.mocks.pullUserSettings).toHaveBeenCalledTimes(pullsAfterAccept);
      expect(server.mocks.pushUserSettings).toHaveBeenCalledTimes(pushesAfterAccept);
    } finally {
      engine.dispose();
      await stateStore.flush();
    }
  });

  it('resynchronise avant le démarrage un accord en attente (hors ligne) et laisse le cycle se dérouler', async () => {
    const storage = createMemoryStorage();
    const server = createFakeSyncServer({ userId: 'user-1' });
    const store = new StateStore(new StateRepository(storage));
    store.setState(defaultAppState());
    await store.flush();
    await saveLocalConsentRecord(makeConsentRecord({ serverSynced: false }), storage);
    const fakeAuth = createFakeAuthClient(makeSession('alice@example.fr'));
    const auth = new AuthService(fakeAuth.client);
    await auth.init();
    const engine = new SyncEngine({
      client: server.client,
      storage,
      store,
      auth,
      debounceMs: 60_000,
    });
    try {
      engine.start();
      await settle(engine);
      expect(server.state.consents).toHaveLength(1);
      expect(server.state.consents[0]).toMatchObject({
        type: PRIVACY_POLICY_TYPE,
        version: PRIVACY_POLICY_VERSION,
        revoked_at: null,
      });
      expect((await loadLocalConsentRecord('user-1', storage))?.serverSynced).toBe(true);
      expect(engine.getSnapshot().userId).toBe('user-1');
    } finally {
      engine.dispose();
      await store.flush();
    }
  });

  it('resynchronise un retrait en attente avant le cycle et révoque toutes les versions actives', async () => {
    const storage = createMemoryStorage();
    const server = createFakeSyncServer({ userId: 'user-1' });
    const store = new StateStore(new StateRepository(storage));
    store.setState(defaultAppState());
    await store.flush();
    // Deux versions actives côté serveur (simule d'anciens accords).
    await server.client.insertConsent({
      user_id: 'user-1',
      type: PRIVACY_POLICY_TYPE,
      version: 'v0-2026-01-01',
      granted_at: '2026-01-01T00:00:00.000Z',
      document_url: null,
    });
    server.state.consents.push({
      id: 'srv-consent-old',
      user_id: 'user-1',
      type: PRIVACY_POLICY_TYPE,
      version: PRIVACY_POLICY_VERSION,
      granted_at: '2026-12-26T10:00:00.000Z',
      document_url: null,
      revoked_at: null,
      created_at: '2026-12-26T10:00:00.000Z',
    });
    await saveLocalConsentRecord(
      makeConsentRecord({
        status: 'revoked',
        revokedAt: Date.now(),
        serverSynced: false,
      }),
      storage
    );
    const fakeAuth = createFakeAuthClient(makeSession('alice@example.fr'));
    const auth = new AuthService(fakeAuth.client);
    await auth.init();
    const engine = new SyncEngine({
      client: server.client,
      storage,
      store,
      auth,
      debounceMs: 60_000,
    });
    try {
      engine.start();
      for (let index = 0; index < 20; index += 1) await tick();
      expect(server.state.consents.every((row) => row.revoked_at !== null)).toBe(true);
      expect(server.mocks.revokeConsent).toHaveBeenCalledWith(PRIVACY_POLICY_TYPE, null);
      expect((await loadLocalConsentRecord('user-1', storage))?.serverSynced).toBe(true);
      expect(auth.getState().status).toBe('signedOut');
      expect(engine.getSnapshot().userId).toBeNull();
    } finally {
      engine.dispose();
      await store.flush();
    }
  });

  it('détecte un retrait fait sur un autre appareil et bloque le cycle (deux appareils)', async () => {
    const server = createFakeSyncServer({ userId: 'user-1' });
    const consentRow = {
      user_id: 'user-1',
      type: PRIVACY_POLICY_TYPE,
      version: PRIVACY_POLICY_VERSION,
      granted_at: '2026-12-26T10:00:00.000Z',
      document_url: null,
    };
    await server.client.insertConsent(consentRow);

    const makeDevice = async (label: string) => {
      const storage = createMemoryStorage();
      const store = new StateStore(new StateRepository(storage));
      store.setState(defaultAppState());
      await store.flush();
      await saveLocalConsentRecord(makeConsentRecord(), storage);
      const fakeAuth = createFakeAuthClient(makeSession(`${label}@example.fr`));
      const auth = new AuthService(fakeAuth.client);
      await auth.init();
      const engine = new SyncEngine({
        client: server.client,
        storage,
        store,
        auth,
        debounceMs: 60_000,
      });
      engine.start();
      await settle(engine);
      return { engine, storage, store, auth };
    };

    const deviceA = await makeDevice('a');
    const deviceB = await makeDevice('b');
    try {
      expect(deviceA.engine.getSnapshot().userId).toBe('user-1');
      expect(deviceB.engine.getSnapshot().userId).toBe('user-1');

      // Retrait effectué depuis l'appareil A (ou n'importe quel autre client).
      await server.client.revokeConsent(PRIVACY_POLICY_TYPE, null);
      const pullsBefore = server.mocks.pullUserSettings.mock.calls.length;
      const pushesBefore = server.mocks.pushUserSettings.mock.calls.length;

      const result = await deviceB.engine.syncNow();
      expect(result).toEqual({
        ok: false,
        reason: 'consent',
        error: SYNC_ERROR_MESSAGES.consentRevoked,
      });
      expect(server.mocks.pullUserSettings).toHaveBeenCalledTimes(pullsBefore);
      expect(server.mocks.pushUserSettings).toHaveBeenCalledTimes(pushesBefore);
      expect(await loadLocalConsentRecord('user-1', deviceB.storage)).toMatchObject({
        status: 'revoked',
        serverSynced: true,
      });
      expect(deviceB.auth.getState().status).toBe('signedOut');
      expect(deviceB.engine.getSnapshot().userId).toBeNull();
      // L'appareil A n'a pas été affecté par le cycle bloqué de B.
      expect(deviceA.auth.getState().status).toBe('signedIn');
    } finally {
      deviceA.engine.dispose();
      deviceB.engine.dispose();
      await deviceA.store.flush();
      await deviceB.store.flush();
    }
  });
});
