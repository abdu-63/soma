import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';

import type { CloudResult, ShareResolveResponse } from '@/cloud';
import { findCatalogExercise, defaultAppState, type CustomProgram } from '@/domain';
import {
  SHARE_ERRORS,
  SHARE_IMPORT_STORAGE_KEY,
  ShareService,
  formatShareCode,
  parseLocalShareImports,
  saveLocalShareImport,
} from '@/share';
import { ProgramDetailScreen, ProgramsScreen, ShareImportScreen } from '@/screens';
import { stateStore } from '@/storage';
import { ThemeProvider } from '@/theme';

import { createMemoryStorage } from '../../test-utils/cloud';
import { createGrantedConsentStorage } from '../../test-utils/legal';
import { SAMPLE_PAYLOAD, createFakeShareCloud } from '../../test-utils/share';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
  },
}));

jest.mock('react-native-gesture-handler', () => {
  const React = jest.requireActual('react') as typeof import('react');
  return {
    GestureHandlerRootView: ({ children }: { children?: React.ReactNode }) =>
      React.createElement(React.Fragment, null, children),
    GestureDetector: ({ children }: { children?: React.ReactNode }) =>
      React.createElement(React.Fragment, null, children),
    usePanGesture: () => ({}),
  };
});

jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({
  __esModule: true,
  default: jest.fn(() => 'light'),
}));

const NOW = Date.UTC(2026, 11, 26, 12, 0, 0);
const SITE = 'https://soma.example.fr';

const LOCAL_PROGRAM: CustomProgram = {
  id: 'prog-local-1',
  name: 'Programme partagé',
  sessions: SAMPLE_PAYLOAD.sessions.map((session, sessionIndex) => ({
    id: `session-${sessionIndex + 1}`,
    name: session.name,
    exercises: session.exercises.map((exercise, exerciseIndex) => ({
      id: `ex-${exerciseIndex + 1}`,
      ...exercise,
    })),
  })),
  createdAt: 100,
  updatedAt: 200,
};

function resetStore(programs: CustomProgram[] = []): void {
  stateStore.setState({ ...defaultAppState(), programs });
}

function makeService(
  options: { userId?: string | null; storage?: ReturnType<typeof createMemoryStorage> } = {}
) {
  const fake = createFakeShareCloud({
    userId: options.userId === undefined ? 'user-1' : options.userId,
    now: () => NOW,
  });
  const storage = options.storage ?? createGrantedConsentStorage({}, 'user-1', NOW);
  const service = new ShareService(fake.client, { storage, now: () => NOW, siteUrl: SITE });
  return { fake, storage, service };
}

