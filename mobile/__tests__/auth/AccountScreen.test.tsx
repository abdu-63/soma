import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo, TextInput } from 'react-native';

import { AUTH_ERRORS, AuthService } from '@/auth';
import { AccountCloudService } from '@/cloud';
import { defaultAppState } from '@/domain';
import { AccountScreen } from '@/screens';
import { stateStore } from '@/storage';
import { ThemeProvider } from '@/theme';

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

const INTRO =
  'Le compte est optionnel. Sans compte, tes données restent sur cet appareil. Le compte servira à synchroniser, partager et utiliser le coach IA.';

async function renderAccount(service: AuthService, onBack = jest.fn()) {
  const fakeCloud = createFakeAccountCloud();
  const cloud = new AccountCloudService(fakeCloud.client, {
    storage: createGrantedConsentStorage(),
  });
  const result = await render(
    <ThemeProvider initialPreference="light">
      <AccountScreen service={service} onBack={onBack} cloud={cloud} />
    </ThemeProvider>
  );
  if (service.getState().status === 'signedIn') {
    await screen.findByTestId('account-signed-in');
  }
  return { ...result, onBack };
}

async function sendCode(email = 'alice@example.fr') {
  await fireEvent.changeText(screen.getByTestId('account-email-input'), email);
  await fireEvent.press(screen.getByTestId('account-send-code-button'));
  await waitFor(() => {
    expect(screen.getByTestId('account-code-input')).toBeOnTheScreen();
  });
}

