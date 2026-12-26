import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo, Linking } from 'react-native';

import { AuthService } from '@/auth';
import { AccountCloudService } from '@/cloud';
import { defaultAppState } from '@/domain';
import {
  CONSENT_STORAGE_KEY,
  PRIVACY_POLICY_LABEL,
  PRIVACY_POLICY_TYPE,
  PRIVACY_POLICY_VERSION,
  formatLegalDate,
  parseLocalConsentRecords,
} from '@/legal';
import { AccountScreen } from '@/screens';
import { stateStore } from '@/storage';
import { SyncEngine } from '@/sync';
import { ThemeProvider } from '@/theme';

import { createFakeAuthClient, makeSession } from '../../test-utils/auth';
import { createFakeAccountCloud, createMemoryStorage } from '../../test-utils/cloud';
import {
  alwaysGrantedConsentGate,
  consentStorageValue,
  makeConsentRecord,
} from '../../test-utils/legal';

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
const engines: SyncEngine[] = [];

async function renderSignedIn(
  options: {
    storage?: ReturnType<typeof createMemoryStorage>;
    now?: () => number;
  } = {}
) {
  const fakeAuth = createFakeAuthClient(makeSession('alice@example.fr'));
  const auth = new AuthService(fakeAuth.client);
  await auth.init();
  const fakeCloud = createFakeAccountCloud();
  const storage = options.storage ?? createMemoryStorage();
  const cloud = new AccountCloudService(fakeCloud.client, {
    storage,
    now: options.now ?? (() => NOW),
  });
  const sync = new SyncEngine({
    client: null,
    storage: createMemoryStorage(),
    auth,
    consent: alwaysGrantedConsentGate,
  });
  engines.push(sync);
  const view = await render(
    <ThemeProvider initialPreference="light">
      <AccountScreen service={auth} cloud={cloud} sync={sync} />
    </ThemeProvider>
  );
  return { ...view, fakeAuth, auth, fakeCloud, cloud, storage };
}