describe('ShareImportScreen — aperçu et import en copie (P4.2)', () => {
  beforeEach(() => {
    (Clipboard.setStringAsync as jest.Mock).mockClear();
    resetStore();
  });

  it('résout un code, affiche l’aperçu complet puis importe une copie valide', async () => {
    const { fake, service, storage } = makeService({ userId: null });
    const seeded = fake.seedShare({
      expiresAt: new Date(NOW + 5 * 86_400_000).toISOString(),
    });
    const onImported = jest.fn();
    await render(
      <ThemeProvider initialPreference="light">
        <ShareImportScreen
          service={service}
          now={() => NOW}
          onImported={onImported}
          onClose={jest.fn()}
        />
      </ThemeProvider>
    );

    await fireEvent.changeText(
      screen.getByTestId('share-import-input'),
      formatShareCode(seeded.token)
    );
    await fireEvent.press(screen.getByTestId('resolve-share-button'));
    expect(await screen.findByTestId('share-import-preview')).toBeOnTheScreen();
    expect(screen.getByTestId('share-preview-name')).toHaveTextContent('Programme partagé');
    expect(screen.getByTestId('share-preview-meta')).toHaveTextContent(
      '2 séances · 3 exercices · 10 séries'
    );
    expect(screen.getByTestId('share-preview-dates')).toHaveTextContent(/expire le/);
    expect(screen.getByText(findCatalogExercise('squat')?.name ?? 'Squat')).toBeOnTheScreen();
    expect(screen.getByTestId('share-preview-session-1')).toBeOnTheScreen();
    expect(screen.queryByTestId('share-import-already')).toBeNull();

    await fireEvent.press(screen.getByTestId('import-share-button'));
    expect(await screen.findByTestId('share-import-success')).toBeOnTheScreen();
    expect(screen.getByText(/Programme importé dans « Mes programmes »/)).toBeOnTheScreen();

    const programs = stateStore.getState().programs;
    expect(programs).toHaveLength(1);
    expect(programs[0]).toMatchObject({ name: 'Programme partagé' });
    expect(programs[0]?.id).not.toBe(LOCAL_PROGRAM.id);
    const stored = parseLocalShareImports(storage.values.get(SHARE_IMPORT_STORAGE_KEY) ?? '');
    expect(stored[seeded.shareId]).toMatchObject({
      shareId: seeded.shareId,
      programName: 'Programme partagé',
      importedProgramId: programs[0]?.id,
    });
    // Compte non connecté : aucun appel de trace serveur.
    expect(fake.mocks.recordShareImport).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId('share-import-open-program'));
    expect(onImported).toHaveBeenCalledWith(programs[0]?.id);

    await fireEvent.press(screen.getByTestId('share-import-reset-button'));
    expect(screen.queryByTestId('share-import-preview')).toBeNull();
    expect(screen.getByTestId('share-import-input').props.value).toBe('');
  });

  it('accepte un lien collé et un message de partage complet', async () => {
    const { fake, service } = makeService({ userId: null });
    const seeded = fake.seedShare();
    const message = `Programme partagé : ${SITE}/share.html?t=${seeded.token}\nCode : ${formatShareCode(seeded.token)}`;
    await render(
      <ThemeProvider initialPreference="light">
        <ShareImportScreen service={service} now={() => NOW} />
      </ThemeProvider>
    );
    await fireEvent.changeText(screen.getByTestId('share-import-input'), message);
    await fireEvent.press(screen.getByTestId('resolve-share-button'));
    expect(await screen.findByTestId('share-import-preview')).toBeOnTheScreen();
    expect(screen.getByTestId('share-preview-name')).toHaveTextContent('Programme partagé');
  });

  it('auto-résout un jeton reçu par deep link et trace l’import pour un compte connecté', async () => {
    const { fake, service } = makeService();
    const seeded = fake.seedShare();
    await render(
      <ThemeProvider initialPreference="light">
        <ShareImportScreen initialToken={seeded.token} service={service} now={() => NOW} />
      </ThemeProvider>
    );
    expect(await screen.findByTestId('share-import-preview')).toBeOnTheScreen();
    expect(screen.getByTestId('share-import-input').props.value).toBe(
      formatShareCode(seeded.token)
    );

    await fireEvent.press(screen.getByTestId('import-share-button'));
    expect(await screen.findByTestId('share-import-success')).toBeOnTheScreen();
    expect(fake.mocks.recordShareImport).toHaveBeenCalledWith(seeded.token);
    expect(fake.state.imports).toHaveLength(1);
    expect(stateStore.getState().programs).toHaveLength(1);
  });

  it('signale « déjà importé » (trace locale ou serveur) tout en permettant un nouvel import', async () => {
    const { fake, service, storage } = makeService();
    const seeded = fake.seedShare();
    await saveLocalShareImport(
      {
        shareId: seeded.shareId,
        programName: 'Programme partagé',
        importedAt: NOW - 1000,
        importedProgramId: 'prog-precedent',
      },
      storage
    );
    await render(
      <ThemeProvider initialPreference="light">
        <ShareImportScreen service={service} now={() => NOW} />
      </ThemeProvider>
    );
    await fireEvent.changeText(screen.getByTestId('share-import-input'), seeded.token);
    await fireEvent.press(screen.getByTestId('resolve-share-button'));
    expect(await screen.findByTestId('share-import-already')).toBeOnTheScreen();
    expect(screen.getByTestId('import-share-button')).toHaveTextContent(
      'Importer à nouveau en copie'
    );
    await fireEvent.press(screen.getByTestId('import-share-button'));
    expect(await screen.findByTestId('share-import-success')).toBeOnTheScreen();
    expect(stateStore.getState().programs).toHaveLength(1);
  });

  it('gère un code ou lien invalide, absent, expiré, révoqué, hors ligne et non configuré', async () => {
    const { fake, service } = makeService({ userId: null });
    const expired = fake.seedShare({ expiresAt: new Date(NOW - 1).toISOString() });
    const revoked = fake.seedShare({ revokedAt: new Date(NOW - 1).toISOString() });
    await render(
      <ThemeProvider initialPreference="light">
        <ShareImportScreen service={service} now={() => NOW} />
      </ThemeProvider>
    );

    // Saisie vide : bouton désactivé, aucun appel.
    expect(screen.getByTestId('resolve-share-button').props.accessibilityState).toMatchObject({
      disabled: true,
    });
    await fireEvent.changeText(screen.getByTestId('share-import-input'), 'bonjour');
    await fireEvent.press(screen.getByTestId('resolve-share-button'));
    expect(await screen.findByTestId('share-import-error')).toHaveTextContent(
      SHARE_ERRORS.malformedLink
    );
    expect(screen.queryByTestId('share-import-preview')).toBeNull();

    for (const token of [expired.token, revoked.token, '0'.repeat(32)]) {
      await fireEvent.changeText(screen.getByTestId('share-import-input'), token);
      await fireEvent.press(screen.getByTestId('resolve-share-button'));
      await waitFor(() => {
        expect(screen.getByTestId('share-import-error')).toHaveTextContent(
          SHARE_ERRORS.invalidLink
        );
      });
      expect(screen.queryByTestId('share-import-preview')).toBeNull();
    }

    const valid = fake.seedShare();
    fake.mocks.resolveShare.mockResolvedValueOnce({
      data: null,
      error: { status: 0, message: 'Network request failed' },
    });
    await fireEvent.changeText(screen.getByTestId('share-import-input'), valid.token);
    await fireEvent.press(screen.getByTestId('resolve-share-button'));
    await waitFor(() => {
      expect(screen.getByTestId('share-import-error')).toHaveTextContent(SHARE_ERRORS.network);
    });

    const unconfigured = new ShareService(null);
    await screen.unmount();
    await render(
      <ThemeProvider initialPreference="light">
        <ShareImportScreen service={unconfigured} now={() => NOW} />
      </ThemeProvider>
    );
    await fireEvent.changeText(screen.getByTestId('share-import-input'), valid.token);
    await fireEvent.press(screen.getByTestId('resolve-share-button'));
    await waitFor(() => {
      expect(screen.getByTestId('share-import-error')).toHaveTextContent(SHARE_ERRORS.unconfigured);
    });
  });

  it('bloque l’import au-delà de 20 programmes personnalisés avec un message clair', async () => {
    const programs = Array.from({ length: 20 }, (_, index) => ({
      ...LOCAL_PROGRAM,
      id: `prog-${index + 1}`,
      name: `Programme ${index + 1}`,
    }));
    resetStore(programs);
    const { fake, service } = makeService({ userId: null });
    const seeded = fake.seedShare();
    await render(
      <ThemeProvider initialPreference="light">
        <ShareImportScreen initialToken={seeded.token} service={service} now={() => NOW} />
      </ThemeProvider>
    );
    expect(await screen.findByTestId('share-import-limit')).toBeOnTheScreen();
    expect(screen.getByTestId('import-share-button').props.accessibilityState).toMatchObject({
      disabled: true,
    });
    await fireEvent.press(screen.getByTestId('import-share-button'));
    expect(stateStore.getState().programs).toHaveLength(20);
    expect(screen.queryByTestId('share-import-success')).toBeNull();
  });

  it('ignore un double envoi et une réponse obsolète quand la saisie change', async () => {
    const { fake, service } = makeService({ userId: null });
    const payloadA = { ...SAMPLE_PAYLOAD, programName: 'Programme A' };
    const payloadB = { ...SAMPLE_PAYLOAD, programName: 'Programme B' };
    const seededA = fake.seedShare({ payload: payloadA });
    const seededB = fake.seedShare({ payload: payloadB });
    const deferredA: { resolve: ((value: CloudResult<ShareResolveResponse>) => void) | null } = {
      resolve: null,
    };
    fake.mocks.resolveShare.mockImplementationOnce(
      () =>
        new Promise<CloudResult<ShareResolveResponse>>((resolve) => {
          deferredA.resolve = resolve;
        })
    );
    await render(
      <ThemeProvider initialPreference="light">
        <ShareImportScreen service={service} now={() => NOW} />
      </ThemeProvider>
    );
    await fireEvent.changeText(screen.getByTestId('share-import-input'), seededA.token);
    await fireEvent.press(screen.getByTestId('resolve-share-button'));
    // Double soumission pendant la requête : ignorée (un seul appel RPC).
    await fireEvent(screen.getByTestId('share-import-input'), 'submitEditing');
    expect(fake.mocks.resolveShare).toHaveBeenCalledTimes(1);

    // Nouvelle saisie : la requête précédente est invalidée.
    await fireEvent.changeText(screen.getByTestId('share-import-input'), seededB.token);
    await fireEvent.press(screen.getByTestId('resolve-share-button'));
    expect(await screen.findByTestId('share-preview-name')).toHaveTextContent('Programme B');

    // La réponse tardive de A ne remplace pas l'aperçu de B.
    await act(async () => {
      deferredA.resolve?.({
        data: {
          shareId: seededA.shareId,
          programName: payloadA.programName,
          payload: payloadA,
          createdAt: new Date(NOW).toISOString(),
          expiresAt: null,
        },
        error: null,
      });
    });
    await waitFor(() => {
      expect(screen.getByTestId('share-preview-name')).toHaveTextContent('Programme B');
    });
    expect(service.isConfigured()).toBe(true);
  });

  it('synchronise la saisie et l’aperçu quand initialToken change', async () => {
    const { fake, service } = makeService({ userId: null });
    const first = fake.seedShare({ payload: { ...SAMPLE_PAYLOAD, programName: 'Premier' } });
    const second = fake.seedShare({ payload: { ...SAMPLE_PAYLOAD, programName: 'Second' } });
    const view = await render(
      <ThemeProvider initialPreference="light">
        <ShareImportScreen initialToken={first.token} service={service} now={() => NOW} />
      </ThemeProvider>
    );
    expect(await screen.findByTestId('share-preview-name')).toHaveTextContent('Premier');
    await view.rerender(
      <ThemeProvider initialPreference="light">
        <ShareImportScreen initialToken={second.token} service={service} now={() => NOW} />
      </ThemeProvider>
    );
    await waitFor(() => {
      expect(screen.getByTestId('share-preview-name')).toHaveTextContent('Second');
    });
    expect(screen.getByTestId('share-import-input').props.value).toBe(
      formatShareCode(second.token)
    );
  });

  it('avertit pour un exercice retiré du catalogue et l’importe avec fallback', async () => {
    const { fake, service } = makeService({ userId: null });
    const payload = {
      version: 1 as const,
      programName: 'Programme avec retiré',
      sessions: [
        {
          name: 'Séance A',
          exercises: [
            { exerciseId: 'exercice-retire', sets: 3, reps: '10', rest: 60 },
            { exerciseId: 'squat', sets: 4, reps: '8', rest: 120 },
          ],
        },
      ],
    };
    const seeded = fake.seedShare({ payload });
    await render(
      <ThemeProvider initialPreference="light">
        <ShareImportScreen initialToken={seeded.token} service={service} now={() => NOW} />
      </ThemeProvider>
    );
    expect(await screen.findByTestId('share-preview-retired')).toHaveTextContent(
      /Exercice retiré du catalogue/
    );
    expect(screen.getByTestId('share-preview-exercise-0-0')).toHaveTextContent(
      /Exercice retiré du catalogue/
    );
    await fireEvent.press(screen.getByTestId('import-share-button'));
    expect(await screen.findByTestId('share-import-success')).toBeOnTheScreen();
    const imported = stateStore.getState().programs[0];
    expect(imported?.sessions[0]?.exercises[0]?.exerciseId).toBe('exercice-retire');
  });
});

