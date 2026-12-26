import { ACCOUNT_PRIVACY_ERRORS, AccountCloudService, deleteOwnAccountOnServer } from '@/cloud';
import {
  CONSENT_STORAGE_KEY,
  PRIVACY_POLICY_TYPE,
  PRIVACY_POLICY_VERSION,
  loadLocalConsentRecord,
  parseLocalConsentRecords,
  saveLocalConsentRecord,
} from '@/legal';
import { defaultAppState } from '@/domain';

import { createFakeAccountCloud, createMemoryStorage } from '../../test-utils/cloud';
import { makeConsentRecord } from '../../test-utils/legal';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
  },
}));

const NOW = Date.UTC(2026, 11, 26, 12, 0, 0);

describe('AccountCloudService — consentement P1.5', () => {
  it('enregistre localement l’accord et l’insère dans consents avec type, version et date', async () => {
    const fake = createFakeAccountCloud();
    const storage = createMemoryStorage();
    const service = new AccountCloudService(fake.client, { storage, now: () => NOW });

    const result = await service.acceptConsent();

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.serverSynced).toBe(true);
    expect(result.record).toMatchObject({
      userId: 'user-1',
      type: PRIVACY_POLICY_TYPE,
      version: PRIVACY_POLICY_VERSION,
      status: 'granted',
      grantedAt: NOW,
      revokedAt: null,
      serverSynced: true,
    });
    expect(fake.mocks.insertConsent).toHaveBeenCalledTimes(1);
    expect(fake.mocks.insertConsent).toHaveBeenCalledWith({
      user_id: 'user-1',
      type: PRIVACY_POLICY_TYPE,
      version: PRIVACY_POLICY_VERSION,
      granted_at: new Date(NOW).toISOString(),
      document_url: null,
    });
    expect(fake.state.consents).toHaveLength(1);
    expect(fake.state.consents[0]).toMatchObject({
      user_id: 'user-1',
      type: PRIVACY_POLICY_TYPE,
      version: PRIVACY_POLICY_VERSION,
      granted_at: new Date(NOW).toISOString(),
      revoked_at: null,
    });
    const stored = parseLocalConsentRecords(storage.values.get(CONSENT_STORAGE_KEY) ?? '')[
      'user-1'
    ];
    expect(stored).toMatchObject({ status: 'granted', grantedAt: NOW, serverSynced: true });
  });

  it('conserve l’accord local si le serveur est injoignable puis le resynchronise', async () => {
    const fake = createFakeAccountCloud();
    const storage = createMemoryStorage();
    const service = new AccountCloudService(fake.client, { storage, now: () => NOW });
    fake.mocks.insertConsent.mockResolvedValueOnce({
      data: null,
      error: { status: 0, message: 'Network request failed' },
    });

    const result = await service.acceptConsent();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.serverSynced).toBe(false);
    expect(result.serverError).toBe(ACCOUNT_PRIVACY_ERRORS.network);
    expect((await loadLocalConsentRecord('user-1', storage))?.serverSynced).toBe(false);

    const synced = await service.syncPendingConsent('user-1');
    expect(synced?.serverSynced).toBe(true);
    expect(fake.mocks.insertConsent).toHaveBeenCalledTimes(2);
    expect(fake.state.consents).toHaveLength(1);
  });

  it('refuse l’accord sans session ou sans client configuré', async () => {
    const storage = createMemoryStorage();
    const noClient = new AccountCloudService(null, { storage, now: () => NOW });
    expect(await noClient.acceptConsent()).toEqual({
      ok: false,
      error: ACCOUNT_PRIVACY_ERRORS.unconfigured,
    });
    expect(noClient.isConfigured()).toBe(false);

    const fake = createFakeAccountCloud({ userId: null });
    const noSession = new AccountCloudService(fake.client, { storage, now: () => NOW });
    expect(await noSession.acceptConsent()).toEqual({
      ok: false,
      error: ACCOUNT_PRIVACY_ERRORS.sessionMissing,
    });
    expect(fake.mocks.insertConsent).not.toHaveBeenCalled();
  });

  it('retire le consentement localement et côté serveur (RPC) puis permet un ré-accord', async () => {
    const fake = createFakeAccountCloud();
    const storage = createMemoryStorage();
    const service = new AccountCloudService(fake.client, { storage, now: () => NOW });
    await service.acceptConsent();

    const withdrawn = await service.revokeConsent();
    expect(withdrawn.ok).toBe(true);
    if (!withdrawn.ok) return;
    expect(withdrawn.serverRevoked).toBe(true);
    expect(withdrawn.record).toMatchObject({
      status: 'revoked',
      revokedAt: NOW,
      serverSynced: true,
    });
    expect(withdrawn.serverRevoked).toBe(true);
    expect(withdrawn.serverUpdated).toBe(1);
    expect(withdrawn.serverConfirmed).toBe(true);
    expect(fake.mocks.revokeConsent).toHaveBeenCalledWith(PRIVACY_POLICY_TYPE, null);
    expect(fake.state.consents[0]?.revoked_at).not.toBeNull();
    expect((await loadLocalConsentRecord('user-1', storage))?.status).toBe('revoked');

    const reaccepted = await service.acceptConsent();
    expect(reaccepted.ok).toBe(true);
    expect(fake.state.consents).toHaveLength(1);
    expect(fake.state.consents[0]?.revoked_at).toBeNull();
  });

  it('enregistre le retrait local même si le serveur échoue puis le resynchronise', async () => {
    const fake = createFakeAccountCloud();
    const storage = createMemoryStorage();
    await saveLocalConsentRecord(makeConsentRecord(), storage);
    const service = new AccountCloudService(fake.client, { storage, now: () => NOW });
    fake.mocks.revokeConsent.mockRejectedValueOnce(new Error('offline'));

    const result = await service.revokeConsent();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.serverRevoked).toBe(false);
    expect(result.serverConfirmed).toBe(false);
    expect(result.record).toMatchObject({ status: 'revoked', serverSynced: false });
    expect((await loadLocalConsentRecord('user-1', storage))?.status).toBe('revoked');

    const synced = await service.syncPendingConsent('user-1');
    expect(synced).toMatchObject({ status: 'revoked', serverSynced: true });
    expect(fake.mocks.revokeConsent).toHaveBeenCalledWith(PRIVACY_POLICY_TYPE, null);
    expect(fake.state.consents[0]?.revoked_at).not.toBeNull();
  });

  it('adapte le résultat quand aucune version active n’est révoquée côté serveur (updated = 0)', async () => {
    const fake = createFakeAccountCloud();
    const storage = createMemoryStorage();
    const service = new AccountCloudService(fake.client, { storage, now: () => NOW });
    const result = await service.revokeConsent();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.serverRevoked).toBe(false);
    expect(result.serverUpdated).toBe(0);
    expect(result.serverConfirmed).toBe(true);
    expect(result.record.serverSynced).toBe(true);
  });

  it('accepte une nouvelle version et révoque les versions antérieures côté serveur', async () => {
    const fake = createFakeAccountCloud();
    const storage = createMemoryStorage();
    const old = makeConsentRecord({
      version: 'v0-2026-01-01',
      grantedAt: NOW - 10_000,
      serverSynced: true,
    });
    await saveLocalConsentRecord(old, storage);
    fake.state.consents.push({
      id: 'consent-old',
      user_id: 'user-1',
      type: old.type,
      version: old.version,
      granted_at: new Date(old.grantedAt).toISOString(),
      document_url: old.documentUrl,
      revoked_at: null,
      created_at: new Date(old.grantedAt).toISOString(),
    });
    const service = new AccountCloudService(fake.client, { storage, now: () => NOW });

    const accepted = await service.acceptConsent();
    expect(accepted.ok).toBe(true);
    expect(fake.state.consents).toHaveLength(2);
    expect(
      fake.state.consents.find((row) => row.version === 'v0-2026-01-01')?.revoked_at
    ).not.toBeNull();
    expect(
      fake.state.consents.find((row) => row.version === PRIVACY_POLICY_VERSION)?.revoked_at
    ).toBeNull();
    expect(await loadLocalConsentRecord('user-1', storage)).toMatchObject({
      version: PRIVACY_POLICY_VERSION,
      status: 'granted',
      serverSynced: true,
    });
  });

  it('resynchronise la preuve locale du compte connecté (démarrage / arrière-plan)', async () => {
    const fake = createFakeAccountCloud();
    const storage = createMemoryStorage();
    const pending = makeConsentRecord({ serverSynced: false });
    await saveLocalConsentRecord(pending, storage);
    const service = new AccountCloudService(fake.client, { storage, now: () => NOW });

    const synced = await service.syncPendingConsentForCurrentUser();
    expect(synced).toMatchObject({ status: 'granted', serverSynced: true });
    expect(fake.mocks.insertConsent).toHaveBeenCalledTimes(1);
    expect(fake.state.consents).toHaveLength(1);
  });

  it('bloque l’import local vers le compte sans consentement valide', async () => {
    const fake = createFakeAccountCloud();
    const storage = createMemoryStorage();
    const service = new AccountCloudService(fake.client, { storage, now: () => NOW });
    const linked = await service.linkLocalData(defaultAppState());
    expect(linked).toEqual({ ok: false, error: ACCOUNT_PRIVACY_ERRORS.consentRequired });
    expect(fake.mocks.upsertUserSettings).not.toHaveBeenCalled();
  });

  it('purge la preuve locale de consentement lors de la suppression du compte', async () => {
    const fake = createFakeAccountCloud();
    const storage = createMemoryStorage();
    await saveLocalConsentRecord(makeConsentRecord(), storage);
    const deleted = await deleteOwnAccountOnServer({ client: fake.client, storage });
    expect(deleted).toEqual({ ok: true });
    expect(await loadLocalConsentRecord('user-1', storage)).toBeNull();
    expect(storage.values.has(CONSENT_STORAGE_KEY)).toBe(false);
  });

  it('récupère un instantané cloud pour l’export ou une erreur classée', async () => {
    const fake = createFakeAccountCloud();
    const storage = createMemoryStorage();
    const service = new AccountCloudService(fake.client, { storage, now: () => NOW });
    await service.acceptConsent();
    const ok = await service.fetchCloudExport();
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.data.consents).toHaveLength(1);
      expect(ok.data.consents[0]?.version).toBe(PRIVACY_POLICY_VERSION);
    }

    fake.mocks.fetchExportData.mockResolvedValueOnce({
      data: null,
      error: { status: 0, message: 'Network request failed' },
    });
    expect(await service.fetchCloudExport()).toEqual({
      ok: false,
      error: ACCOUNT_PRIVACY_ERRORS.network,
    });
  });
});
