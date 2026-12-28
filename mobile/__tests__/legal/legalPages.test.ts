import fs from 'node:fs';
import path from 'node:path';

import {
  CONSENT_STORAGE_KEY,
  EXPORT_FORMAT,
  EXPORT_FORMAT_VERSION,
  LEGAL_COPY,
  PRIVACY_POLICY_LABEL,
  PRIVACY_POLICY_TYPE,
  PRIVACY_POLICY_VERSION,
  buildAccountExportPayload,
  buildLegalPageUrl,
  clearLocalConsentRecord,
  exportFileName,
  getConfiguredSiteUrl,
  getMentionsLegalesUrl,
  getPrivacyPolicyUrl,
  hasValidConsent,
  isCurrentConsent,
  loadLatestLocalConsentRecord,
  loadLocalConsentRecord,
  parseLocalConsentRecords,
  purgeOrphanExportFiles,
  saveLocalConsentRecord,
  serializeAccountExport,
  shareExportContent,
  summarizeAccountExport,
} from '@/legal';
import { defaultAppState, type AppState, type CustomProgram, type WorkoutLog } from '@/domain';
import { parsePwaExport } from '@/transfer/parsePwaExport';

import { createMemoryStorage } from '../../test-utils/cloud';
import { makeConsentRecord } from '../../test-utils/legal';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
  },
}));

const ROOT = path.resolve(__dirname, '../../..');

const localProgram: CustomProgram = {
  id: 'prog-local-1',
  name: 'Mon programme',
  sessions: [
    {
      id: 'session-1',
      name: 'Séance A',
      exercises: [{ id: 'ex-1', exerciseId: 'squat', sets: 4, reps: '8', rest: 120 }],
    },
  ],
  createdAt: 100,
  updatedAt: 200,
};

const localLog: WorkoutLog = {
  id: 's1000',
  programId: 'full-body-maison',
  programName: 'Full body maison',
  session: 'A',
  sessionName: 'Séance A',
  startedAt: 1_000_000,
  finishedAt: 1_900_000,
  durationSec: 900,
  setsDone: 12,
  setsTotal: 14,
  exercisesDone: 4,
  exercisesTotal: 5,
  skipped: 1,
};

function stateWithData(): AppState {
  return {
    ...defaultAppState(),
    settings: { theme: 'light', sound: false },
    programs: [localProgram],
    history: [localLog],
  };
}

