import {
  consentStorageValue,
  createGrantedConsentStorage,
  makeConsentRecord,
} from '../../test-utils/legal';
import { createMemoryStorage } from '../../test-utils/cloud';
import {
  SHARE_DEFAULT_TTL_DAYS,
  SHARE_ERRORS,
  SHARE_IMPORT_STORAGE_KEY,
  ShareService,
  buildSharePreviewDetails,
  formatShareCode,
  loadLocalShareImport,
  parseLocalShareImports,
  saveLocalShareImport,
  type ShareProgramSource,
} from '@/share';
import { CONSENT_STORAGE_KEY } from '@/legal';

import { SAMPLE_PAYLOAD, createFakeShareCloud, sha256Hex } from '../../test-utils/share';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
  },
}));

const NOW = Date.UTC(2026, 11, 26, 12, 0, 0);
const SITE = 'https://soma.example.fr';

const PROGRAM: ShareProgramSource = {
  id: 'prog-local-1',
  name: 'Programme partagé',
  sessions: SAMPLE_PAYLOAD.sessions.map((session) => ({
    name: session.name,
    exercises: session.exercises.map((exercise) => ({ ...exercise })),
  })),
};

function setup(
  options: { userId?: string | null; storage?: ReturnType<typeof createMemoryStorage> } = {}
) {
  const fake = createFakeShareCloud({
    userId: options.userId === undefined ? 'user-1' : options.userId,
    now: () => NOW,
  });
  const storage = options.storage ?? createGrantedConsentStorage({}, 'user-1', NOW);
  const service = new ShareService(fake.client, {
    storage,
    now: () => NOW,
    siteUrl: SITE,
  });
  return { fake, storage, service };
}

