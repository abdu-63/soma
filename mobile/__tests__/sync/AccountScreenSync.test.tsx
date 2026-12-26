import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';

import { AuthService } from '@/auth';
import { AccountCloudService } from '@/cloud';
import { defaultAppState } from '@/domain';
import { AccountScreen } from '@/screens';
import { stateStore } from '@/storage';
import { SYNC_ERROR_MESSAGES, SyncEngine } from '@/sync';
import { ThemeProvider } from '@/theme';

import { createFakeAuthClient, makeSession } from '../../test-utils/auth';
import { createFakeAccountCloud, createMemoryStorage } from '../../test-utils/cloud';
import { alwaysGrantedConsentGate, createGrantedConsentStorage } from '../../test-utils/legal';
import { createFakeSyncServer } from '../../test-utils/sync';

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

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

async function settle(engine: SyncEngine): Promise<void> {
  for (let index = 0; index < 60; index += 1) {
    await tick();
    const snapshot = engine.getSnapshot();
    if (snapshot.userId && snapshot.status !== 'syncing') {
      await tick();
      return;
    }
  }
}

const engines: SyncEngine[] = [];
let unmountScreen: (() => void) | null = null;

async function renderConnected() {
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
    consent: alwaysGrantedConsentGate,
  });
  engines.push(engine);
  engine.start();
  await settle(engine);
  const fakeCloud = createFakeAccountCloud();
  const cloud = new AccountCloudService(fakeCloud.client, {
    storage: createGrantedConsentStorage({}, 'user-1', 1_700_000_000_000),
    now: () => 1_700_000_000_000,
  });
  const view = await render(
    <ThemeProvider initialPreference="light">
      <AccountScreen service={auth} cloud={cloud} sync={engine} />
    </ThemeProvider>
  );
  unmountScreen = () => view.unmount();
  await screen.findByTestId('account-signed-in');
  return { engine, server, storage, auth, fakeAuth };
}