describe('pages légales HTML publiées', () => {
  const privacy = fs.readFileSync(path.join(ROOT, 'privacy.html'), 'utf8');
  const privacyFlat = privacy.replace(/\s+/g, ' ');
  const mentions = fs.readFileSync(path.join(ROOT, 'mentions-legales.html'), 'utf8');

  it('sont des documents HTML français autonomes et accessibles', () => {
    for (const html of [privacy, mentions]) {
      expect(html.trimStart().toLowerCase().startsWith('<!doctype html>')).toBe(true);
      expect(html).toContain('<html lang="fr">');
      expect(html).toContain('viewport');
      expect(html).toContain('skip-link');
      expect(html).toContain('<main id="main">');
      expect(html).toContain('</footer>');
      expect(html).toContain('</html>');
      expect(html).not.toMatch(/<script\s+src=/i);
      expect(html).not.toMatch(/<link[^>]+href="https?:/i);
      expect(html).not.toMatch(/<img[^>]+src="https?:/i);
      const openMain = (html.match(/<main\b/g) ?? []).length;
      const closeMain = (html.match(/<\/main>/g) ?? []).length;
      expect(openMain).toBe(closeMain);
      expect((html.match(/<section\b/g) ?? []).length).toBe(
        (html.match(/<\/section>/g) ?? []).length
      );
    }
  });

  it('la politique couvre les obligations RGPD et les données réelles', () => {
    expect(privacy).toContain('Politique de confidentialité');
    expect(privacy).toContain('v1');
    expect(privacy).toContain('2026-12-26');
    expect(privacy).toContain('15 ans');
    expect(privacy).toContain('Supabase');
    expect(privacy).toContain('Union européenne');
    expect(privacy).toContain('Vercel');
    expect(privacy).toContain('Expo');
    expect(privacy).toContain('GitHub');
    expect(privacy).toContain('Groq');
    expect(privacy).toContain('NVIDIA NIM');
    expect(privacy).toContain('App Store');
    expect(privacy).toContain('consents');
    expect(privacy).toContain('user_settings');
    expect(privacy).toContain('programs');
    expect(privacy).toContain('program_sessions');
    expect(privacy).toContain('program_exercises');
    expect(privacy).toContain('workout_logs');
    expect(privacy).toContain('30 jours');
    expect(privacy).toContain('CNIL');
    expect(privacy).toContain('Exporter mes données');
    expect(privacy).toContain('Supprimer mon compte');
    expect(privacy).toContain('Retirer mon consentement');
    expect(privacy).toContain('Aucun cookie publicitaire');
    expect(privacy).toContain('mentions-legales.html');
    expect(privacy).toContain('href="index.html"');
    expect(privacy).toContain('À COMPLÉTER');
    expect(privacy).toContain('avant le consentement');
    expect(privacy).toContain('nombre de séries et d’exercices réalisés');
    expect(privacy).toContain('au plus tôt 30 jours après la suppression');
    expect(privacy).toContain('Effacer mes données');
    expect(privacy).toContain('preuve locale de consentement sont conservés');
    expect(privacyFlat).toContain('le compte côté serveur est supprimé si la connexion le permet');
  });

  it('garde les formulations légales clés cohérentes entre l’app et les pages HTML', () => {
    expect(privacy).toContain('au plus tôt 30 jours après la suppression');
    expect(LEGAL_COPY.tombstonesRetention).toContain('au plus tôt 30 jours après la suppression');
    expect(privacy).toContain('nombre de séries et d’exercices réalisés');
    expect(LEGAL_COPY.historyData).toContain('nombre de séries et d’exercices réalisés');
    expect(privacy).toContain('avant le consentement');
    expect(LEGAL_COPY.otpPurpose).toContain('avant le consentement');
    expect(privacy).toContain('preuve locale de consentement sont conservés');
    expect(LEGAL_COPY.localClear).toContain('preuve locale de consentement sont conservés');
  });

  it('les mentions légales citent éditeur, hébergeur, illustrations et renvoient à la politique', () => {
    expect(mentions).toContain('Mentions légales');
    expect(mentions).toContain('À COMPLÉTER');
    expect(mentions).toContain('Vercel');
    expect(mentions).not.toContain('weighttraining.guide');
    expect(mentions).toContain('RepDB');
    expect(mentions).toContain('Exercise data by');
    expect(mentions).toContain('repdb.co');
    expect(mentions).toContain('privacy.html');
    expect(mentions).toContain('href="index.html"');
  });

  it('la PWA propose les liens vers les pages légales et le service worker les précache', () => {
    const index = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    expect(index).toContain('href="privacy.html"');
    expect(index).toContain('href="mentions-legales.html"');
    expect(sw).toContain("'privacy.html'");
    expect(sw).toContain("'mentions-legales.html'");
  });
});

describe('référentiel de politique et URLs', () => {
  it('expose la version courante et construit les URLs depuis le site configuré', () => {
    expect(PRIVACY_POLICY_TYPE).toBe('privacy_policy');
    expect(PRIVACY_POLICY_VERSION).toBe('v1-2026-12-26');
    expect(PRIVACY_POLICY_LABEL).toBe('v1 (26/12/2026)');
    expect(getConfiguredSiteUrl('https://soma.example.fr/')).toBe('https://soma.example.fr');
    expect(getConfiguredSiteUrl('pas-une-url')).toBeNull();
    expect(getConfiguredSiteUrl(null)).toBeNull();
    expect(getPrivacyPolicyUrl('https://soma.example.fr')).toBe(
      'https://soma.example.fr/privacy.html'
    );
    expect(getMentionsLegalesUrl('https://soma.example.fr')).toBe(
      'https://soma.example.fr/mentions-legales.html'
    );
    expect(buildLegalPageUrl('privacy', null)).toBeNull();
    expect(getConfiguredSiteUrl('')).toBeNull();
  });

  it('lit EXPO_PUBLIC_SITE_URL par défaut sans jamais inventer d’URL', () => {
    const previous = process.env.EXPO_PUBLIC_SITE_URL;
    process.env.EXPO_PUBLIC_SITE_URL = 'https://soma.example.org';
    try {
      expect(getConfiguredSiteUrl()).toBe('https://soma.example.org');
      expect(getPrivacyPolicyUrl()).toBe('https://soma.example.org/privacy.html');
    } finally {
      if (previous === undefined) delete process.env.EXPO_PUBLIC_SITE_URL;
      else process.env.EXPO_PUBLIC_SITE_URL = previous;
    }
  });
});

describe('stockage local du consentement', () => {
  it('valide uniquement un accord actif sur la version courante', async () => {
    const storage = createMemoryStorage();
    expect(await loadLocalConsentRecord('user-1', storage)).toBeNull();
    expect(await hasValidConsent('user-1', storage)).toBe(false);
    expect(await hasValidConsent(null, storage)).toBe(false);

    const granted = makeConsentRecord();
    await saveLocalConsentRecord(granted, storage);
    expect(await hasValidConsent('user-1', storage)).toBe(true);
    expect(isCurrentConsent(granted)).toBe(true);
    expect(isCurrentConsent({ ...granted, status: 'revoked', revokedAt: 123 })).toBe(false);
    expect(isCurrentConsent({ ...granted, version: 'v0' })).toBe(false);
    expect(isCurrentConsent({ ...granted, type: 'autre' })).toBe(false);

    const parsed = parseLocalConsentRecords(storage.values.get(CONSENT_STORAGE_KEY) ?? '');
    expect(parsed['user-1']?.version).toBe(PRIVACY_POLICY_VERSION);

    await clearLocalConsentRecord('user-1', storage);
    expect(await loadLocalConsentRecord('user-1', storage)).toBeNull();
    expect(storage.values.has(CONSENT_STORAGE_KEY)).toBe(false);
  });

  it('ignore un stockage corrompu sans exception', () => {
    expect(parseLocalConsentRecords(null)).toEqual({});
    expect(parseLocalConsentRecords('{invalide')).toEqual({});
    expect(parseLocalConsentRecords('{"version":1,"users":{"a":{"userId":"a"}}}')).toEqual({});
  });
});

describe('construction et réimport de l’export de données', () => {
  it('exporte le local seul avec en-tête, consentement et statut cloud', () => {
    const consent = makeConsentRecord();
    const payload = buildAccountExportPayload(stateWithData(), {
      exportedAt: Date.UTC(2026, 11, 26, 10, 0, 0),
      signedIn: false,
      consent,
    });
    expect(payload.format).toBe(EXPORT_FORMAT);
    expect(payload.formatVersion).toBe(EXPORT_FORMAT_VERSION);
    expect(payload.exportedAt).toBe('2026-12-26T10:00:00.000Z');
    expect(payload.schemaVersion).toBe(3);
    expect(payload.history).toHaveLength(1);
    expect(payload.programs).toHaveLength(1);
    expect(payload.privacyPolicy).toMatchObject({ version: PRIVACY_POLICY_VERSION });
    expect(payload.cloud).toEqual({ status: 'not_signed_in' });
    expect(payload.consent).toMatchObject({ status: 'granted', version: PRIVACY_POLICY_VERSION });
    expect(summarizeAccountExport(payload)).toEqual({
      sessions: 1,
      programs: 1,
      hasActive: false,
      cloudStatus: 'not_signed_in',
      cloudPrograms: 0,
      cloudWorkoutLogs: 0,
      cloudConsents: 0,
      consentStatus: 'granted',
      consentVersion: PRIVACY_POLICY_VERSION,
    });
    expect(exportFileName(payload.exportedAt)).toBe('soma-export-2026-12-26.json');
  });

  it('inclut les données cloud et leurs compteurs quand le compte est disponible', () => {
    const payload = buildAccountExportPayload(stateWithData(), {
      exportedAt: Date.UTC(2026, 11, 26, 10, 0, 0),
      signedIn: true,
      accountEmail: 'alice@example.fr',
      cloud: {
        settings: { theme: 'dark', sound: true, updated_at: null, deleted_at: null },
        programs: [
          {
            id: 'p1',
            client_key: 'prog-1',
            name: 'P1',
            position: 0,
            created_at: '2026-01-01T00:00:00.000Z',
            updated_at: '2026-01-01T00:00:00.000Z',
            deleted_at: null,
            sessions: [],
          },
        ],
        workoutLogs: [
          {
            id: 'l1',
            client_key: 's1',
            program_id: 'full-body-maison',
            program_name: 'Full body maison',
            session: 'A',
            session_name: 'Séance A',
            started_at: '2026-01-01T00:00:00.000Z',
            finished_at: '2026-01-01T00:30:00.000Z',
            duration_sec: 1800,
            sets_done: 1,
            sets_total: 1,
            exercises_done: 1,
            exercises_total: 1,
            skipped: 0,
            updated_at: '2026-01-01T00:30:00.000Z',
            deleted_at: null,
          },
        ],
        consents: [
          {
            id: 'c1',
            type: PRIVACY_POLICY_TYPE,
            version: PRIVACY_POLICY_VERSION,
            granted_at: '2026-12-26T10:00:00.000Z',
            revoked_at: null,
            document_url: 'https://soma.example.fr/privacy.html',
            created_at: '2026-12-26T10:00:00.000Z',
          },
        ],
        aiConversations: [],
        aiMessages: [],
      },
    });
    expect(payload.account).toEqual({ signedIn: true, email: 'alice@example.fr' });
    expect(payload.cloud.status).toBe('included');
    expect(summarizeAccountExport(payload)).toMatchObject({
      cloudStatus: 'included',
      cloudPrograms: 1,
      cloudWorkoutLogs: 1,
      cloudConsents: 1,
    });
  });

  it('signale clairement des données cloud indisponibles sans bloquer l’export local', () => {
    const payload = buildAccountExportPayload(stateWithData(), {
      signedIn: true,
      cloud: null,
      cloudError: 'Impossible de joindre le serveur.',
    });
    expect(payload.cloud).toEqual({
      status: 'unavailable',
      message: 'Impossible de joindre le serveur.',
    });
    expect(summarizeAccountExport(payload)).toMatchObject({
      sessions: 1,
      cloudStatus: 'unavailable',
      cloudPrograms: 0,
    });
  });

  it('reste réimportable par parsePwaExport (compatibilité P0.10)', () => {
    const payload = buildAccountExportPayload(stateWithData(), { signedIn: false });
    const parsed = parsePwaExport(serializeAccountExport(payload), 1_700_000_000_000);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.state.history).toHaveLength(1);
      expect(parsed.state.programs).toHaveLength(1);
      expect(parsed.state.settings).toEqual({ theme: 'light', sound: false });
    }
  });

  it('distingue compte connecté sans consentement (no_consent) du mode local', () => {
    const payload = buildAccountExportPayload(stateWithData(), {
      signedIn: true,
      accountEmail: 'alice@example.fr',
      consent: null,
      cloudAllowed: false,
    });
    expect(payload.account).toEqual({ signedIn: true, email: 'alice@example.fr' });
    expect(payload.cloud).toEqual({ status: 'no_consent' });
    expect(payload.consent).toBeNull();
    expect(summarizeAccountExport(payload)).toMatchObject({
      cloudStatus: 'no_consent',
      consentStatus: null,
    });
  });

  it('inclut la dernière preuve locale de consentement disponible après déconnexion', async () => {
    const storage = createMemoryStorage();
    await saveLocalConsentRecord(
      makeConsentRecord({ status: 'revoked', revokedAt: 1_700_000_100_000 }),
      storage
    );
    expect(await loadLatestLocalConsentRecord(storage)).toMatchObject({
      status: 'revoked',
      version: PRIVACY_POLICY_VERSION,
    });
    const payload = buildAccountExportPayload(stateWithData(), {
      signedIn: false,
      consent: await loadLatestLocalConsentRecord(storage),
    });
    expect(payload.consent).toMatchObject({
      status: 'revoked',
      version: PRIVACY_POLICY_VERSION,
    });
  });
});