describe('ProgramDetailScreen + ShareProgramSheet — partage et révocation (P4.1b / P4.3)', () => {
  beforeEach(() => {
    resetStore([LOCAL_PROGRAM]);
  });

  async function renderDetail(
    service: ShareService,
    handlers: {
      onOpenAccount?: () => void;
      shareFn?: (message: string) => Promise<unknown>;
    } = {}
  ) {
    await render(
      <ThemeProvider initialPreference="light">
        <ProgramDetailScreen
          programId={LOCAL_PROGRAM.id}
          shareService={service}
          onOpenAccount={handlers.onOpenAccount}
          shareFn={handlers.shareFn ?? jest.fn(async () => undefined)}
        />
      </ThemeProvider>
    );
  }

  it('affiche une invitation si le compte n’est pas connecté ou sans consentement', async () => {
    const onOpenAccount = jest.fn();
    const signedOut = makeService({ userId: null });
    await renderDetail(signedOut.service, { onOpenAccount });
    await fireEvent.press(screen.getByTestId('share-program-button'));
    expect(await screen.findByTestId('share-gate-message')).toHaveTextContent(
      /Connecte-toi à ton compte/
    );
    await fireEvent.press(screen.getByTestId('share-open-account-button'));
    expect(onOpenAccount).toHaveBeenCalledTimes(1);
    expect(signedOut.fake.mocks.createShare).not.toHaveBeenCalled();
    expect(signedOut.fake.mocks.listOwnShares).not.toHaveBeenCalled();
    await screen.unmount();

    const noConsent = makeService({ storage: createMemoryStorage() });
    await renderDetail(noConsent.service, { onOpenAccount });
    await fireEvent.press(screen.getByTestId('share-program-button'));
    expect(await screen.findByTestId('share-gate-message')).toHaveTextContent(
      /Accepte la politique de confidentialité/
    );
    expect(noConsent.fake.mocks.createShare).not.toHaveBeenCalled();
    await screen.unmount();

    const unconfigured = new ShareService(null);
    await renderDetail(unconfigured, { onOpenAccount });
    await fireEvent.press(screen.getByTestId('share-program-button'));
    expect(await screen.findByTestId('share-gate-message')).toHaveTextContent(
      SHARE_ERRORS.unconfigured
    );
    expect(screen.queryByTestId('share-open-account-button')).toBeNull();
  });

  it('crée un lien, ouvre la feuille système, copie le lien et liste le partage actif', async () => {
    const { service } = makeService();
    const shareFn = jest.fn(async () => undefined);
    await renderDetail(service, { shareFn });
    await fireEvent.press(screen.getByTestId('share-program-button'));
    expect(await screen.findByTestId('share-list-empty')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('create-share-button'));
    expect(await screen.findByTestId('share-created')).toBeOnTheScreen();
    const link = screen.getByTestId('share-created-link').props.children as string;
    expect(link).toMatch(/^https:\/\/soma\.example\.fr\/share\.html\?t=[0-9a-f]{32}$/);
    const token = link.split('t=')[1] ?? '';
    expect(screen.getByTestId('share-created-code')).toHaveTextContent(formatShareCode(token));
    expect(shareFn).toHaveBeenCalledTimes(1);
    const message = (shareFn.mock.calls[0] as unknown as [string])[0];
    expect(message).toContain(link);
    expect(message).toContain(formatShareCode(token));

    await fireEvent.press(screen.getByTestId('copy-share-link-button'));
    await waitFor(() => {
      expect(Clipboard.setStringAsync).toHaveBeenCalledWith(link);
    });
    expect(await screen.findByTestId('share-copy-status')).toHaveTextContent(/Lien copié/);
    await fireEvent.press(screen.getByTestId('copy-share-code-button'));
    await waitFor(() => {
      expect(Clipboard.setStringAsync).toHaveBeenCalledWith(formatShareCode(token));
    });
    expect(screen.getByTestId('share-copy-status')).toHaveTextContent(/Code copié/);
    expect(screen.getByTestId('share-created-code').props.selectable).toBe(true);

    const items = await screen.findAllByTestId(/^share-item-/);
    expect(items).toHaveLength(1);
    const item = items[0];
    const statusTestId = item?.props.testID as string;
    const statusEl = screen.getByTestId(`share-status-${statusTestId.replace('share-item-', '')}`);
    expect(statusEl).toHaveTextContent('Actif');
  });

  it('liste les liens actif/révoqué/expiré et révoque avec confirmation (copies conservées)', async () => {
    const { fake, service } = makeService();
    const active = fake.seedShare({
      programKey: LOCAL_PROGRAM.id,
      createdAt: new Date(NOW - 10_000).toISOString(),
      expiresAt: new Date(NOW + 86_400_000).toISOString(),
    });
    const revoked = fake.seedShare({
      programKey: LOCAL_PROGRAM.id,
      createdAt: new Date(NOW - 20_000).toISOString(),
      revokedAt: new Date(NOW - 5_000).toISOString(),
    });
    const expired = fake.seedShare({
      programKey: LOCAL_PROGRAM.id,
      createdAt: new Date(NOW - 30_000).toISOString(),
      expiresAt: new Date(NOW - 1_000).toISOString(),
    });
    fake.seedShare({ programKey: 'autre-programme' });

    await renderDetail(service);
    await fireEvent.press(screen.getByTestId('share-program-button'));
    await waitFor(() => {
      expect(screen.getByTestId(`share-item-${active.shareId}`)).toBeOnTheScreen();
    });
    expect(screen.getByTestId(`share-status-${active.shareId}`)).toHaveTextContent('Actif');
    expect(screen.getByTestId(`share-status-${revoked.shareId}`)).toHaveTextContent('Révoqué');
    expect(screen.getByTestId(`share-status-${expired.shareId}`)).toHaveTextContent('Expiré');
    expect(screen.queryByTestId(`revoke-share-${revoked.shareId}`)).toBeNull();
    expect(screen.queryByTestId(`revoke-share-${expired.shareId}`)).toBeNull();
    expect(screen.getByText(/Les copies déjà importées restent utilisables/)).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId(`revoke-share-${active.shareId}`));
    expect(screen.getByTestId('revoke-share-dialog')).toBeOnTheScreen();
    expect(screen.getByTestId('revoke-share-dialog')).toHaveTextContent(
      /Les copies déjà importées restent utilisables/
    );
    await fireEvent.press(screen.getByTestId('revoke-share-dialog-confirm'));
    expect(await screen.findByTestId('share-notice')).toHaveTextContent(
      'Lien révoqué. Les copies déjà importées restent utilisables.'
    );
    expect(fake.mocks.revokeShare).toHaveBeenCalledWith(active.shareId);
    expect(fake.state.shares.find((row) => row.id === active.shareId)?.revoked_at).not.toBeNull();
    await waitFor(() => {
      expect(screen.getByTestId(`share-status-${active.shareId}`)).toHaveTextContent('Révoqué');
    });
    expect(screen.queryByTestId(`revoke-share-${active.shareId}`)).toBeNull();
  });

  it('gère les erreurs de création, de liste et de révocation', async () => {
    const { fake, service } = makeService();
    fake.mocks.listOwnShares.mockResolvedValueOnce({
      data: null,
      error: { status: 0, message: 'Network request failed' },
    });
    const seeded = fake.seedShare({ programKey: LOCAL_PROGRAM.id });
    await renderDetail(service);
    await fireEvent.press(screen.getByTestId('share-program-button'));
    expect(await screen.findByTestId('share-list-error')).toHaveTextContent(
      /Impossible de joindre le serveur/
    );
    await fireEvent.press(screen.getByTestId('share-list-retry-button'));
    await waitFor(() => {
      expect(screen.getByTestId(`share-item-${seeded.shareId}`)).toBeOnTheScreen();
    });

    fake.mocks.createShare.mockResolvedValueOnce({
      data: null,
      error: { status: 0, message: 'Network request failed' },
    });
    await fireEvent.press(screen.getByTestId('create-share-button'));
    expect(await screen.findByTestId('share-create-error')).toHaveTextContent(SHARE_ERRORS.network);

    fake.mocks.revokeShare.mockResolvedValueOnce({
      data: null,
      error: { status: 0, message: 'Network request failed' },
    });
    await fireEvent.press(screen.getByTestId(`revoke-share-${seeded.shareId}`));
    await fireEvent.press(screen.getByTestId('revoke-share-dialog-confirm'));
    expect(await screen.findByTestId('share-list-error')).toHaveTextContent(
      /Impossible de joindre le serveur/
    );
    expect(screen.getByTestId(`share-status-${seeded.shareId}`)).toHaveTextContent('Actif');
  });

  it('conserve la liste et la révocation sans consentement courant', async () => {
    const noConsent = makeService({ storage: createMemoryStorage() });
    const seeded = noConsent.fake.seedShare({ programKey: LOCAL_PROGRAM.id });
    await renderDetail(noConsent.service);
    await fireEvent.press(screen.getByTestId('share-program-button'));
    expect(await screen.findByTestId('share-gate-message')).toHaveTextContent(
      /Accepte la politique de confidentialité/
    );
    expect(await screen.findByTestId(`share-item-${seeded.shareId}`)).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(`revoke-share-${seeded.shareId}`));
    await fireEvent.press(screen.getByTestId('revoke-share-dialog-confirm'));
    expect(await screen.findByTestId('share-notice')).toHaveTextContent(
      /copies déjà importées restent utilisables/
    );
    expect(noConsent.fake.mocks.revokeShare).toHaveBeenCalledWith(seeded.shareId);
    expect(
      noConsent.fake.state.shares.find((row) => row.id === seeded.shareId)?.revoked_at
    ).not.toBeNull();
    expect(noConsent.fake.mocks.createShare).not.toHaveBeenCalled();
  });

  it('révoque best-effort les partages actifs du programme lorsqu’il est supprimé', async () => {
    const { fake, service } = makeService();
    const active = fake.seedShare({ programKey: LOCAL_PROGRAM.id });
    const alreadyRevoked = fake.seedShare({
      programKey: LOCAL_PROGRAM.id,
      revokedAt: new Date(NOW - 1_000).toISOString(),
    });
    const otherProgram = fake.seedShare({ programKey: 'autre-programme' });
    const onBack = jest.fn();
    await render(
      <ThemeProvider initialPreference="light">
        <ProgramDetailScreen
          programId={LOCAL_PROGRAM.id}
          onBack={onBack}
          shareService={service}
          shareFn={jest.fn(async () => undefined)}
        />
      </ThemeProvider>
    );
    await fireEvent.press(screen.getByTestId('delete-program-detail-button'));
    await fireEvent.press(screen.getByTestId('delete-program-dialog-confirm'));
    expect(stateStore.getState().programs).toHaveLength(0);
    expect(onBack).toHaveBeenCalled();
    await waitFor(() => {
      expect(fake.mocks.revokeShare).toHaveBeenCalledWith(active.shareId);
    });
    expect(fake.mocks.revokeShare).toHaveBeenCalledTimes(1);
    expect(fake.mocks.revokeShare).not.toHaveBeenCalledWith(alreadyRevoked.shareId);
    expect(fake.mocks.revokeShare).not.toHaveBeenCalledWith(otherProgram.shareId);
    expect(fake.state.shares.find((row) => row.id === active.shareId)?.revoked_at).not.toBeNull();
  });
});