describe('AccountScreen — consentement P1.5', () => {
  beforeEach(async () => {
    stateStore.setState(defaultAppState());
    await stateStore.flush();
  });

  afterEach(() => {
    while (engines.length > 0) engines.pop()?.dispose();
    jest.restoreAllMocks();
  });

  it('affiche l’étape de consentement avant connexion aux fonctions du compte', async () => {
    await renderSignedIn();
    expect(await screen.findByTestId('account-consent-gate')).toBeOnTheScreen();
    expect(screen.getByTestId('consent-policy-version')).toHaveTextContent(
      `Politique de confidentialité · ${PRIVACY_POLICY_LABEL}`
    );
    expect(screen.getByText(/Âge minimum : 15 ans/)).toBeOnTheScreen();
    expect(screen.queryByTestId('account-signed-in')).toBeNull();
    expect(screen.queryByTestId('account-link-button')).toBeNull();

    const checkbox = screen.getByTestId('consent-checkbox');
    expect(checkbox.props.accessibilityState).toEqual({ checked: false, disabled: false });
    const accept = screen.getByTestId('consent-accept-button');
    expect(accept.props.accessibilityState).toEqual({ disabled: true });
    expect(screen.getByTestId('consent-refuse-button')).toBeOnTheScreen();
  });

  it('accepte : enregistre localement, insère dans consents et affiche version et date', async () => {
    const { fakeCloud, storage } = await renderSignedIn();
    const announce = jest
      .spyOn(AccessibilityInfo, 'announceForAccessibility')
      .mockImplementation(() => undefined);
    await screen.findByTestId('account-consent-gate');

    await fireEvent.press(screen.getByTestId('consent-checkbox'));
    expect(screen.getByTestId('consent-checkbox').props.accessibilityState).toMatchObject({
      checked: true,
    });
    const accept = screen.getByTestId('consent-accept-button');
    expect(accept.props.accessibilityState).toEqual({ disabled: false });
    await fireEvent.press(accept);

    expect(await screen.findByTestId('account-signed-in')).toBeOnTheScreen();
    expect(fakeCloud.mocks.insertConsent).toHaveBeenCalledWith({
      user_id: 'user-1',
      type: PRIVACY_POLICY_TYPE,
      version: PRIVACY_POLICY_VERSION,
      granted_at: new Date(NOW).toISOString(),
      document_url: null,
    });
    expect(fakeCloud.state.consents).toHaveLength(1);
    expect(screen.getByTestId('account-consent-status')).toHaveTextContent(
      `Consentement accepté le ${formatLegalDate(NOW)}`
    );
    expect(screen.getByTestId('account-consent-version')).toHaveTextContent(
      `Version acceptée : ${PRIVACY_POLICY_VERSION}`
    );
    expect(screen.getByTestId('privacy-policy-version')).toHaveTextContent(/v1 \(26\/12\/2026\)/);
    expect(screen.getByTestId('privacy-subprocessors')).toHaveTextContent(/Supabase/);
    const stored = parseLocalConsentRecords(storage.values.get(CONSENT_STORAGE_KEY) ?? '')[
      'user-1'
    ];
    expect(stored).toMatchObject({
      type: PRIVACY_POLICY_TYPE,
      version: PRIVACY_POLICY_VERSION,
      status: 'granted',
      serverSynced: true,
    });
    expect(
      announce.mock.calls.filter(([message]) => /Consentement enregistré le/.test(message))
    ).toHaveLength(1);
  });

  it('refuse : reste en mode local, déconnecte et n’envoie aucune donnée', async () => {
    const state = {
      ...defaultAppState(),
      settings: { theme: 'light' as const, sound: false },
    };
    stateStore.setState(state);
    await stateStore.flush();
    const snapshot = JSON.stringify(stateStore.getState());
    const { fakeAuth, fakeCloud, storage } = await renderSignedIn();
    await screen.findByTestId('account-consent-gate');

    await fireEvent.press(screen.getByTestId('consent-refuse-button'));

    await waitFor(() => {
      expect(screen.getByTestId('account-signed-out')).toBeOnTheScreen();
    });
    expect(fakeCloud.mocks.deleteOwnAccount).toHaveBeenCalledTimes(1);
    expect(fakeAuth.signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(fakeCloud.mocks.insertConsent).not.toHaveBeenCalled();
    expect(fakeCloud.state.consents).toHaveLength(0);
    expect(storage.values.has(CONSENT_STORAGE_KEY)).toBe(false);
    expect(JSON.stringify(stateStore.getState())).toBe(snapshot);
    expect(screen.getByTestId('account-notice')).toHaveTextContent(
      /Ton compte a été supprimé : tu restes en mode local/
    );
    expect(screen.getByTestId('account-notice')).toHaveTextContent(
      /aucune donnée de séance n’a été envoyée/
    );
    expect(screen.getByTestId('account-consent-none')).toBeOnTheScreen();
  });

  it('refuse hors ligne : affiche un message honnête et ne déconnecte pas si la suppression échoue', async () => {
    const { fakeAuth, fakeCloud } = await renderSignedIn();
    await screen.findByTestId('account-consent-gate');
    fakeCloud.mocks.deleteOwnAccount.mockResolvedValueOnce({
      data: null,
      error: { status: 0, message: 'Network request failed' },
    });

    await fireEvent.press(screen.getByTestId('consent-refuse-button'));

    expect(await screen.findByTestId('consent-error')).toHaveTextContent(
      /Ton compte n’a pas pu être supprimé/
    );
    expect(screen.getByTestId('consent-error')).toHaveTextContent(
      /Aucune donnée de séance n’a été envoyée/
    );
    expect(fakeAuth.signOut).not.toHaveBeenCalled();
    expect(screen.getByTestId('account-consent-gate')).toBeOnTheScreen();
    expect(fakeCloud.mocks.insertConsent).not.toHaveBeenCalled();
  });

  it('affiche le rappel de retrait pour un compte ayant retiré son consentement', async () => {
    const storage = createMemoryStorage({
      [CONSENT_STORAGE_KEY]: consentStorageValue(
        makeConsentRecord({ status: 'revoked', revokedAt: NOW, serverSynced: false })
      ),
    });
    await renderSignedIn({ storage });
    expect(await screen.findByTestId('account-consent-gate')).toBeOnTheScreen();
    expect(screen.getByTestId('consent-revoked-note')).toHaveTextContent(
      new RegExp(`Consentement retiré le ${formatLegalDate(NOW)}`)
    );
    expect(screen.queryByTestId('account-signed-in')).toBeNull();
  });

  it('retire le consentement : confirme, révoque, déconnecte et conserve le retrait local', async () => {
    const storage = createMemoryStorage({
      [CONSENT_STORAGE_KEY]: consentStorageValue(makeConsentRecord()),
    });
    const { fakeAuth, fakeCloud } = await renderSignedIn({ storage });
    await screen.findByTestId('account-signed-in');

    await fireEvent.press(screen.getByTestId('account-consent-withdraw-button'));
    expect(screen.getByTestId('account-consent-withdraw-confirm')).toBeOnTheScreen();
    expect(screen.getByText(/suspendue jusqu’à un nouvel accord/)).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('account-consent-withdraw-confirm-confirm'));

    await waitFor(() => {
      expect(screen.getByTestId('account-signed-out')).toBeOnTheScreen();
    });
    expect(fakeCloud.mocks.revokeConsent).toHaveBeenCalledWith(PRIVACY_POLICY_TYPE, null);
    expect(fakeAuth.signOut).toHaveBeenCalled();
    const record = parseLocalConsentRecords(storage.values.get(CONSENT_STORAGE_KEY) ?? '')[
      'user-1'
    ];
    expect(record).toMatchObject({ status: 'revoked', revokedAt: NOW });
    expect(screen.getByTestId('account-notice')).toHaveTextContent(/Consentement retiré/);

    // La preuve locale de retrait reste affichée et incluse dans l'export local.
    expect(await screen.findByTestId('account-consent-local')).toHaveTextContent(
      /Consentement retiré le 26\/12\/2026/
    );
    await fireEvent.press(screen.getByTestId('account-export-button'));
    expect(await screen.findByTestId('export-summary-consent')).toHaveTextContent(
      /Retiré le 26\/12\/2026/
    );
    await fireEvent.press(screen.getByTestId('export-toggle-json-button'));
    const payload = JSON.parse(screen.getByTestId('export-json-fallback').props.value) as {
      consent: { status: string; version: string };
      cloud: { status: string };
    };
    expect(payload.consent).toMatchObject({
      status: 'revoked',
      version: PRIVACY_POLICY_VERSION,
    });
    expect(payload.cloud).toEqual({ status: 'not_signed_in' });
  });

  it('changement de version : ancien accord → porte de consentement → ré-acceptation', async () => {
    const oldVersion = 'v0-2026-01-01';
    const storage = createMemoryStorage({
      [CONSENT_STORAGE_KEY]: consentStorageValue(
        makeConsentRecord({ version: oldVersion, grantedAt: NOW - 86_400_000 })
      ),
    });
    const { fakeCloud } = await renderSignedIn({ storage });

    expect(await screen.findByTestId('account-consent-gate')).toBeOnTheScreen();
    expect(screen.getByTestId('consent-outdated-note')).toHaveTextContent(
      new RegExp(`La politique a changé \\(version acceptée : ${oldVersion}\\)`)
    );
    expect(screen.queryByTestId('account-signed-in')).toBeNull();

    await fireEvent.press(screen.getByTestId('consent-checkbox'));
    await fireEvent.press(screen.getByTestId('consent-accept-button'));

    expect(await screen.findByTestId('account-signed-in')).toBeOnTheScreen();
    expect(fakeCloud.mocks.insertConsent).toHaveBeenCalledWith(
      expect.objectContaining({
        type: PRIVACY_POLICY_TYPE,
        version: PRIVACY_POLICY_VERSION,
        granted_at: new Date(NOW).toISOString(),
      })
    );
    expect(screen.getByTestId('account-consent-version')).toHaveTextContent(
      `Version acceptée : ${PRIVACY_POLICY_VERSION}`
    );
    const record = parseLocalConsentRecords(storage.values.get(CONSENT_STORAGE_KEY) ?? '')[
      'user-1'
    ];
    expect(record?.version).toBe(PRIVACY_POLICY_VERSION);
  });

  it('ouvre la politique publiée via Linking quand EXPO_PUBLIC_SITE_URL est configuré', async () => {
    const previous = process.env.EXPO_PUBLIC_SITE_URL;
    process.env.EXPO_PUBLIC_SITE_URL = 'https://soma.example.fr';
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    try {
      const storage = createMemoryStorage({
        [CONSENT_STORAGE_KEY]: consentStorageValue(makeConsentRecord()),
      });
      await renderSignedIn({ storage });
      await screen.findByTestId('account-privacy');
      await fireEvent.press(screen.getByTestId('privacy-policy-link'));
      await waitFor(() => {
        expect(openURL).toHaveBeenCalledWith('https://soma.example.fr/privacy.html');
      });
      expect(screen.queryByTestId('privacy-policy-content')).toBeNull();
    } finally {
      if (previous === undefined) delete process.env.EXPO_PUBLIC_SITE_URL;
      else process.env.EXPO_PUBLIC_SITE_URL = previous;
    }
  });

  it('affiche la politique intégrée dans l’app quand aucune URL n’est configurée', async () => {
    const previous = process.env.EXPO_PUBLIC_SITE_URL;
    delete process.env.EXPO_PUBLIC_SITE_URL;
    try {
      const storage = createMemoryStorage({
        [CONSENT_STORAGE_KEY]: consentStorageValue(makeConsentRecord()),
      });
      await renderSignedIn({ storage });
      await screen.findByTestId('account-privacy');
      await fireEvent.press(screen.getByTestId('privacy-policy-link'));
      expect(await screen.findByTestId('privacy-policy-content')).toBeOnTheScreen();
      expect(screen.getByTestId('privacy-section-retention')).toHaveTextContent(/30 jours/);
      expect(screen.getByTestId('privacy-section-rights')).toHaveTextContent(/CNIL/);
    } finally {
      if (previous !== undefined) process.env.EXPO_PUBLIC_SITE_URL = previous;
    }
  });
});
