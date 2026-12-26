import { render, screen } from '@testing-library/react-native';
import { useLocalSearchParams } from 'expo-router';

import ShareRoute from '../../app/share';
import ShareTokenRoute from '../../app/share/[token]';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
  },
}));

jest.mock('expo-router', () => ({
  router: {
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: jest.fn(() => true),
  },
  useLocalSearchParams: jest.fn(),
}));

jest.mock('@/screens', () => {
  const React = jest.requireActual('react') as typeof import('react');
  const { Text } = jest.requireActual('react-native') as typeof import('react-native');
  return {
    ShareImportScreen: ({ initialToken }: { initialToken?: string | null }) =>
      React.createElement(Text, { testID: 'route-initial-token' }, initialToken ?? 'none'),
  };
});

const TOKEN = '0123456789abcdef0123456789abcdef';

describe('routes de partage — deep links et liens universels', () => {
  beforeEach(() => {
    (useLocalSearchParams as jest.Mock).mockReset();
  });

  it('route /share/<token> : résout le jeton du chemin (y compris à froid)', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ token: TOKEN });
    await render(<ShareTokenRoute />);
    expect(screen.getByTestId('route-initial-token')).toHaveTextContent(TOKEN);
  });

  it('route /share/<token> : accepte le paramètre ?t= et un jeton encodé/invalide', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ t: TOKEN });
    const view = await render(<ShareTokenRoute />);
    expect(screen.getByTestId('route-initial-token')).toHaveTextContent(TOKEN);

    (useLocalSearchParams as jest.Mock).mockReturnValue({ token: ['bad-token'] });
    await view.rerender(<ShareTokenRoute />);
    // Un jeton invalide reste transmis tel quel pour afficher l'erreur de saisie.
    expect(screen.getByTestId('route-initial-token')).toHaveTextContent('bad-token');

    (useLocalSearchParams as jest.Mock).mockReturnValue({});
    await view.rerender(<ShareTokenRoute />);
    expect(screen.getByTestId('route-initial-token')).toHaveTextContent('none');
  });

  it('route /share : lit ?token= ou ?t= (share.html?t= après redirection)', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ token: TOKEN });
    const view = await render(<ShareRoute />);
    expect(screen.getByTestId('route-initial-token')).toHaveTextContent(TOKEN);

    (useLocalSearchParams as jest.Mock).mockReturnValue({ t: TOKEN });
    await view.rerender(<ShareRoute />);
    expect(screen.getByTestId('route-initial-token')).toHaveTextContent(TOKEN);

    (useLocalSearchParams as jest.Mock).mockReturnValue({});
    await view.rerender(<ShareRoute />);
    expect(screen.getByTestId('route-initial-token')).toHaveTextContent('none');
  });
});
