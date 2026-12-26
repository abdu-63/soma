import { fireEvent, render, screen } from '@testing-library/react-native';
import { AppState as RuntimeAppState } from 'react-native';

import { AuthService } from '@/auth';
import { defaultAppState } from '@/domain';
import { hideToast } from '@/player/notices';
import { ProgresScreen } from '@/screens';
import { stateStore } from '@/storage';
import { ThemeProvider } from '@/theme';

import { createFakeAuthClient, makeSession } from '../../test-utils/auth';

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

async function renderProgressWithAccount(service: AuthService, onOpenAccount = jest.fn()) {
  await render(
    <ThemeProvider>
      <ProgresScreen auth={service} onOpenAccount={onOpenAccount} />
    </ThemeProvider>
  );
  return { onOpenAccount };
}

describe('Ligne Compte dans les Réglages', () => {
  beforeEach(async () => {
    hideToast();
    RuntimeAppState.currentState = 'active';
    stateStore.setState(defaultAppState());
    await stateStore.flush();
  });

  it('affiche « Non configuré » sans compte Supabase', async () => {
    const service = new AuthService(null);
    await service.init();
    await renderProgressWithAccount(service);

    expect(screen.getByTestId('account-settings-status')).toHaveTextContent('Non configuré');
    const button = screen.getByTestId('account-settings-button');
    expect(button.props.accessibilityLabel).toBe('Compte : Non configuré');
    expect(button.props.accessibilityHint).toBe('Ouvre l’écran de connexion au compte');
  });

  it('affiche « Non connecté », ouvre l’écran Compte et reflète la connexion', async () => {
    const fake = createFakeAuthClient();
    const service = new AuthService(fake.client);
    await service.init();
    const { onOpenAccount } = await renderProgressWithAccount(service);

    expect(screen.getByTestId('account-settings-status')).toHaveTextContent('Non connecté');
    const button = screen.getByTestId('account-settings-button');
    expect(button.props.accessibilityLabel).toBe('Compte : Non connecté');
    expect(button.props.accessibilityHint).toBe('Ouvre l’écran de connexion au compte');
    await fireEvent.press(button);
    expect(onOpenAccount).toHaveBeenCalledTimes(1);

    fake.emit('SIGNED_IN', makeSession('alice@example.fr'));
    expect(await screen.findByText('Connecté · alice@example.fr')).toBeOnTheScreen();
    expect(screen.getByTestId('account-settings-button').props.accessibilityLabel).toBe(
      'Compte : Connecté · alice@example.fr'
    );
    expect(screen.getByTestId('account-settings-button').props.accessibilityHint).toBe(
      'Ouvre l’écran Compte pour gérer ta connexion'
    );

    fake.emit('SIGNED_OUT', null);
    expect(await screen.findByText('Non connecté')).toBeOnTheScreen();
    expect(screen.getByTestId('account-settings-button').props.accessibilityLabel).toBe(
      'Compte : Non connecté'
    );
  });
});
