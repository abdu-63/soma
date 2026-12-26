import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Linking } from 'react-native';

import { PrivacyScreen } from '@/screens';
import { ThemeProvider } from '@/theme';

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

async function renderPrivacy() {
  return render(
    <ThemeProvider initialPreference="light">
      <PrivacyScreen onBack={jest.fn()} />
    </ThemeProvider>
  );
}

describe('PrivacyScreen — route /privacy', () => {
  const previous = process.env.EXPO_PUBLIC_SITE_URL;

  afterEach(() => {
    if (previous === undefined) delete process.env.EXPO_PUBLIC_SITE_URL;
    else process.env.EXPO_PUBLIC_SITE_URL = previous;
    jest.restoreAllMocks();
  });

  it('sans URL : affiche la politique intégrée et des mentions légales in-app (aucun bouton mort)', async () => {
    delete process.env.EXPO_PUBLIC_SITE_URL;
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await renderPrivacy();

    expect(screen.getByTestId('privacy-policy-content')).toBeOnTheScreen();
    expect(screen.getByTestId('privacy-policy-version')).toHaveTextContent(/v1 \(26\/12\/2026\)/);
    expect(screen.queryByTestId('privacy-mentions-button')).toBeNull();
    expect(screen.queryByTestId('privacy-open-published-button')).toBeNull();
    expect(screen.getByTestId('privacy-section-retention')).toHaveTextContent(
      /au plus tôt 30 jours après la suppression/
    );
    expect(screen.getByTestId('privacy-section-cloud')).toHaveTextContent(
      /nombre de séries et d’exercices réalisés/
    );
    expect(screen.getByTestId('privacy-section-basis')).toHaveTextContent(
      /L’authentification par code e-mail \(OTP\) est traitée avant le consentement/
    );
    expect(screen.getByTestId('privacy-section-rights')).toHaveTextContent(
      /Effacer mes données » efface uniquement cet appareil/
    );

    await fireEvent.press(screen.getByTestId('privacy-mentions-in-app-button'));
    expect(await screen.findByTestId('mentions-legales-content')).toBeOnTheScreen();
    expect(screen.getByTestId('mentions-section-hebergeur')).toHaveTextContent(/Vercel/);
    expect(screen.getByTestId('mentions-section-propriete')).toHaveTextContent(/RepDB/);
    expect(screen.getByTestId('mentions-section-editeur')).toHaveTextContent(/À COMPLÉTER/);
    expect(openURL).not.toHaveBeenCalled();
  });

  it('avec URL : ouvre les pages publiées via Linking et garde les mentions in-app', async () => {
    process.env.EXPO_PUBLIC_SITE_URL = 'https://soma.example.fr';
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await renderPrivacy();

    expect(screen.getByTestId('privacy-open-published-button')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('privacy-open-published-button'));
    await waitFor(() => {
      expect(openURL).toHaveBeenCalledWith('https://soma.example.fr/privacy.html');
    });

    await fireEvent.press(screen.getByTestId('privacy-mentions-button'));
    await waitFor(() => {
      expect(openURL).toHaveBeenCalledWith('https://soma.example.fr/mentions-legales.html');
    });

    await fireEvent.press(screen.getByTestId('privacy-mentions-in-app-button'));
    expect(await screen.findByTestId('mentions-legales-content')).toBeOnTheScreen();
  });
});
