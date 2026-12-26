import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo, Text } from 'react-native';

import { AuthService } from '@/auth';
import {
  ACCOUNT_CLOUD_ERRORS,
  ACCOUNT_LINK_STORAGE_KEY,
  AccountCloudService,
  formatLinkDate,
  getLocalLinkSummary,
  parseLocalLinkRecords,
} from '@/cloud';
import { defaultAppState, type AppState, type CustomProgram, type WorkoutLog } from '@/domain';
import { AccountScreen } from '@/screens';
import { stateStore } from '@/storage';
import { ThemeProvider, useTheme } from '@/theme';

import { createFakeAuthClient, makeSession } from '../../test-utils/auth';
import { createFakeAccountCloud } from '../../test-utils/cloud';
import { createGrantedConsentStorage } from '../../test-utils/legal';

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

const NOW = 1_700_000_000_000;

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

function stateWithLocalData(overrides: Partial<AppState> = {}): AppState {
  return {
    ...defaultAppState(),
    settings: { theme: 'light', sound: false },
    programs: [localProgram],
    history: [localLog],
    ...overrides,
  };
}

async function signedInService() {
  const fakeAuth = createFakeAuthClient(makeSession('alice@example.fr'));
  const service = new AuthService(fakeAuth.client);
  await service.init();
  return { fakeAuth, service };
}

function ThemeProbe() {
  const { preference } = useTheme();
  return <Text testID="theme-probe">{preference}</Text>;
}

async function renderAccount(service: AuthService, cloud: AccountCloudService) {
  const view = await render(
    <ThemeProvider initialPreference="light">
      <ThemeProbe />
      <AccountScreen service={service} cloud={cloud} />
    </ThemeProvider>
  );
  await screen.findByTestId('account-signed-in');
  return view;
}