describe('ShareService — création de lien (P4.1b)', () => {
  it('crée un lien vers un instantané : RPC appelée, jeton haché côté serveur, jamais stocké en clair', async () => {
    const { fake, storage, service } = setup();
    const result = await service.createShare(PROGRAM);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const share = result.share;
    expect(share.id).toBe(fake.state.shares[0]?.id);
    expect(share.token).toMatch(/^[0-9a-f]{32}$/);
    expect(share.code).toBe(formatShareCode(share.token));
    expect(share.link).toBe(`${SITE}/share.html?t=${share.token}`);
    expect(share.message).toContain(share.link);
    expect(share.message).toContain(share.code);
    expect(share.programName).toBe('Programme partagé');
    expect(share.expiresAt).toBe(new Date(NOW + SHARE_DEFAULT_TTL_DAYS * 86_400_000).toISOString());

    expect(fake.mocks.createShare).toHaveBeenCalledTimes(1);
    expect(fake.mocks.createShare).toHaveBeenCalledWith({
      payload: SAMPLE_PAYLOAD,
      expiresAt: share.expiresAt,
      programKey: 'prog-local-1',
    });
    const row = fake.state.shares[0];
    expect(row?.token_hash).toBe(sha256Hex(share.token));
    expect(row?.payload).toEqual(SAMPLE_PAYLOAD);
    expect(JSON.stringify(fake.state)).not.toContain(share.token);
    // Le stockage local ne contient jamais le jeton ni le payload.
    for (const value of storage.values.values()) {
      expect(value).not.toContain(share.token);
      expect(value).not.toContain('Programme partagé');
    }
  });

  it('utilise le repli soma://share/<token> sans site configuré et respecte une durée personnalisée', async () => {
    const fake = createFakeShareCloud({ userId: 'user-1', now: () => NOW });
    const storage = createGrantedConsentStorage({}, 'user-1', NOW);
    const service = new ShareService(fake.client, { storage, now: () => NOW, siteUrl: null });
    const result = await service.createShare(PROGRAM, { expiresInDays: 90 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.share.link).toBe(`soma://share/${result.share.token}`);
    expect(result.share.expiresAt).toBe(new Date(NOW + 90 * 86_400_000).toISOString());
  });

  it('refuse une durée de validité invalide sans appeler le serveur', async () => {
    const { fake, service } = setup();
    for (const expiresInDays of [0, 366, 1.5]) {
      const result = await service.createShare(PROGRAM, { expiresInDays });
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.code).toBe('create_failed');
    }
    expect(fake.mocks.createShare).not.toHaveBeenCalled();
  });

  it('exige un client configuré, un compte connecté et un consentement P1.5 valide', async () => {
    const unconfigured = new ShareService(null);
    expect(await unconfigured.createShare(PROGRAM)).toMatchObject({
      ok: false,
      code: 'unconfigured',
      error: SHARE_ERRORS.unconfigured,
    });

    const signedOutFake = createFakeShareCloud({ userId: null, now: () => NOW });
    const signedOut = new ShareService(signedOutFake.client, {
      storage: createGrantedConsentStorage({}, 'user-1', NOW),
      now: () => NOW,
    });
    expect(await signedOut.createShare(PROGRAM)).toMatchObject({
      ok: false,
      code: 'not_signed_in',
      error: SHARE_ERRORS.notSignedIn,
    });
    expect(signedOutFake.mocks.createShare).not.toHaveBeenCalled();

    const noConsent = setup({ storage: createMemoryStorage() });
    expect(await noConsent.service.createShare(PROGRAM)).toMatchObject({
      ok: false,
      code: 'consent_required',
      error: SHARE_ERRORS.consentRequired,
    });
    expect(noConsent.fake.mocks.createShare).not.toHaveBeenCalled();

    const revokedStorage = createMemoryStorage({
      [CONSENT_STORAGE_KEY]: consentStorageValue(
        makeConsentRecord({ status: 'revoked', revokedAt: NOW - 1000 }),
        {}
      ),
    });
    const revoked = setup({ storage: revokedStorage });
    expect(await revoked.service.createShare(PROGRAM)).toMatchObject({
      ok: false,
      code: 'consent_required',
    });
    expect(revoked.fake.mocks.createShare).not.toHaveBeenCalled();

    const oldVersionStorage = createMemoryStorage({
      [CONSENT_STORAGE_KEY]: consentStorageValue(
        makeConsentRecord({ version: 'v0-2025-01-01' }),
        {}
      ),
    });
    const oldVersion = setup({ storage: oldVersionStorage });
    expect(await oldVersion.service.createShare(PROGRAM)).toMatchObject({
      ok: false,
      code: 'consent_required',
    });
  });

  it('resynchronise un consentement local non confirmé côté serveur avant de créer', async () => {
    const storage = createMemoryStorage({
      [CONSENT_STORAGE_KEY]: consentStorageValue(makeConsentRecord({ serverSynced: false }), {}),
    });
    const fake = createFakeShareCloud({ userId: 'user-1', now: () => NOW });
    const syncPendingConsent = jest.fn(async () => undefined);
    const service = new ShareService(fake.client, {
      storage,
      now: () => NOW,
      siteUrl: SITE,
      syncPendingConsent,
    });
    const result = await service.createShare(PROGRAM);
    expect(result.ok).toBe(true);
    expect(syncPendingConsent).toHaveBeenCalledWith('user-1');
    expect(fake.mocks.createShare).toHaveBeenCalledTimes(1);
  });

  it('refuse un programme vide ou sans exercice du catalogue', async () => {
    const { fake, service } = setup();
    const empty = await service.createShare({
      id: 'prog-vide',
      name: 'Vide',
      sessions: [{ name: 'Séance A', exercises: [] }],
    });
    expect(empty.ok).toBe(false);
    if (empty.ok) return;
    expect(empty.code).toBe('invalid_program');
    expect(fake.mocks.createShare).not.toHaveBeenCalled();
  });

  it('mappe les erreurs serveur : consentement, permission, réseau, payload, générique, exception', async () => {
    const { fake, service } = setup();

    fake.mocks.createShare.mockResolvedValueOnce({
      data: null,
      error: { code: '42501', message: 'Consentement requis pour partager un programme' },
    });
    expect(await service.createShare(PROGRAM)).toMatchObject({
      ok: false,
      code: 'consent_required',
    });

    fake.mocks.createShare.mockResolvedValueOnce({
      data: null,
      error: { code: '42501', message: 'permission denied for function soma_create_share' },
    });
    expect(await service.createShare(PROGRAM)).toMatchObject({
      ok: false,
      code: 'permission',
      error: SHARE_ERRORS.permission,
    });

    fake.mocks.createShare.mockResolvedValueOnce({
      data: null,
      error: { status: 0, message: 'Network request failed' },
    });
    expect(await service.createShare(PROGRAM)).toMatchObject({
      ok: false,
      code: 'network',
      error: SHARE_ERRORS.network,
    });

    fake.mocks.createShare.mockResolvedValueOnce({
      data: null,
      error: { code: '22023', message: 'Programme invalide' },
    });
    expect(await service.createShare(PROGRAM)).toMatchObject({
      ok: false,
      code: 'invalid_program',
    });

    fake.mocks.createShare.mockResolvedValueOnce({
      data: null,
      error: { code: 'XX000', message: 'boom' },
    });
    expect(await service.createShare(PROGRAM)).toMatchObject({
      ok: false,
      code: 'create_failed',
      error: SHARE_ERRORS.createFailed,
    });

    fake.mocks.createShare.mockRejectedValueOnce(new Error('Network request failed'));
    expect(await service.createShare(PROGRAM)).toMatchObject({
      ok: false,
      code: 'network',
    });

    fake.mocks.createShare.mockResolvedValueOnce({
      data: {
        shareId: 'share-x',
        token: 'pas-un-jeton',
        programName: 'Programme partagé',
        programKey: null,
        createdAt: new Date(NOW).toISOString(),
        expiresAt: null,
      },
      error: null,
    });
    expect(await service.createShare(PROGRAM)).toMatchObject({
      ok: false,
      code: 'create_failed',
    });
  });

  it('expose l’état d’accès (non configuré, non connecté, consentement, autorisé)', async () => {
    const unconfigured = new ShareService(null);
    expect(await unconfigured.getAccessState()).toEqual({
      allowed: false,
      reason: 'not_configured',
    });

    const signedOut = setup({ userId: null });
    expect(await signedOut.service.getAccessState()).toEqual({
      allowed: false,
      reason: 'not_signed_in',
    });

    const noConsent = setup({ storage: createMemoryStorage() });
    expect(await noConsent.service.getAccessState()).toEqual({
      allowed: false,
      reason: 'consent_required',
    });

    const allowed = setup();
    expect(await allowed.service.getAccessState()).toEqual({ allowed: true, userId: 'user-1' });
  });
});