describe('fichier d’export temporaire', () => {
  it('supprime le fichier après partage réussi ou en échec', async () => {
    const deleteFile = jest.fn(async () => undefined);
    const writeFile = jest.fn(async () => 'file:///cache/soma-export-2026-12-26.json');
    const isAvailable = jest.fn(async () => true);
    const shareFile = jest.fn(async () => undefined);

    const success = await shareExportContent('{}', 'soma-export-2026-12-26.json', {
      writeFile,
      deleteFile,
      isAvailable,
      shareFile,
    });
    expect(success).toMatchObject({ ok: true });
    expect(deleteFile).toHaveBeenCalledWith('file:///cache/soma-export-2026-12-26.json');

    deleteFile.mockClear();
    shareFile.mockRejectedValueOnce(new Error('refus'));
    const failure = await shareExportContent('{}', 'soma-export-2026-12-26.json', {
      writeFile,
      deleteFile,
      isAvailable,
      shareFile,
    });
    expect(failure).toMatchObject({ ok: false, reason: 'share_failed' });
    expect(deleteFile).toHaveBeenCalledWith('file:///cache/soma-export-2026-12-26.json');
  });

  it('ne supprime rien si le partage est indisponible ou l’écriture échoue', async () => {
    const deleteFile = jest.fn(async () => undefined);
    const writeFile = jest.fn(async () => 'file:///cache/export.json');
    const unavailable = await shareExportContent('{}', 'soma-export-2026-12-26.json', {
      writeFile,
      deleteFile,
      isAvailable: async () => false,
      shareFile: jest.fn(),
    });
    expect(unavailable).toMatchObject({ ok: false, reason: 'unavailable' });
    expect(writeFile).not.toHaveBeenCalled();
    expect(deleteFile).not.toHaveBeenCalled();

    const writeFailed = await shareExportContent('{}', 'soma-export-2026-12-26.json', {
      writeFile: async () => {
        throw new Error('disque plein');
      },
      deleteFile,
      isAvailable: async () => true,
      shareFile: jest.fn(),
    });
    expect(writeFailed).toMatchObject({ ok: false, reason: 'write_failed' });
    expect(deleteFile).not.toHaveBeenCalled();
  });

  it('purge uniquement les exports orphelins soma-export-*.json au démarrage', async () => {
    const deleteCachedFile = jest.fn();
    const files = [
      { uri: 'file:///cache/soma-export-2026-12-26.json', name: 'soma-export-2026-12-26.json' },
      { uri: 'file:///cache/autre.json', name: 'autre.json' },
      { uri: 'file:///cache/soma-export-2026-12-25.json', name: 'soma-export-2026-12-25.json' },
    ];
    const deleted = await purgeOrphanExportFiles({
      listCacheFiles: () => files,
      deleteCachedFile,
    });
    expect(deleted).toBe(2);
    expect(deleteCachedFile).toHaveBeenCalledTimes(2);
    expect(deleteCachedFile).toHaveBeenCalledWith(files[0]);
    expect(deleteCachedFile).toHaveBeenCalledWith(files[2]);
    expect(deleteCachedFile).not.toHaveBeenCalledWith(files[1]);

    deleteCachedFile.mockImplementation((file: { name: string }) => {
      if (file.name === 'soma-export-2026-12-26.json') throw new Error('déjà supprimé');
    });
    expect(await purgeOrphanExportFiles({ listCacheFiles: () => files, deleteCachedFile })).toBe(1);
    expect(
      await purgeOrphanExportFiles({
        listCacheFiles: () => {
          throw new Error('cache indisponible');
        },
        deleteCachedFile,
      })
    ).toBe(0);
  });
});
