import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';

import { AccountCloudService } from '@/cloud';
import { defaultAppState, type AppState, type CustomProgram, type WorkoutLog } from '@/domain';
import { AccountExportPayload, EXPORT_FORMAT, PRIVACY_POLICY_VERSION } from '@/legal';
import { ExportDataSheet } from '@/screens';
import { stateStore } from '@/storage';
import { ThemeProvider } from '@/theme';

import { createFakeAccountCloud, createMemoryStorage } from '../../test-utils/cloud';
import { createGrantedConsentStorage, makeConsentRecord } from '../../test-utils/legal';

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

const NOW = Date.UTC(2026, 11, 26, 14, 0, 0);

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
    programs: [localProgram],
    history: [localLog],
  };
}

function createShareDeps() {
  const writeFile = jest.fn(
    async (_fileName: string, _content: string) => 'file:///cache/export.json'
  );
  const deleteFile = jest.fn(async () => undefined);
  const isAvailable = jest.fn(async () => true);
  const shareFile = jest.fn(async () => undefined);
  return {
    deps: { writeFile, deleteFile, isAvailable, shareFile },
    writeFile,
    deleteFile,
    isAvailable,
    shareFile,
  };
}

async function renderSheet(props: Partial<Parameters<typeof ExportDataSheet>[0]> = {}) {
  const deps = createShareDeps();
  const view = await render(
    <ThemeProvider initialPreference="light">
      <ExportDataSheet
        visible
        onClose={jest.fn()}
        signedIn={false}
        now={() => NOW}
        shareDeps={deps.deps}
        {...props}
      />
    </ThemeProvider>
  );
  return { ...view, ...deps };
}