describe('ShareService — résolution et aperçu (P4.2)', () => {
  it('résout un code court ou un lien et prépare l’aperçu sans compte', async () => {
    const { fake, service } = setup({ userId: null });
    const seeded = fake.seedShare({ expiresAt: new Date(NOW + 86_400_000).toISOString() });

    for (const input of [
      formatShareCode(seeded.token),
      `soma://share/${seeded.token}`,
      `${SITE}/share.html?t=${seeded.token}`,
    ]) {
      const result = await service.resolveShare(input);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.preview).toMatchObject({
        token: seeded.token,
        shareId: seeded.shareId,
        programName: SAMPLE_PAYLOAD.programName,
        alreadyImported: false,
        payload: SAMPLE_PAYLOAD,
      });
      expect(result.preview.details).toEqual(buildSharePreviewDetails(SAMPLE_PAYLOAD));
      expect(result.preview.details.exerciseCount).toBe(3);
      expect(result.preview.details.setCount).toBe(10);
    }
    expect(fake.mocks.resolveShare).toHaveBeenCalledWith(seeded.token);
    expect(fake.mocks.getShareImport).not.toHaveBeenCalled();
  });

  it('rejette une saisie malformée sans appeler le serveur', async () => {
    const { fake, service } = setup();
    expect(await service.resolveShare('bonjour')).toMatchObject({
      ok: false,
      code: 'malformed_link',
      error: SHARE_ERRORS.malformedLink,
    });
    expect(await service.resolveShare('   ')).toMatchObject({
      ok: false,
      code: 'malformed_link',
    });
    expect(fake.mocks.resolveShare).not.toHaveBeenCalled();
  });

  it('renvoie la même erreur générique pour un jeton inconnu, expiré ou révoqué', async () => {
    const { fake, service } = setup({ userId: null });
    const unknown = await service.resolveShare('0'.repeat(32));
    expect(unknown).toMatchObject({
      ok: false,
      code: 'invalid_link',
      error: SHARE_ERRORS.invalidLink,
    });

    const expired = fake.seedShare({ expiresAt: new Date(NOW - 1_000).toISOString() });
    const expiredResult = await service.resolveShare(expired.token);
    expect(expiredResult).toMatchObject({
      ok: false,
      code: 'invalid_link',
      error: SHARE_ERRORS.invalidLink,
    });

    const revoked = fake.seedShare({ revokedAt: new Date(NOW - 1_000).toISOString() });
    const revokedResult = await service.resolveShare(revoked.token);
    expect(revokedResult).toMatchObject({
      ok: false,
      code: 'invalid_link',
      error: SHARE_ERRORS.invalidLink,
    });
    expect(unknown).toEqual(expiredResult);
    expect(expiredResult).toEqual(revokedResult);
  });

  it('gère les erreurs réseau, serveur, client absent et payload serveur invalide', async () => {
    const { fake, service } = setup();
    const seeded = fake.seedShare();

    fake.mocks.resolveShare.mockResolvedValueOnce({
      data: null,
      error: { status: 0, message: 'Network request failed' },
    });
    expect(await service.resolveShare(seeded.token)).toMatchObject({
      ok: false,
      code: 'network',
      error: SHARE_ERRORS.network,
    });

    fake.mocks.resolveShare.mockRejectedValueOnce(new Error('Network request failed'));
    expect(await service.resolveShare(seeded.token)).toMatchObject({ ok: false, code: 'network' });

    fake.mocks.resolveShare.mockResolvedValueOnce({
      data: null,
      error: { code: 'XX000', message: 'boom' },
    });
    expect(await service.resolveShare(seeded.token)).toMatchObject({
      ok: false,
      code: 'invalid_link',
    });

    fake.mocks.resolveShare.mockResolvedValueOnce({
      data: {
        shareId: 'share-invalide',
        programName: 'Invalide',
        payload: { version: 1, programName: 'Invalide', sessions: [] },
        createdAt: new Date(NOW).toISOString(),
        expiresAt: null,
      },
      error: null,
    });
    expect(await service.resolveShare(seeded.token)).toMatchObject({
      ok: false,
      code: 'invalid_link',
    });

    const unconfigured = new ShareService(null);
    expect(await unconfigured.resolveShare(formatShareCode(seeded.token))).toMatchObject({
      ok: false,
      code: 'unconfigured',
    });
  });

  it('signale « déjà importé » depuis le stockage local ou la trace serveur du compte', async () => {
    const { fake, service, storage } = setup();
    const seeded = fake.seedShare();

    await saveLocalShareImport(
      {
        shareId: seeded.shareId,
        programName: 'Programme partagé',
        importedAt: NOW - 5000,
        importedProgramId: 'prog-importe',
      },
      storage
    );
    const localResult = await service.resolveShare(seeded.token);
    expect(localResult.ok).toBe(true);
    if (!localResult.ok) return;
    expect(localResult.preview.alreadyImported).toBe(true);
    expect(localResult.preview.token).toBe(seeded.token);

    const other = setup();
    const second = other.fake.seedShare();
    other.fake.state.imports.push({
      id: 'import-serveur',
      share_id: second.shareId,
      user_id: 'user-1',
      source_program_name: 'Programme partagé',
      imported_at: new Date(NOW - 2000).toISOString(),
    });
    const remoteResult = await other.service.resolveShare(second.token);
    expect(remoteResult.ok).toBe(true);
    if (!remoteResult.ok) return;
    expect(remoteResult.preview.alreadyImported).toBe(true);
    const stored = parseLocalShareImports(other.storage.values.get(SHARE_IMPORT_STORAGE_KEY) ?? '');
    expect(stored[second.shareId]).toMatchObject({
      shareId: second.shareId,
      programName: 'Programme partagé',
      importedAt: NOW - 2000,
    });
  });
});