describe('AccountScreen', () => {
  beforeEach(async () => {
    stateStore.setState(defaultAppState());
    await stateStore.flush();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('affiche un message explicite quand Supabase n’est pas configuré', async () => {
    const service = new AuthService(null);
    await service.init();

    await renderAccount(service);

    expect(screen.getByRole('header', { name: 'Compte' })).toBeOnTheScreen();
    expect(screen.getByText(INTRO)).toBeOnTheScreen();
    expect(screen.getByTestId('account-unconfigured')).toBeOnTheScreen();
    expect(screen.getByText(/pas configurée sur cet appareil/)).toBeOnTheScreen();
    expect(screen.queryByTestId('account-email-input')).toBeNull();
    expect(screen.queryByTestId('account-verify-button')).toBeNull();
  });

  it('envoie un code à l’e-mail normalisé puis bloque un renvoi immédiat (cooldown)', async () => {
    const fake = createFakeAuthClient();
    const service = new AuthService(fake.client);
    const announce = jest
      .spyOn(AccessibilityInfo, 'announceForAccessibility')
      .mockImplementation(() => undefined);
    await service.init();
    await renderAccount(service);

    await fireEvent.changeText(screen.getByLabelText('Adresse e-mail'), '  Alice@Example.FR ');
    await fireEvent.press(screen.getByTestId('account-send-code-button'));

    await waitFor(() => {
      expect(fake.signInWithOtp).toHaveBeenCalledTimes(1);
    });
    expect(fake.signInWithOtp).toHaveBeenCalledWith({
      email: 'alice@example.fr',
      options: { shouldCreateUser: true, emailRedirectTo: undefined },
    });
    expect(await screen.findByTestId('account-code-input')).toBeOnTheScreen();
    expect(screen.getByTestId('account-notice')).toHaveTextContent(
      /Code envoyé à alice@example\.fr/
    );
    expect(screen.getByTestId('account-notice').props.accessibilityLiveRegion).toBeUndefined();
    const notices = announce.mock.calls.filter(([message]) =>
      /^Code envoyé à alice@example\.fr/.test(message)
    );
    expect(notices).toHaveLength(1);

    const resend = screen.getByTestId('account-resend-button');
    expect(resend.props.accessibilityState).toEqual({ disabled: true });
    expect(screen.getByText(/Renvoyer le code \(\d+ s\)/)).toBeOnTheScreen();
    await fireEvent.press(resend);
    expect(fake.signInWithOtp).toHaveBeenCalledTimes(1);

    const focusSpy = jest.spyOn(TextInput.prototype, 'focus');
    await fireEvent.press(screen.getByTestId('account-change-email-button'));
    expect(screen.getByTestId('account-email-input')).toBeOnTheScreen();
    expect(screen.queryByTestId('account-code-input')).toBeNull();
    await waitFor(() => {
      expect(focusSpy).toHaveBeenCalled();
    });

    await fireEvent.changeText(screen.getByTestId('account-email-input'), '  Alice@Example.FR ');
    expect(screen.getByTestId('account-send-code-button').props.accessibilityState).toEqual({
      disabled: true,
    });
    await fireEvent.changeText(screen.getByTestId('account-email-input'), 'bob@example.fr');
    expect(screen.getByTestId('account-send-code-button').props.accessibilityState).toEqual({
      disabled: false,
    });
  });

  it('valide l’e-mail côté client et annonce l’erreur une seule fois', async () => {
    const fake = createFakeAuthClient();
    const service = new AuthService(fake.client);
    const announce = jest
      .spyOn(AccessibilityInfo, 'announceForAccessibility')
      .mockImplementation(() => undefined);
    await service.init();
    await renderAccount(service);

    await fireEvent.changeText(screen.getByTestId('account-email-input'), 'pas-un-email');
    await fireEvent.press(screen.getByTestId('account-send-code-button'));

    await waitFor(() => {
      expect(screen.getByTestId('account-error')).toHaveTextContent(AUTH_ERRORS.invalidEmail);
    });
    expect(fake.signInWithOtp).not.toHaveBeenCalled();
    expect(
      announce.mock.calls.filter(([message]) => message === AUTH_ERRORS.invalidEmail)
    ).toHaveLength(1);
  });

  it('affiche un message clair en cas de trop de demandes (429) ou d’erreur réseau', async () => {
    const fake = createFakeAuthClient();
    const service = new AuthService(fake.client);
    await service.init();
    await renderAccount(service);

    fake.signInWithOtp.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: {
        status: 429,
        code: 'over_email_send_rate_limit',
        message: 'For security purposes, you can only request this after 30 seconds.',
      },
    });
    await fireEvent.changeText(screen.getByTestId('account-email-input'), 'alice@example.fr');
    await fireEvent.press(screen.getByTestId('account-send-code-button'));

    await waitFor(() => {
      expect(screen.getByTestId('account-error')).toHaveTextContent(
        'Trop de demandes de code. Réessaie dans 30 s.'
      );
    });
    expect(screen.queryByTestId('account-code-input')).toBeNull();
    expect(screen.getByTestId('account-send-code-button').props.accessibilityState).toEqual({
      disabled: true,
    });
    expect(screen.getByText('Recevoir un code (30 s)')).toBeOnTheScreen();

    await fireEvent.changeText(screen.getByTestId('account-email-input'), 'bob@example.fr');
    expect(screen.getByTestId('account-send-code-button').props.accessibilityState).toEqual({
      disabled: false,
    });
    fake.signInWithOtp.mockRejectedValueOnce(new Error('Network request failed'));
    await fireEvent.press(screen.getByTestId('account-send-code-button'));

    await waitFor(() => {
      expect(screen.getByTestId('account-error')).toHaveTextContent(AUTH_ERRORS.network);
    });
  });

  it('affiche un message français accessible quand le code est invalide', async () => {
    const fake = createFakeAuthClient();
    const service = new AuthService(fake.client);
    const announce = jest
      .spyOn(AccessibilityInfo, 'announceForAccessibility')
      .mockImplementation(() => undefined);
    fake.verifyOtp.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: { status: 403, code: 'otp_expired', message: 'Email link is invalid or has expired' },
    });
    await service.init();
    await renderAccount(service);
    await sendCode();

    await fireEvent.changeText(screen.getByTestId('account-code-input'), '123456');
    await fireEvent.press(screen.getByTestId('account-verify-button'));

    await waitFor(() => {
      expect(screen.getByTestId('account-error')).toHaveTextContent(AUTH_ERRORS.otpInvalid);
    });
    expect(service.getState()).toEqual({ status: 'signedOut', email: null });
    expect(
      announce.mock.calls.filter(([message]) => message === AUTH_ERRORS.otpInvalid)
    ).toHaveLength(1);
    expect(screen.getByLabelText('Code à 6 chiffres').props.maxLength).toBe(6);
  });

  it('connecte le compte avec un code valide et n’altère pas les données locales', async () => {
    const fake = createFakeAuthClient();
    const service = new AuthService(fake.client);
    const session = makeSession('alice@example.fr');
    fake.verifyOtp.mockResolvedValueOnce({
      data: { user: session.user, session },
      error: null,
    });
    stateStore.setState({
      ...defaultAppState(),
      settings: { theme: 'light', sound: false },
    });
    await stateStore.flush();
    const snapshot = JSON.stringify(stateStore.getState());
    await service.init();
    await renderAccount(service);
    await sendCode(' Alice@Example.FR ');

    await fireEvent.changeText(screen.getByTestId('account-code-input'), '12a3456');
    expect(screen.getByTestId('account-code-input').props.value).toBe('123456');
    await fireEvent.press(screen.getByTestId('account-verify-button'));

    await waitFor(() => {
      expect(service.getState()).toEqual({ status: 'signedIn', email: 'alice@example.fr' });
    });
    expect(fake.verifyOtp).toHaveBeenCalledWith({
      email: 'alice@example.fr',
      token: '123456',
      type: 'email',
    });
    expect(await screen.findByTestId('account-email')).toHaveTextContent('alice@example.fr');
    expect(screen.getByText(/bientôt disponible/)).toBeOnTheScreen();
    expect(screen.getByTestId('account-sign-out-button')).toBeOnTheScreen();
    expect(screen.queryByTestId('account-email-input')).toBeNull();
    expect(JSON.stringify(stateStore.getState())).toBe(snapshot);
  });

  it('se déconnecte sans toucher aux données locales', async () => {
    const fake = createFakeAuthClient(makeSession('alice@example.fr'));
    const service = new AuthService(fake.client);
    stateStore.setState({
      ...defaultAppState(),
      settings: { theme: 'light', sound: true },
    });
    await stateStore.flush();
    const snapshot = JSON.stringify(stateStore.getState());
    await service.init();
    await renderAccount(service);

    expect(await screen.findByTestId('account-email')).toHaveTextContent('alice@example.fr');
    await fireEvent.press(screen.getByTestId('account-sign-out-button'));

    await waitFor(() => {
      expect(service.getState()).toEqual({ status: 'signedOut', email: null });
    });
    expect(fake.signOut).toHaveBeenCalledTimes(1);
    expect(await screen.findByTestId('account-email-input')).toBeOnTheScreen();
    expect(JSON.stringify(stateStore.getState())).toBe(snapshot);
  });

  it('affiche une erreur et reste connecté si la déconnexion échoue', async () => {
    const fake = createFakeAuthClient(makeSession('alice@example.fr'));
    const service = new AuthService(fake.client);
    await service.init();
    await renderAccount(service);

    fake.signOut.mockResolvedValueOnce({
      error: { status: 0, message: 'Network request failed' },
    });
    fake.signOut.mockResolvedValueOnce({ error: { status: 500, message: 'local failure' } });
    await fireEvent.press(await screen.findByTestId('account-sign-out-button'));

    await waitFor(() => {
      expect(screen.getByTestId('account-error')).toHaveTextContent(AUTH_ERRORS.signOutFailed);
    });
    expect(fake.signOut).toHaveBeenCalledTimes(2);
    expect(service.getState()).toEqual({ status: 'signedIn', email: 'alice@example.fr' });
    expect(screen.getByTestId('account-signed-in')).toBeOnTheScreen();
  });

  it('revient en arrière via le bouton Retour', async () => {
    const service = new AuthService(null);
    await service.init();
    const { onBack } = await renderAccount(service);

    await fireEvent.press(screen.getByTestId('account-back-button'));
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});