describe('AccountScreen — indicateur et bouton de synchronisation', () => {
  afterEach(async () => {
    if (unmountScreen) {
      const unmount = unmountScreen;
      unmountScreen = null;
      await act(async () => {
        unmount();
      });
    }
    while (engines.length > 0) {
      engines.pop()?.dispose();
    }
    await stateStore.flush();
    jest.restoreAllMocks();
  });

  it('affiche « Synchronisé à l’instant », le bouton manuel et conserve la section données locales', async () => {
    await renderConnected();

    expect(await screen.findByTestId('account-sync')).toBeOnTheScreen();
    await waitFor(() => {
      expect(screen.getByTestId('account-sync-status')).toHaveTextContent(
        'Synchronisé à l’instant'
      );
    });
    const button = await screen.findByTestId('account-sync-button');
    expect(button.props.accessibilityLabel).toBe('Synchroniser maintenant');
    expect(button.props.accessibilityState).toEqual({ disabled: false });
    expect(screen.getByTestId('account-sync-status').props.accessibilityLabel).toBe(
      'Synchronisation : Synchronisé à l’instant'
    );
    expect(screen.getByTestId('account-local-data')).toBeOnTheScreen();
    expect(screen.getByTestId('account-danger-zone')).toBeOnTheScreen();
  });

  it('affiche les modifications en attente, passe hors ligne en erreur réseau puis synchronise au bouton', async () => {
    const { engine, server } = await renderConnected();
    const announce = jest
      .spyOn(AccessibilityInfo, 'announceForAccessibility')
      .mockImplementation(() => undefined);
    announce.mockClear();
    server.setOffline(true);
    await act(async () => {
      stateStore.setState((current) => ({
        ...current,
        settings: { theme: 'light', sound: current.settings.sound },
      }));
    });

    await waitFor(() => {
      expect(screen.getByTestId('account-sync-status')).toHaveTextContent(
        '1 modification en attente'
      );
    });
    expect(screen.getByTestId('account-sync-button').props.accessibilityState).toEqual({
      disabled: false,
    });

    await fireEvent.press(screen.getByTestId('account-sync-button'));
    await waitFor(() => {
      expect(screen.getByTestId('account-sync-status')).toHaveTextContent(
        'Hors ligne — 1 en attente'
      );
    });
    expect(screen.getByTestId('account-sync-error')).toHaveTextContent(SYNC_ERROR_MESSAGES.network);
    expect(
      announce.mock.calls.filter(([message]) => message === SYNC_ERROR_MESSAGES.network)
    ).toHaveLength(1);
    expect(engine.getSnapshot().pendingCount).toBe(1);

    server.setOffline(false);
    await fireEvent.press(screen.getByTestId('account-sync-button'));
    await waitFor(() => {
      expect(screen.getByTestId('account-sync-status')).toHaveTextContent(
        'Synchronisé à l’instant'
      );
    });
    expect(screen.queryByTestId('account-sync-error')).toBeNull();
    expect(server.state.settings[0]?.theme).toBe('light');
    expect(
      announce.mock.calls.filter(([message]) => message === 'Synchronisation terminée.')
    ).toHaveLength(1);
  });

  it('affiche « Synchronisation… » et désactive le bouton pendant un cycle', async () => {
    const { server } = await renderConnected();
    await act(async () => {
      stateStore.setState((current) => ({
        ...current,
        settings: { theme: 'light', sound: true },
      }));
    });
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const originalPush = server.mocks.pushUserSettings.getMockImplementation();
    server.mocks.pushUserSettings.mockImplementationOnce(async (row) => {
      await gate;
      if (originalPush) return originalPush(row);
      return { data: null, error: null };
    });

    await fireEvent.press(screen.getByTestId('account-sync-button'));
    await waitFor(() => {
      expect(screen.getByTestId('account-sync-status')).toHaveTextContent('Synchronisation…');
    });
    const button = screen.getByTestId('account-sync-button');
    expect(button.props.accessibilityState).toEqual({ disabled: true });
    expect(button.props.accessibilityLabel).toBe('Synchronisation en cours');
    release();
    await waitFor(() => {
      expect(screen.getByTestId('account-sync-status')).toHaveTextContent(
        'Synchronisé à l’instant'
      );
    });
  });

  it('signale une erreur d’authentification/RLS et annonce le message', async () => {
    const { server } = await renderConnected();
    const announce = jest
      .spyOn(AccessibilityInfo, 'announceForAccessibility')
      .mockImplementation(() => undefined);
    announce.mockClear();
    server.mocks.pushUserSettings.mockResolvedValueOnce({
      data: null,
      error: { code: '42501', message: 'permission denied for table user_settings' },
    });
    await act(async () => {
      stateStore.setState((current) => ({
        ...current,
        settings: { theme: 'light', sound: true },
      }));
    });
    await fireEvent.press(screen.getByTestId('account-sync-button'));

    await waitFor(() => {
      expect(screen.getByTestId('account-sync-status')).toHaveTextContent(
        'Erreur de synchronisation'
      );
    });
    expect(screen.getByTestId('account-sync-error')).toHaveTextContent(SYNC_ERROR_MESSAGES.auth);
    expect(
      announce.mock.calls.filter(([message]) => message === SYNC_ERROR_MESSAGES.auth)
    ).toHaveLength(1);

    // Un nouvel échec du même type (backoff / nouvel essai) n'est pas réannoncé.
    server.mocks.pushUserSettings.mockResolvedValueOnce({
      data: null,
      error: { code: '42501', message: 'permission denied for table user_settings' },
    });
    await fireEvent.press(screen.getByTestId('account-sync-button'));
    await waitFor(() => {
      expect(server.mocks.pushUserSettings).toHaveBeenCalledTimes(2);
    });
    await waitFor(() => {
      expect(screen.getByTestId('account-sync-status')).toHaveTextContent(
        'Erreur de synchronisation'
      );
    });
    expect(
      announce.mock.calls.filter(([message]) => message === SYNC_ERROR_MESSAGES.auth)
    ).toHaveLength(1);
  });

  it('affiche l’entité bloquée en validation et n’annonce l’erreur qu’une fois par type', async () => {
    const { server } = await renderConnected();
    const announce = jest
      .spyOn(AccessibilityInfo, 'announceForAccessibility')
      .mockImplementation(() => undefined);
    announce.mockClear();
    server.mocks.pushUserSettings.mockResolvedValue({
      data: null,
      error: { code: '23514', message: 'check constraint violated' },
    });
    await act(async () => {
      stateStore.setState((current) => ({
        ...current,
        settings: { theme: 'dark', sound: false },
      }));
    });

    await fireEvent.press(screen.getByTestId('account-sync-button'));
    await waitFor(() => {
      expect(screen.getByTestId('account-sync-status')).toHaveTextContent(
        'Erreur de synchronisation'
      );
    });
    expect(screen.getByTestId('account-sync-blocked')).toHaveTextContent(
      'Élément bloqué : réglages'
    );
    expect(
      announce.mock.calls.filter(([message]) => message === SYNC_ERROR_MESSAGES.validation)
    ).toHaveLength(1);

    await fireEvent.press(screen.getByTestId('account-sync-button'));
    await waitFor(() => {
      expect(server.mocks.pushUserSettings).toHaveBeenCalledTimes(2);
    });
    await waitFor(() => {
      expect(screen.getByTestId('account-sync-status')).toHaveTextContent(
        'Erreur de synchronisation'
      );
    });
    expect(
      announce.mock.calls.filter(([message]) => message === SYNC_ERROR_MESSAGES.validation)
    ).toHaveLength(1);
  });

  it('désactive les boutons Importer et Supprimer pendant une synchronisation', async () => {
    const { server } = await renderConnected();
    await act(async () => {
      stateStore.setState((current) => ({
        ...current,
        programs: [
          {
            id: 'prog-link',
            name: 'Programme local',
            sessions: [
              {
                id: 'session-1',
                name: 'Séance A',
                exercises: [{ id: 'ex-1', exerciseId: 'squat', sets: 4, reps: '8', rest: 120 }],
              },
            ],
            createdAt: 1,
            updatedAt: 1,
          },
        ],
      }));
    });
    await waitFor(() => {
      expect(screen.getByTestId('account-link-button').props.accessibilityState).toEqual({
        disabled: false,
      });
    });
    expect(screen.getByTestId('account-delete-button').props.accessibilityState).toEqual({
      disabled: false,
    });

    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const originalServerTime = server.mocks.getServerTime.getMockImplementation();
    server.mocks.getServerTime.mockImplementationOnce(async () => {
      await gate;
      if (originalServerTime) return originalServerTime();
      return { data: new Date().toISOString(), error: null };
    });

    await fireEvent.press(screen.getByTestId('account-sync-button'));
    await waitFor(() => {
      expect(screen.getByTestId('account-sync-status')).toHaveTextContent('Synchronisation…');
    });
    expect(screen.getByTestId('account-link-button').props.accessibilityState).toEqual({
      disabled: true,
    });
    expect(screen.getByTestId('account-delete-button').props.accessibilityState).toEqual({
      disabled: true,
    });
    release();
    await waitFor(() => {
      expect(screen.getByTestId('account-sync-status')).toHaveTextContent(
        'Synchronisé à l’instant'
      );
    });
    await waitFor(() => {
      expect(screen.getByTestId('account-delete-button').props.accessibilityState).toEqual({
        disabled: false,
      });
    });
  });

  it('affiche le nombre de conflits résolus sans annonce supplémentaire', async () => {
    const { engine, server } = await renderConnected();
    const announce = jest
      .spyOn(AccessibilityInfo, 'announceForAccessibility')
      .mockImplementation(() => undefined);
    await act(async () => {
      stateStore.setState((current) => ({
        ...current,
        settings: { theme: 'light', sound: true },
      }));
    });
    await fireEvent.press(screen.getByTestId('account-sync-button'));
    await waitFor(() => {
      expect(server.state.settings[0]?.theme).toBe('light');
    });
    await waitFor(() => {
      expect(engine.getSnapshot().pendingCount).toBe(0);
    });
    expect(screen.queryByTestId('account-sync-conflicts')).toBeNull();

    announce.mockClear();
    // Modification concurrente côté serveur puis locale : conflit résolu (local gagne).
    server.seedSettings('user-1', { theme: 'auto', sound: false });
    await act(async () => {
      stateStore.setState((current) => ({
        ...current,
        settings: { theme: 'dark', sound: true },
      }));
    });
    await fireEvent.press(screen.getByTestId('account-sync-button'));
    await waitFor(() => {
      expect(screen.getByTestId('account-sync-conflicts')).toHaveTextContent(
        '1 conflit arbitré lors de la dernière synchronisation'
      );
    });
    expect(engine.getSnapshot().counters.conflicts).toBe(1);
    expect(engine.getSnapshot().lastCycle.conflicts).toBe(1);
    expect(
      announce.mock.calls.filter(([message]) => message === 'Synchronisation terminée.')
    ).toHaveLength(1);

    // Le compteur affiché est celui du dernier cycle : il disparaît après un cycle sans conflit.
    await fireEvent.press(screen.getByTestId('account-sync-button'));
    await waitFor(() => {
      expect(screen.queryByTestId('account-sync-conflicts')).toBeNull();
    });
    expect(engine.getSnapshot().counters.conflicts).toBe(1);
    expect(engine.getSnapshot().lastCycle.conflicts).toBe(0);
  });

  it('n’annonce pas le succès d’un cycle automatique, seulement un succès manuel', async () => {
    const { engine, server } = await renderConnected();
    const announce = jest
      .spyOn(AccessibilityInfo, 'announceForAccessibility')
      .mockImplementation(() => undefined);
    announce.mockClear();
    await act(async () => {
      stateStore.setState((current) => ({
        ...current,
        settings: { theme: 'light', sound: true },
      }));
    });
    await act(async () => {
      engine.notifyAppActive();
    });
    await waitFor(() => {
      expect(screen.getByTestId('account-sync-status')).toHaveTextContent(
        'Synchronisé à l’instant'
      );
    });
    await waitFor(() => {
      expect(server.state.settings[0]?.theme).toBe('light');
    });
    expect(
      announce.mock.calls.filter(([message]) => message === 'Synchronisation terminée.')
    ).toHaveLength(0);

    await act(async () => {
      stateStore.setState((current) => ({
        ...current,
        settings: { theme: 'dark', sound: true },
      }));
    });
    await fireEvent.press(screen.getByTestId('account-sync-button'));
    await waitFor(() => {
      expect(server.state.settings[0]?.theme).toBe('dark');
    });
    expect(
      announce.mock.calls.filter(([message]) => message === 'Synchronisation terminée.')
    ).toHaveLength(1);
  });
});