describe('ExportDataSheet — export RGPD P1.5', () => {
  beforeEach(async () => {
    (Clipboard.setStringAsync as jest.Mock).mockClear();
    stateStore.setState(stateWithData());
    await stateStore.flush();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('mode local : résume, partage un fichier JSON complet et garde le JSON consultable', async () => {
    const { writeFile, deleteFile, isAvailable, shareFile } = await renderSheet();
    expect(await screen.findByTestId('export-summary')).toBeOnTheScreen();
    expect(screen.getByTestId('export-summary-sessions')).toHaveTextContent('1');
    expect(screen.getByTestId('export-summary-programs')).toHaveTextContent('1');
    expect(screen.getByTestId('export-summary-active')).toHaveTextContent('Aucune');
    expect(screen.getByTestId('export-summary-policy')).toHaveTextContent(PRIVACY_POLICY_VERSION);
    expect(screen.getByTestId('export-cloud-local-only')).toHaveTextContent(
      /seules les données de cet appareil sont exportées/
    );

    await fireEvent.press(screen.getByTestId('export-share-button'));
    await waitFor(() => {
      expect(shareFile).toHaveBeenCalledTimes(1);
    });
    expect(isAvailable).toHaveBeenCalledTimes(1);
    expect(writeFile).toHaveBeenCalledTimes(1);
    const [fileName, content] = writeFile.mock.calls[0] ?? [];
    expect(fileName).toBe('soma-export-2026-12-26.json');
    const parsed = JSON.parse(content) as AccountExportPayload;
    expect(parsed.format).toBe(EXPORT_FORMAT);
    expect(parsed.exportedAt).toBe('2026-12-26T14:00:00.000Z');
    expect(parsed.history).toHaveLength(1);
    expect(parsed.cloud).toEqual({ status: 'not_signed_in' });
    expect(shareFile).toHaveBeenCalledWith(
      'file:///cache/export.json',
      expect.objectContaining({ mimeType: 'application/json', UTI: 'public.json' })
    );
    await waitFor(() => {
      expect(deleteFile).toHaveBeenCalledWith('file:///cache/export.json');
    });
    expect(await screen.findByTestId('export-share-status')).toHaveTextContent(
      'Export partagé : soma-export-2026-12-26.json.'
    );

    await fireEvent.press(screen.getByTestId('export-toggle-json-button'));
    expect(screen.getByTestId('export-json-fallback').props.value).toBe(content);

    await fireEvent.press(screen.getByTestId('export-copy-button'));
    await waitFor(() => {
      expect(Clipboard.setStringAsync).toHaveBeenCalledWith(content);
    });
    expect(await screen.findByTestId('export-copy-status')).toHaveTextContent(
      'JSON copié dans le presse-papiers.'
    );
  });

  it('connecté : inclut les données cloud (compteurs + JSON)', async () => {
    const fakeCloud = createFakeAccountCloud();
    const storage = createGrantedConsentStorage({}, 'user-1', NOW);
    const cloud = new AccountCloudService(fakeCloud.client, { storage, now: () => NOW });
    await cloud.acceptConsent();
    fakeCloud.state.programs.push({
      id: 'cloud-p1',
      user_id: 'user-1',
      client_key: 'prog-cloud',
      name: 'Programme cloud',
      position: 0,
    });
    fakeCloud.state.sessions.push({
      id: 'cloud-s1',
      program_id: 'cloud-p1',
      name: 'Séance cloud',
      position: 0,
    });
    fakeCloud.state.logs.push({
      user_id: 'user-1',
      client_key: 's-cloud',
      program_id: 'full-body-maison',
      program_name: 'Full body maison',
      session: 'A',
      session_name: 'Séance A',
      started_at: new Date(1_000).toISOString(),
      finished_at: new Date(2_000).toISOString(),
      duration_sec: 1,
      sets_done: 1,
      sets_total: 1,
      exercises_done: 1,
      exercises_total: 1,
      skipped: 0,
      exercises: null,
    });

    const { writeFile } = await renderSheet({
      cloud,
      signedIn: true,
      accountEmail: 'alice@example.fr',
      consent: makeConsentRecord({ grantedAt: NOW }),
    });
    expect(await screen.findByTestId('export-summary-cloud-programs')).toHaveTextContent('1');
    expect(screen.getByTestId('export-summary-cloud-logs')).toHaveTextContent('1');
    expect(screen.getByTestId('export-summary-cloud-consents')).toHaveTextContent('1');
    expect(screen.queryByTestId('export-cloud-warning')).toBeNull();

    await fireEvent.press(screen.getByTestId('export-share-button'));
    await waitFor(() => {
      expect(writeFile).toHaveBeenCalledTimes(1);
    });
    const parsed = JSON.parse(writeFile.mock.calls[0]?.[1] ?? '{}') as AccountExportPayload;
    expect(parsed.account).toEqual({ signedIn: true, email: 'alice@example.fr' });
    expect(parsed.cloud.status).toBe('included');
    if (parsed.cloud.status === 'included') {
      expect(parsed.cloud.data?.programs).toHaveLength(1);
      expect(parsed.cloud.data?.workoutLogs).toHaveLength(1);
      expect(parsed.cloud.data?.consents).toHaveLength(1);
    }
  });

  it('hors ligne : exporte quand même le local et signale les données cloud indisponibles', async () => {
    const fakeCloud = createFakeAccountCloud();
    const cloud = new AccountCloudService(fakeCloud.client, {
      storage: createMemoryStorage(),
      now: () => NOW,
    });
    fakeCloud.mocks.fetchExportData.mockResolvedValueOnce({
      data: null,
      error: { status: 0, message: 'Network request failed' },
    });
    const { writeFile } = await renderSheet({
      cloud,
      signedIn: true,
      accountEmail: 'alice@example.fr',
      consent: makeConsentRecord({ grantedAt: NOW }),
    });
    expect(await screen.findByTestId('export-cloud-warning')).toHaveTextContent(
      /Export local uniquement.*connexion internet/
    );
    expect(screen.getByTestId('export-summary-sessions')).toHaveTextContent('1');
    await fireEvent.press(screen.getByTestId('export-share-button'));
    await waitFor(() => {
      expect(writeFile).toHaveBeenCalledTimes(1);
    });
    const parsed = JSON.parse(writeFile.mock.calls[0]?.[1] ?? '{}') as AccountExportPayload;
    expect(parsed.cloud.status).toBe('unavailable');
    expect(parsed.history).toHaveLength(1);
  });

  it('partage indisponible : affiche un repli clair avec le JSON copiable', async () => {
    const writeFile = jest.fn(async () => 'file:///cache/export.json');
    const isAvailable = jest.fn(async () => false);
    const shareFile = jest.fn(async () => undefined);
    await renderSheet({ shareDeps: { writeFile, isAvailable, shareFile } });
    await screen.findByTestId('export-summary');

    await fireEvent.press(screen.getByTestId('export-share-button'));

    expect(await screen.findByTestId('export-fallback-message')).toHaveTextContent(
      /pas disponible sur cet appareil/
    );
    expect(screen.getByTestId('export-json-fallback')).toBeOnTheScreen();
    expect(JSON.parse(screen.getByTestId('export-json-fallback').props.value)).toMatchObject({
      format: EXPORT_FORMAT,
    });
    expect(writeFile).not.toHaveBeenCalled();
    expect(shareFile).not.toHaveBeenCalled();
  });

  it('connecté sans consentement valide : n’interroge pas le cloud et l’explique clairement', async () => {
    const fakeCloud = createFakeAccountCloud();
    const cloud = new AccountCloudService(fakeCloud.client, {
      storage: createMemoryStorage(),
      now: () => NOW,
    });
    const { writeFile } = await renderSheet({
      cloud,
      signedIn: true,
      accountEmail: 'alice@example.fr',
      consent: null,
    });
    expect(await screen.findByTestId('export-cloud-no-consent')).toHaveTextContent(
      /Connecté, données du compte non incluses sans consentement/
    );
    expect(fakeCloud.mocks.fetchExportData).not.toHaveBeenCalled();
    expect(screen.getByTestId('export-summary-consent')).toHaveTextContent('Aucun');
    expect(screen.queryByTestId('export-summary-cloud-programs')).toBeNull();

    await fireEvent.press(screen.getByTestId('export-share-button'));
    await waitFor(() => {
      expect(writeFile).toHaveBeenCalledTimes(1);
    });
    const parsed = JSON.parse(writeFile.mock.calls[0]?.[1] ?? '{}') as AccountExportPayload;
    expect(parsed.account).toEqual({ signedIn: true, email: 'alice@example.fr' });
    expect(parsed.cloud).toEqual({ status: 'no_consent' });
    expect(parsed.consent).toBeNull();
  });

  it('après retrait : inclut et affiche la preuve locale revoked même déconnecté', async () => {
    const storage = createMemoryStorage();
    const { writeFile } = await renderSheet({
      signedIn: false,
      accountEmail: null,
      consent: makeConsentRecord({ status: 'revoked', revokedAt: NOW }),
      cloud: new AccountCloudService(createFakeAccountCloud().client, {
        storage,
        now: () => NOW,
      }),
    });
    expect(await screen.findByTestId('export-summary-consent')).toHaveTextContent(
      /Retiré le 26\/12\/2026 \(v1-2026-12-26\)/
    );
    await fireEvent.press(screen.getByTestId('export-share-button'));
    await waitFor(() => {
      expect(writeFile).toHaveBeenCalledTimes(1);
    });
    const parsed = JSON.parse(writeFile.mock.calls[0]?.[1] ?? '{}') as AccountExportPayload;
    expect(parsed.consent).toMatchObject({
      status: 'revoked',
      version: PRIVACY_POLICY_VERSION,
      revokedAt: new Date(NOW).toISOString(),
    });
  });

  it('gère une erreur de feuille de partage en proposant le JSON', async () => {
    const writeFile = jest.fn(async () => 'file:///cache/export.json');
    const deleteFile = jest.fn(async () => undefined);
    const isAvailable = jest.fn(async () => true);
    const shareFile = jest.fn(async () => {
      throw new Error('partage refusé');
    });
    await renderSheet({ shareDeps: { writeFile, deleteFile, isAvailable, shareFile } });
    await screen.findByTestId('export-summary');

    await fireEvent.press(screen.getByTestId('export-share-button'));
    expect(await screen.findByTestId('export-fallback-message')).toHaveTextContent(
      /Le partage du fichier a échoué/
    );
    expect(screen.getByTestId('export-json-fallback')).toBeOnTheScreen();
    await waitFor(() => {
      expect(deleteFile).toHaveBeenCalledWith('file:///cache/export.json');
    });
  });
});