describe('ShareService — import en copie, liste et révocation (P4.2 / P4.3)', () => {
  it('trace l’import localement et côté serveur (idempotent, best-effort si révoqué)', async () => {
    const { fake, service, storage } = setup();
    const seeded = fake.seedShare();
    const resolved = await service.resolveShare(seeded.token);
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;

    const first = await service.completeImport(resolved.preview, 'prog-importe');
    expect(first).toEqual({ localRecorded: true, serverRecorded: true });
    const record = await loadLocalShareImport(seeded.shareId, storage);
    expect(record).toMatchObject({
      shareId: seeded.shareId,
      programName: 'Programme partagé',
      importedAt: NOW,
      importedProgramId: 'prog-importe',
    });
    expect(fake.state.imports).toHaveLength(1);
    expect(fake.state.imports[0]).toMatchObject({
      share_id: seeded.shareId,
      user_id: 'user-1',
      source_program_name: 'Programme partagé',
    });
    expect(fake.mocks.recordShareImport).toHaveBeenCalledWith(seeded.token);

    // Deuxième import : trace locale conservée (première date), trace serveur idempotente.
    const second = await service.completeImport(resolved.preview, 'prog-importe-2');
    expect(second).toEqual({ localRecorded: true, serverRecorded: true });
    expect(fake.state.imports).toHaveLength(1);
    expect(await loadLocalShareImport(seeded.shareId, storage)).toMatchObject({
      importedAt: NOW,
      importedProgramId: 'prog-importe-2',
    });
  });

  it('importe sans compte : trace locale seulement', async () => {
    const { fake, service, storage } = setup({ userId: null });
    const seeded = fake.seedShare();
    const resolved = await service.resolveShare(seeded.token);
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    const result = await service.completeImport(resolved.preview, 'prog-local');
    expect(result).toEqual({ localRecorded: true, serverRecorded: false });
    expect(await loadLocalShareImport(seeded.shareId, storage)).toMatchObject({
      importedProgramId: 'prog-local',
    });
    expect(fake.mocks.recordShareImport).not.toHaveBeenCalled();
  });

  it('conserve la trace locale même si le partage est révoqué juste après l’import', async () => {
    const { fake, service, storage } = setup();
    const seeded = fake.seedShare();
    const resolved = await service.resolveShare(seeded.token);
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    fake.state.shares[0]!.revoked_at = new Date(NOW).toISOString();
    const result = await service.completeImport(resolved.preview, 'prog-local');
    expect(result).toEqual({ localRecorded: true, serverRecorded: false });
    expect(await loadLocalShareImport(seeded.shareId, storage)).not.toBeNull();
    expect(fake.state.imports).toHaveLength(0);
  });

  it('liste les partages émis pour un programme avec état actif/révoqué/expiré (propriétaire seul)', async () => {
    const { fake, service } = setup();
    const active = fake.seedShare({
      programKey: 'prog-a',
      createdAt: new Date(NOW - 3_000).toISOString(),
      expiresAt: new Date(NOW + 86_400_000).toISOString(),
    });
    const revoked = fake.seedShare({
      programKey: 'prog-a',
      createdAt: new Date(NOW - 2_000).toISOString(),
      revokedAt: new Date(NOW - 1_000).toISOString(),
    });
    const expired = fake.seedShare({
      programKey: 'prog-a',
      createdAt: new Date(NOW - 1_000).toISOString(),
      expiresAt: new Date(NOW - 500).toISOString(),
    });
    fake.seedShare({ programKey: 'prog-b', createdAt: new Date(NOW).toISOString() });
    fake.seedShare({ ownerId: 'user-2', programKey: 'prog-a' });

    const result = await service.listProgramShares('prog-a');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.shares.map((share) => share.id)).toEqual([
      expired.shareId,
      revoked.shareId,
      active.shareId,
    ]);
    expect(result.shares.map((share) => share.status)).toEqual(['expired', 'revoked', 'active']);
    expect(result.shares[0]).toMatchObject({
      programKey: 'prog-a',
      programName: 'Programme partagé',
    });
  });

  it('filtre défensivement les partages d’un autre programme retournés par le serveur', async () => {
    const { fake, service } = setup();
    fake.mocks.listOwnShares.mockResolvedValueOnce({
      data: [
        {
          id: 'share-a',
          program_key: 'prog-a',
          program_name: 'A',
          created_at: new Date(NOW).toISOString(),
          expires_at: null,
          revoked_at: null,
        },
        {
          id: 'share-b',
          program_key: 'prog-b',
          program_name: 'B',
          created_at: new Date(NOW).toISOString(),
          expires_at: null,
          revoked_at: null,
        },
      ],
      error: null,
    });
    const result = await service.listProgramShares('prog-a');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.shares.map((share) => share.id)).toEqual(['share-a']);
  });

  it('gère les erreurs de liste (non connecté, réseau, permission, générique)', async () => {
    const signedOut = setup({ userId: null });
    expect(await signedOut.service.listProgramShares('prog-a')).toMatchObject({
      ok: false,
      code: 'not_signed_in',
    });

    const { fake, service } = setup();
    fake.mocks.listOwnShares.mockResolvedValueOnce({
      data: null,
      error: { status: 0, message: 'Network request failed' },
    });
    expect(await service.listProgramShares('prog-a')).toMatchObject({
      ok: false,
      code: 'network',
    });

    fake.mocks.listOwnShares.mockResolvedValueOnce({
      data: null,
      error: { code: '42501', message: 'permission denied' },
    });
    expect(await service.listProgramShares('prog-a')).toMatchObject({
      ok: false,
      code: 'permission',
    });

    fake.mocks.listOwnShares.mockResolvedValueOnce({
      data: null,
      error: { code: 'XX000', message: 'boom' },
    });
    expect(await service.listProgramShares('prog-a')).toMatchObject({
      ok: false,
      code: 'list_failed',
      error: SHARE_ERRORS.listFailed,
    });
  });

  it('révoque un partage actif du propriétaire et refuse les autres cas', async () => {
    const { fake, service } = setup();
    const seeded = fake.seedShare({ programKey: 'prog-a' });
    const revoked = await service.revokeShare(seeded.shareId);
    expect(revoked).toEqual({ ok: true });
    expect(fake.state.shares[0]?.revoked_at).not.toBeNull();
    expect(fake.mocks.revokeShare).toHaveBeenCalledWith(seeded.shareId);

    expect(await service.revokeShare(seeded.shareId)).toMatchObject({
      ok: false,
      code: 'not_found',
      error: SHARE_ERRORS.notFound,
    });

    const otherOwner = fake.seedShare({ ownerId: 'user-2' });
    expect(await service.revokeShare(otherOwner.shareId)).toMatchObject({
      ok: false,
      code: 'not_found',
    });

    const unknown = await service.revokeShare('');
    expect(unknown).toMatchObject({ ok: false, code: 'not_found' });
  });

  it('mappe les erreurs de révocation (non connecté, réseau, permission, générique)', async () => {
    const signedOut = setup({ userId: null });
    expect(await signedOut.service.revokeShare('share-1')).toMatchObject({
      ok: false,
      code: 'not_signed_in',
    });

    const { fake, service } = setup();
    const seeded = fake.seedShare();
    fake.mocks.revokeShare.mockResolvedValueOnce({
      data: null,
      error: { status: 0, message: 'Network request failed' },
    });
    expect(await service.revokeShare(seeded.shareId)).toMatchObject({
      ok: false,
      code: 'network',
    });

    fake.mocks.revokeShare.mockResolvedValueOnce({
      data: null,
      error: { code: '42501', message: 'permission denied' },
    });
    expect(await service.revokeShare(seeded.shareId)).toMatchObject({
      ok: false,
      code: 'permission',
    });

    fake.mocks.revokeShare.mockResolvedValueOnce({
      data: null,
      error: { code: 'XX000', message: 'boom' },
    });
    expect(await service.revokeShare(seeded.shareId)).toMatchObject({
      ok: false,
      code: 'revoke_failed',
      error: SHARE_ERRORS.revokeFailed,
    });
  });
});