describe('AccountScreen — liaison local → compte', () => {
  beforeEach(async () => {
    stateStore.setState(defaultAppState());
    await stateStore.flush();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('affiche les compteurs, l’état vide et désactive le bouton Import', async () => {
    const { service } = await signedInService();
    const fakeCloud = createFakeAccountCloud();
    const cloud = new AccountCloudService(fakeCloud.client, {
      storage: createGrantedConsentStorage(),
      now: () => NOW,
    });
    await renderAccount(service, cloud);

    expect(await screen.findByTestId('account-local-data')).toBeOnTheScreen();
    expect(screen.getByTestId('account-local-counts')).toHaveTextContent(
      '0 séance · 0 programme personnalisé'
    );
    expect(screen.getByTestId('account-local-empty')).toBeOnTheScreen();
    expect(screen.getByTestId('account-link-status')).toHaveTextContent('Non importées');
    const button = screen.getByTestId('account-link-button');
    expect(button.props.accessibilityState).toEqual({ disabled: true });

    await fireEvent.press(button);
    expect(screen.queryByTestId('account-link-confirm')).toBeNull();
  });

  it('confirme puis importe les données locales sans les effacer', async () => {
    const state = stateWithLocalData();
    stateStore.setState(state);
    await stateStore.flush();
    const snapshot = JSON.stringify(stateStore.getState());
    const { service } = await signedInService();
    const fakeCloud = createFakeAccountCloud();
    const storage = createGrantedConsentStorage();
    const cloud = new AccountCloudService(fakeCloud.client, {
      storage,
      now: () => NOW,
    });
    await renderAccount(service, cloud);

    const button = screen.getByTestId('account-link-button');
    await waitFor(() => {
      expect(button.props.accessibilityState).toEqual({ disabled: false });
    });
    expect(screen.getByTestId('account-local-counts')).toHaveTextContent(
      '1 séance · 1 programme personnalisé'
    );

    await fireEvent.press(button);
    expect(screen.getByTestId('account-link-confirm')).toBeOnTheScreen();
    expect(screen.getByTestId('account-link-confirm')).toHaveTextContent(
      /restent sur cet appareil/
    );
    expect(fakeCloud.mocks.upsertUserSettings).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId('account-link-confirm-confirm'));

    await waitFor(() => {
      expect(screen.getByTestId('account-link-notice')).toHaveTextContent(/Import terminé/);
    });
    expect(screen.getByTestId('account-link-notice')).toHaveTextContent(/1 réglage/);
    expect(screen.queryByTestId('account-notice')).toBeNull();
    expect(fakeCloud.state.settings).toEqual([{ user_id: 'user-1', theme: 'light', sound: false }]);
    expect(fakeCloud.state.programs).toHaveLength(1);
    expect(fakeCloud.state.sessions).toHaveLength(1);
    expect(fakeCloud.state.exercises).toHaveLength(1);
    expect(fakeCloud.state.logs).toHaveLength(1);
    expect(JSON.stringify(stateStore.getState())).toBe(snapshot);

    await waitFor(() => {
      expect(screen.getByTestId('account-link-status')).toHaveTextContent(
        `Importées le ${formatLinkDate(NOW)}`
      );
    });
    expect(screen.getByTestId('account-link-button').props.accessibilityState).toEqual({
      disabled: true,
    });
    const record = parseLocalLinkRecords(storage.values.get(ACCOUNT_LINK_STORAGE_KEY) ?? '')[
      'user-1'
    ];
    expect(record?.userId).toBe('user-1');
  });

  it('affiche « Importées le … » pour une liaison déjà enregistrée', async () => {
    const state = stateWithLocalData();
    stateStore.setState(state);
    await stateStore.flush();
    const fingerprint = getLocalLinkSummary(state, { userId: 'user-1' }).fingerprint;
    const storage = createGrantedConsentStorage({
      [ACCOUNT_LINK_STORAGE_KEY]: JSON.stringify({
        userId: 'user-1',
        linkedAt: NOW,
        counts: { sessions: 1, programs: 1 },
        fingerprint,
      }),
    });
    const { service } = await signedInService();
    const fakeCloud = createFakeAccountCloud();
    const cloud = new AccountCloudService(fakeCloud.client, { storage, now: () => NOW });
    await renderAccount(service, cloud);

    await waitFor(() => {
      expect(screen.getByTestId('account-link-status')).toHaveTextContent(
        `Importées le ${formatLinkDate(NOW)}`
      );
    });
    expect(screen.getByTestId('account-link-button').props.accessibilityState).toEqual({
      disabled: true,
    });
  });

  it('affiche une erreur annoncée et conserve les données locales si l’import échoue', async () => {
    const state = stateWithLocalData();
    stateStore.setState(state);
    await stateStore.flush();
    const snapshot = JSON.stringify(stateStore.getState());
    const { service } = await signedInService();
    const fakeCloud = createFakeAccountCloud();
    fakeCloud.mocks.upsertUserSettings.mockResolvedValueOnce({
      data: null,
      error: { status: 0, message: 'Network request failed' },
    });
    const cloud = new AccountCloudService(fakeCloud.client, {
      storage: createGrantedConsentStorage(),
      now: () => NOW,
    });
    const announce = jest
      .spyOn(AccessibilityInfo, 'announceForAccessibility')
      .mockImplementation(() => undefined);
    await renderAccount(service, cloud);

    await fireEvent.press(screen.getByTestId('account-link-button'));
    await fireEvent.press(screen.getByTestId('account-link-confirm-confirm'));

    await waitFor(() => {
      expect(screen.getByTestId('account-link-error')).toHaveTextContent(
        ACCOUNT_CLOUD_ERRORS.network
      );
    });
    expect(
      announce.mock.calls.filter(([message]) => message === ACCOUNT_CLOUD_ERRORS.network)
    ).toHaveLength(1);
    expect(JSON.stringify(stateStore.getState())).toBe(snapshot);
    expect(screen.getByTestId('account-link-status')).toHaveTextContent('Non importées');
    expect(screen.queryByTestId('account-link-notice')).toBeNull();
    expect(screen.queryByTestId('account-notice')).toBeNull();
  });

  it('affiche une erreur dans la carte et débloque le bouton si la promesse rejette', async () => {
    const state = stateWithLocalData();
    stateStore.setState(state);
    await stateStore.flush();
    const snapshot = JSON.stringify(stateStore.getState());
    const { service } = await signedInService();
    const fakeCloud = createFakeAccountCloud();
    const cloud = new AccountCloudService(fakeCloud.client, {
      storage: createGrantedConsentStorage(),
      now: () => NOW,
    });
    jest.spyOn(cloud, 'linkLocalData').mockRejectedValueOnce(new Error('boom inattendu'));
    await renderAccount(service, cloud);

    await fireEvent.press(screen.getByTestId('account-link-button'));
    await fireEvent.press(screen.getByTestId('account-link-confirm-confirm'));

    await waitFor(() => {
      expect(screen.getByTestId('account-link-error')).toHaveTextContent(
        ACCOUNT_CLOUD_ERRORS.linkFailed
      );
    });
    expect(screen.getByTestId('account-link-button').props.accessibilityLabel).toBe(
      'Importer mes données dans mon compte'
    );
    expect(JSON.stringify(stateStore.getState())).toBe(snapshot);
  });

  it('affiche « Non importées » sans crash si la lecture du suivi échoue', async () => {
    const state = stateWithLocalData();
    stateStore.setState(state);
    await stateStore.flush();
    const { service } = await signedInService();
    const fakeCloud = createFakeAccountCloud();
    const cloud = new AccountCloudService(fakeCloud.client, {
      storage: createGrantedConsentStorage(),
      now: () => NOW,
    });
    jest.spyOn(cloud, 'loadLinkRecord').mockRejectedValueOnce(new Error('storage illisible'));
    await renderAccount(service, cloud);

    await waitFor(() => {
      expect(screen.getByTestId('account-link-status')).toHaveTextContent('Non importées');
    });
    expect(screen.getByTestId('account-local-counts')).toHaveTextContent(
      '1 séance · 1 programme personnalisé'
    );
  });
});

describe('AccountScreen — suppression de compte', () => {
  beforeEach(async () => {
    stateStore.setState(defaultAppState());
    await stateStore.flush();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('exige le dialogue de confirmation et n’appelle rien si on annule', async () => {
    const state = stateWithLocalData();
    stateStore.setState(state);
    await stateStore.flush();
    const { service, fakeAuth } = await signedInService();
    const fakeCloud = createFakeAccountCloud();
    const clearSpy = jest.spyOn(stateStore, 'clear');
    const cloud = new AccountCloudService(fakeCloud.client, {
      storage: createGrantedConsentStorage(),
      now: () => NOW,
    });
    await renderAccount(service, cloud);

    await fireEvent.press(screen.getByTestId('account-delete-button'));
    expect(screen.getByTestId('account-delete-confirm')).toBeOnTheScreen();
    expect(screen.getByText(/irréversible/i)).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('account-delete-confirm-cancel'));

    expect(fakeCloud.mocks.deleteOwnAccount).not.toHaveBeenCalled();
    expect(clearSpy).not.toHaveBeenCalled();
    expect(fakeAuth.signOut).not.toHaveBeenCalled();
    expect(service.getState()).toEqual({ status: 'signedIn', email: 'alice@example.fr' });
    expect(JSON.stringify(stateStore.getState())).toBe(JSON.stringify(state));
  });

  it('supprime côté serveur puis purge la session, l’état local et le suivi', async () => {
    const state = stateWithLocalData();
    stateStore.setState(state);
    await stateStore.flush();
    const { service, fakeAuth } = await signedInService();
    const fakeCloud = createFakeAccountCloud();
    const storage = createGrantedConsentStorage({
      [ACCOUNT_LINK_STORAGE_KEY]: JSON.stringify({
        userId: 'user-1',
        linkedAt: NOW,
        counts: { sessions: 1, programs: 1 },
        fingerprint: 'abc',
      }),
    });
    const clearSpy = jest.spyOn(stateStore, 'clear');
    const cloud = new AccountCloudService(fakeCloud.client, { storage, now: () => NOW });
    await renderAccount(service, cloud);
    expect(screen.getByTestId('theme-probe')).toHaveTextContent('light');

    await fireEvent.press(screen.getByTestId('account-delete-button'));
    await fireEvent.press(screen.getByTestId('account-delete-confirm-confirm'));

    await waitFor(() => {
      expect(service.getState()).toEqual({ status: 'signedOut', email: null });
    });
    expect(fakeCloud.mocks.deleteOwnAccount).toHaveBeenCalledTimes(1);
    expect(fakeAuth.signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(clearSpy).toHaveBeenCalledTimes(1);
    expect(stateStore.getState()).toEqual(defaultAppState());
    expect(storage.values.has(ACCOUNT_LINK_STORAGE_KEY)).toBe(false);
    expect(screen.getByTestId('theme-probe')).toHaveTextContent('dark');
    expect(await screen.findByTestId('account-notice')).toHaveTextContent(
      'Ton compte et tes données ont été supprimés.'
    );
    expect(screen.getByTestId('account-email-input')).toBeOnTheScreen();
    expect(screen.queryByTestId('account-signed-in')).toBeNull();
  });

  it('purge la session même si la déconnexion locale échoue après suppression', async () => {
    const state = stateWithLocalData();
    stateStore.setState(state);
    await stateStore.flush();
    const { service, fakeAuth } = await signedInService();
    fakeAuth.signOut.mockRejectedValueOnce(new Error('stockage session cassé'));
    const fakeCloud = createFakeAccountCloud();
    const cloud = new AccountCloudService(fakeCloud.client, {
      storage: createGrantedConsentStorage(),
      now: () => NOW,
    });
    await renderAccount(service, cloud);

    await fireEvent.press(screen.getByTestId('account-delete-button'));
    await fireEvent.press(screen.getByTestId('account-delete-confirm-confirm'));

    await waitFor(() => {
      expect(service.getState()).toEqual({ status: 'signedOut', email: null });
    });
    expect(stateStore.getState()).toEqual(defaultAppState());
    expect(fakeAuth.signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(await screen.findByTestId('account-notice')).toHaveTextContent(
      'Ton compte et tes données ont été supprimés.'
    );
  });

  it('affiche l’erreur dans la zone de danger et débloque le bouton si la promesse rejette', async () => {
    const state = stateWithLocalData();
    stateStore.setState(state);
    await stateStore.flush();
    const snapshot = JSON.stringify(stateStore.getState());
    const { service, fakeAuth } = await signedInService();
    const fakeCloud = createFakeAccountCloud();
    const clearSpy = jest.spyOn(stateStore, 'clear');
    const cloud = new AccountCloudService(fakeCloud.client, {
      storage: createGrantedConsentStorage(),
      now: () => NOW,
    });
    jest.spyOn(cloud, 'deleteOwnAccount').mockRejectedValueOnce(new Error('boom inattendu'));
    await renderAccount(service, cloud);

    await fireEvent.press(screen.getByTestId('account-delete-button'));
    await fireEvent.press(screen.getByTestId('account-delete-confirm-confirm'));

    await waitFor(() => {
      expect(screen.getByTestId('account-delete-error')).toHaveTextContent(
        ACCOUNT_CLOUD_ERRORS.deleteFailed
      );
    });
    expect(clearSpy).not.toHaveBeenCalled();
    expect(fakeAuth.signOut).not.toHaveBeenCalled();
    expect(service.getState()).toEqual({ status: 'signedIn', email: 'alice@example.fr' });
    expect(JSON.stringify(stateStore.getState())).toBe(snapshot);
    expect(screen.getByTestId('account-delete-button').props.accessibilityLabel).toBe(
      'Supprimer mon compte'
    );
  });

  it('conserve compte et données locales si la suppression serveur échoue', async () => {
    const state = stateWithLocalData();
    stateStore.setState(state);
    await stateStore.flush();
    const snapshot = JSON.stringify(stateStore.getState());
    const { service, fakeAuth } = await signedInService();
    const fakeCloud = createFakeAccountCloud();
    fakeCloud.mocks.deleteOwnAccount.mockResolvedValueOnce({
      data: null,
      error: { status: 0, message: 'Network request failed' },
    });
    const clearSpy = jest.spyOn(stateStore, 'clear');
    const cloud = new AccountCloudService(fakeCloud.client, {
      storage: createGrantedConsentStorage(),
      now: () => NOW,
    });
    await renderAccount(service, cloud);

    await fireEvent.press(screen.getByTestId('account-delete-button'));
    await fireEvent.press(screen.getByTestId('account-delete-confirm-confirm'));

    await waitFor(() => {
      expect(screen.getByTestId('account-delete-error')).toHaveTextContent(
        ACCOUNT_CLOUD_ERRORS.network
      );
    });
    expect(clearSpy).not.toHaveBeenCalled();
    expect(fakeAuth.signOut).not.toHaveBeenCalled();
    expect(service.getState()).toEqual({ status: 'signedIn', email: 'alice@example.fr' });
    expect(JSON.stringify(stateStore.getState())).toBe(snapshot);
    expect(screen.getByTestId('account-signed-in')).toBeOnTheScreen();
    expect(screen.queryByTestId('account-notice')).toBeNull();
  });

  it('signale clairement l’absence de client cloud sans effacer de données', async () => {
    const state = stateWithLocalData();
    stateStore.setState(state);
    await stateStore.flush();
    const { service, fakeAuth } = await signedInService();
    const clearSpy = jest.spyOn(stateStore, 'clear');
    const cloud = new AccountCloudService(null, {
      storage: createGrantedConsentStorage(),
      now: () => NOW,
    });
    await renderAccount(service, cloud);

    await fireEvent.press(screen.getByTestId('account-delete-button'));
    await fireEvent.press(screen.getByTestId('account-delete-confirm-confirm'));

    await waitFor(() => {
      expect(screen.getByTestId('account-delete-error')).toHaveTextContent(
        ACCOUNT_CLOUD_ERRORS.unconfigured
      );
    });
    expect(clearSpy).not.toHaveBeenCalled();
    expect(fakeAuth.signOut).not.toHaveBeenCalled();
    expect(service.getState()).toEqual({ status: 'signedIn', email: 'alice@example.fr' });
    expect(JSON.stringify(stateStore.getState())).toBe(JSON.stringify(state));
  });
});