describe('ProgramsScreen — accès à l’import partagé', () => {
  beforeEach(() => {
    resetStore();
  });

  it('propose « Importer un programme partagé » et ouvre l’écran dédié', async () => {
    const onImportShared = jest.fn();
    await render(
      <ThemeProvider initialPreference="light">
        <ProgramsScreen onImportShared={onImportShared} />
      </ThemeProvider>
    );
    const button = screen.getByTestId('import-shared-program-button');
    expect(button).toHaveTextContent(/Importer un programme partagé/);
    await fireEvent.press(button);
    expect(onImportShared).toHaveBeenCalledTimes(1);
  });

  it('révoque aussi les partages actifs lors d’une suppression depuis la liste', async () => {
    resetStore([LOCAL_PROGRAM]);
    const { fake, service } = makeService();
    const active = fake.seedShare({ programKey: LOCAL_PROGRAM.id });
    await render(
      <ThemeProvider initialPreference="light">
        <ProgramsScreen shareService={service} />
      </ThemeProvider>
    );
    await fireEvent.press(screen.getByTestId(`delete-program-${LOCAL_PROGRAM.id}`));
    await fireEvent.press(screen.getByTestId('delete-program-dialog-confirm'));
    expect(stateStore.getState().programs).toHaveLength(0);
    await waitFor(() => {
      expect(fake.mocks.revokeShare).toHaveBeenCalledWith(active.shareId);
    });
  });
});