describe('ShareService — correctifs de revue P4', () => {
  it('refuse un site http pour le lien universel et retombe sur soma://share/<jeton>', async () => {
    const fake = createFakeShareCloud({ userId: 'user-1', now: () => NOW });
    const storage = createGrantedConsentStorage({}, 'user-1', NOW);
    const service = new ShareService(fake.client, {
      storage,
      now: () => NOW,
      siteUrl: 'http://soma.example.fr',
    });
    const result = await service.createShare(PROGRAM);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.share.link).toBe(`soma://share/${result.share.token}`);
  });

  it('mappe une RPC absente à la résolution vers « partage indisponible »', async () => {
    const { fake, service } = setup();
    const seeded = fake.seedShare();
    for (const error of [
      { code: 'PGRST202', message: 'Could not find the function public.soma_resolve_share' },
      { code: '42883', message: 'function soma_resolve_share does not exist' },
      { status: 404, message: 'Not found' },
      { code: 'PGRST202', message: 'could not find the function' },
    ]) {
      fake.mocks.resolveShare.mockResolvedValueOnce({ data: null, error });
      const result = await service.resolveShare(seeded.token);
      expect(result).toMatchObject({
        ok: false,
        code: 'unavailable',
        error: SHARE_ERRORS.unavailable,
      });
    }
  });

  it('mappe plafond de partages actifs, expiration serveur et erreur réseau française', async () => {
    const { fake, service } = setup();

    fake.mocks.createShare.mockResolvedValueOnce({
      data: null,
      error: {
        code: '54000',
        message:
          'Limite de 50 partages actifs atteinte : révoque un lien avant d’en créer un nouveau',
      },
    });
    expect(await service.createShare(PROGRAM)).toMatchObject({
      ok: false,
      code: 'limit_reached',
      error: SHARE_ERRORS.limitReached,
    });

    fake.mocks.createShare.mockResolvedValueOnce({
      data: null,
      error: { code: '22023', message: 'Date d’expiration invalide (elle doit être future)' },
    });
    expect(await service.createShare(PROGRAM)).toMatchObject({
      ok: false,
      code: 'create_failed',
      error: SHARE_ERRORS.invalidExpiration,
    });

    fake.mocks.createShare.mockResolvedValueOnce({
      data: null,
      error: { code: 'PGRST202', message: 'Could not find the function public.soma_create_share' },
    });
    expect(await service.createShare(PROGRAM)).toMatchObject({
      ok: false,
      code: 'unavailable',
      error: SHARE_ERRORS.unavailable,
    });

    // Message français du fallback client sans code ni status.
    fake.mocks.createShare.mockResolvedValueOnce({
      data: null,
      error: { message: 'Erreur réseau' },
    });
    expect(await service.createShare(PROGRAM)).toMatchObject({
      ok: false,
      code: 'network',
      error: SHARE_ERRORS.network,
    });
  });

  it('autorise liste et révocation pour un compte connecté sans consentement courant', async () => {
    const fake = createFakeShareCloud({ userId: 'user-1', now: () => NOW });
    const storage = createMemoryStorage();
    const service = new ShareService(fake.client, {
      storage,
      now: () => NOW,
      siteUrl: SITE,
    });
    const seeded = fake.seedShare({ programKey: 'prog-a' });

    expect(await service.getAccessState()).toEqual({
      allowed: false,
      reason: 'consent_required',
    });
    expect(await service.getManagementAccess()).toBe('signed_in');
    expect(await service.createShare(PROGRAM)).toMatchObject({
      ok: false,
      code: 'consent_required',
    });

    const listed = await service.listProgramShares('prog-a');
    expect(listed.ok).toBe(true);
    if (!listed.ok) return;
    expect(listed.shares.map((share) => share.id)).toEqual([seeded.shareId]);

    expect(await service.revokeShare(seeded.shareId)).toEqual({ ok: true });
    expect(fake.state.shares[0]?.revoked_at).not.toBeNull();
    expect(await service.getManagementAccess()).toBe('signed_in');

    const signedOut = new ShareService(
      createFakeShareCloud({ userId: null, now: () => NOW }).client,
      { storage, now: () => NOW }
    );
    expect(await signedOut.getManagementAccess()).toBe('not_signed_in');
    expect(new ShareService(null).getManagementAccess()).resolves.toBe('not_configured');
  });

  it('purge best-effort les liens révoqués/expirés anciens au listage et à la création', async () => {
    const { fake, service } = setup();
    fake.seedShare({
      programKey: 'prog-a',
      createdAt: new Date(NOW - 50 * 86_400_000).toISOString(),
      revokedAt: new Date(NOW - 40 * 86_400_000).toISOString(),
    });
    const active = fake.seedShare({ programKey: 'prog-a' });

    const listed = await service.listProgramShares('prog-a');
    expect(listed.ok).toBe(true);
    if (!listed.ok) return;
    expect(fake.mocks.purgeShares).toHaveBeenCalled();
    expect(fake.state.shares.map((row) => row.id)).toEqual([active.shareId]);
    expect(listed.shares.map((share) => share.id)).toEqual([active.shareId]);

    fake.mocks.purgeShares.mockClear();
    const created = await service.createShare(PROGRAM);
    expect(created.ok).toBe(true);
    expect(fake.mocks.purgeShares).toHaveBeenCalled();

    fake.mocks.purgeShares.mockRejectedValueOnce(new Error('Network request failed'));
    expect(await service.listProgramShares('prog-a')).toMatchObject({ ok: true });
  });

  it('révoque best-effort tous les liens actifs d’un programme à la suppression', async () => {
    const { fake, service } = setup();
    const activeA = fake.seedShare({ programKey: 'prog-a' });
    const revokedA = fake.seedShare({
      programKey: 'prog-a',
      revokedAt: new Date(NOW - 1_000).toISOString(),
    });
    const activeB = fake.seedShare({ programKey: 'prog-b' });
    const otherOwner = fake.seedShare({ ownerId: 'user-2', programKey: 'prog-a' });

    const result = await service.revokeProgramShares('prog-a');
    expect(result).toEqual({ ok: true, revoked: 1, failed: 0 });
    expect(fake.state.shares.find((row) => row.id === activeA.shareId)?.revoked_at).not.toBeNull();
    expect(fake.mocks.revokeShare).toHaveBeenCalledWith(activeA.shareId);
    expect(fake.mocks.revokeShare).not.toHaveBeenCalledWith(revokedA.shareId);
    expect(fake.mocks.revokeShare).not.toHaveBeenCalledWith(activeB.shareId);
    expect(fake.mocks.revokeShare).not.toHaveBeenCalledWith(otherOwner.shareId);

    const signedOut = setup({ userId: null });
    expect(await signedOut.service.revokeProgramShares('prog-a')).toMatchObject({
      ok: false,
      code: 'not_signed_in',
    });
  });

  it('signale localRecorded=false si l’écriture locale échoue', async () => {
    const fake = createFakeShareCloud({ userId: null, now: () => NOW });
    const failingStorage = {
      getItem: async () => null,
      setItem: async () => {
        throw new Error('disk full');
      },
      removeItem: async () => undefined,
    };
    const service = new ShareService(fake.client, {
      storage: failingStorage,
      now: () => NOW,
      siteUrl: SITE,
    });
    const seeded = fake.seedShare();
    const resolved = await service.resolveShare(seeded.token);
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    const result = await service.completeImport(resolved.preview, 'prog-local');
    expect(result).toEqual({ localRecorded: false, serverRecorded: false });
  });
});
