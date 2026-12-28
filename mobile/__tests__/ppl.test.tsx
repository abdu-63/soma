import { fireEvent, render, screen } from '@testing-library/react-native';

import { PPL_PROGRAM_ID, defaultAppState } from '@/domain';
import { hideToast } from '@/player/notices';
import { ProgramDetailScreen, ProgramsScreen, SeancesScreen } from '@/screens';
import { stateStore } from '@/storage';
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

async function resetStore(): Promise<void> {
  hideToast();
  stateStore.setState(defaultAppState());
  await stateStore.flush();
}

describe('PPL salle dans l’interface mobile', () => {
  beforeEach(async () => {
    await resetStore();
  });

  it('liste PPL salle parmi les programmes prédéfinis et ouvre son détail', async () => {
    const onOpenProgram = jest.fn();
    await render(
      <ThemeProvider>
        <ProgramsScreen onOpenProgram={onOpenProgram} />
      </ThemeProvider>
    );

    expect(screen.getByText('PPL salle')).toBeOnTheScreen();
    expect(screen.getByText('6 séances · 39 exercices · 125 séries')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(`open-program-${PPL_PROGRAM_ID}`));
    expect(onOpenProgram).toHaveBeenCalledWith(PPL_PROGRAM_ID);
  });

  it('affiche les 6 séances PPL, la note 3/6 jours et permet de choisir une séance', async () => {
    await render(
      <ThemeProvider>
        <ProgramDetailScreen programId={PPL_PROGRAM_ID} />
      </ThemeProvider>
    );

    expect(screen.getByTestId('program-summary')).toHaveTextContent(
      '6 séances · 39 exercices · 125 séries'
    );
    expect(screen.getByTestId('program-note')).toHaveTextContent(/3 jours : Push A/);
    expect(screen.getByText('Push A')).toBeOnTheScreen();
    expect(screen.getByText('Legs B')).toBeOnTheScreen();
    expect(screen.getAllByText(/Développé couché à la barre/).length).toBeGreaterThan(0);

    await fireEvent.press(screen.getByTestId('select-session-legs-a'));
    expect(stateStore.getState().selectedProgramId).toBe(PPL_PROGRAM_ID);
    expect(stateStore.getState().selectedSession).toBe('legs-a');
    expect(stateStore.getState().selectedProgramSessionId).toBeNull();
  });

  it('joue les séances PPL depuis Séances avec 6 onglets et la note du programme', async () => {
    stateStore.setState((current) => ({
      ...current,
      selectedProgramId: PPL_PROGRAM_ID,
      selectedSession: 'legs-a',
    }));
    await render(
      <ThemeProvider>
        <SeancesScreen />
      </ThemeProvider>
    );

    expect(screen.getByTestId('hero-title')).toHaveTextContent('Legs A');
    expect(screen.getByTestId('hero-meta')).toHaveTextContent('6 exercices · 20 séries · ~41 min');
    expect(screen.getByText(/3 jours : Push A/)).toBeOnTheScreen();
    expect(screen.getByTestId('seg-push-a')).toBeOnTheScreen();
    expect(screen.getByTestId('seg-pull-a')).toBeOnTheScreen();
    expect(screen.getByTestId('seg-legs-a')).toBeOnTheScreen();
    expect(screen.getByTestId('seg-push-b')).toBeOnTheScreen();
    expect(screen.getByTestId('seg-pull-b')).toBeOnTheScreen();
    expect(screen.getByTestId('seg-legs-b')).toBeOnTheScreen();
    expect(screen.queryByTestId('seg-A')).toBeNull();

    await fireEvent.press(screen.getByTestId('seg-push-b'));
    expect(stateStore.getState().selectedProgramId).toBe(PPL_PROGRAM_ID);
    expect(stateStore.getState().selectedSession).toBe('push-b');
    expect(screen.getByTestId('hero-title')).toHaveTextContent('Push B');
    expect(screen.getByTestId('hero-meta')).toHaveTextContent('6 exercices · 19 séries · ~37 min');
  });
});
