import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import { PRESET_PROGRAM_ID, PRESET_PROGRAM_NAME, defaultAppState } from '@/domain';
import type { AppState, WorkoutLog } from '@/domain';
import { stateStore } from '@/storage';
import { ThemeProvider } from '@/theme';

import SeancesRoute from '../app/(tabs)/index';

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

function makeLog(overrides: Partial<WorkoutLog> = {}): WorkoutLog {
  const now = Date.now();
  return {
    id: 'log-1',
    programId: PRESET_PROGRAM_ID,
    programName: PRESET_PROGRAM_NAME,
    session: 'A',
    sessionName: 'Séance A',
    startedAt: now - 3_000_000,
    finishedAt: now - 60_000,
    durationSec: 3000,
    setsDone: 28,
    setsTotal: 32,
    exercisesDone: 9,
    exercisesTotal: 10,
    skipped: 1,
    ...overrides,
  };
}

function stateWith(overrides: Partial<AppState>): AppState {
  return { ...defaultAppState(), ...overrides };
}

async function renderSeances() {
  return render(
    <ThemeProvider>
      <SeancesRoute />
    </ThemeProvider>
  );
}

describe('SeancesScreen', () => {
  beforeEach(async () => {
    stateStore.setState(defaultAppState());
    await stateStore.flush();
  });

  it('affiche la carte prochaine séance, les 7 exercices de Push A et 22 séries', async () => {
    await renderSeances();

    expect(screen.getByRole('header', { name: 'Séances' })).toBeOnTheScreen();
    expect(screen.getByText('Prochaine séance')).toBeOnTheScreen();
    expect(screen.getByTestId('hero-title')).toHaveTextContent('Push A');
    expect(screen.getByTestId('hero-meta')).toHaveTextContent('7 exercices · 22 séries · ~40 min');
    expect(screen.getByTestId('list-count')).toHaveTextContent('7 exercices · 22 séries');
    expect(screen.getAllByText(/^Repos \d+ s$/)).toHaveLength(7);
    expect(screen.queryByRole('link', { name: 'weighttraining.guide' })).toBeNull();
    expect(screen.getByRole('link', { name: 'RepDB (repdb.co)' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Commencer Push A' })).toBeOnTheScreen();
    expect(screen.getByText('La séance reste en cours même si tu fermes l’app.')).toBeOnTheScreen();

    const tabA = screen.getByTestId('seg-A');
    const tabB = screen.getByTestId('seg-B');
    const tabC = screen.getByTestId('seg-C');
    const tabD = screen.getByTestId('seg-D');
    expect(tabA.props.accessibilityState).toEqual({ selected: true, disabled: false });
    expect(tabB.props.accessibilityState).toEqual({ selected: false, disabled: false });
    expect(tabC.props.accessibilityState).toEqual({ selected: false, disabled: false });
    expect(tabD.props.accessibilityState).toEqual({ selected: false, disabled: false });

    const expectedIds = [
      'push-up',
      'decline-push-up',
      'bench-dips',
      'diamond-push-ups',
      'lateral-raise',
      'lying-leg-raise',
      'reverse-crunches',
    ];
    expectedIds.forEach((id) => {
      expect(screen.getByTestId(`exercise-card-${id}`)).toBeOnTheScreen();
    });
    expect(screen.getAllByTestId(/^exercise-card-/)).toHaveLength(7);
  });

  it('change de séance via le sélecteur segmenté et met à jour le stateStore', async () => {
    await renderSeances();

    await fireEvent.press(screen.getByTestId('seg-B'));

    expect(stateStore.getState().selectedSession).toBe('B');
    expect(screen.getByTestId('hero-title')).toHaveTextContent('Pull A');
    expect(screen.getByTestId('list-count')).toHaveTextContent('7 exercices · 23 séries');
    expect(screen.getByTestId('exercise-card-pull-up')).toBeOnTheScreen();
    expect(screen.queryByTestId('exercise-card-push-up')).toBeNull();

    const tabA = screen.getByTestId('seg-A');
    const tabB = screen.getByTestId('seg-B');
    expect(tabA.props.accessibilityState).toEqual({ selected: false, disabled: false });
    expect(tabB.props.accessibilityState).toEqual({ selected: true, disabled: false });

    await fireEvent.press(screen.getByTestId('seg-C'));
    expect(screen.getByTestId('hero-title')).toHaveTextContent('Push B');
    expect(screen.getByTestId('exercise-card-side-plank')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('seg-D'));
    expect(screen.getByTestId('hero-title')).toHaveTextContent('Pull B');
    expect(screen.getByTestId('exercise-card-y-au-sol')).toBeOnTheScreen();
  });

  it('ouvre la fiche exercice en feuille modale puis la ferme', async () => {
    await renderSeances();

    await fireEvent.press(screen.getByTestId('exercise-card-push-up'));

    const sheet = screen.getByTestId('exercise-detail-sheet');
    expect(sheet).toBeOnTheScreen();
    expect(within(sheet).getByText('Push A · Exercice 1 sur 7')).toBeOnTheScreen();
    expect(within(sheet).getByText('Repos 90 s')).toBeOnTheScreen();
    expect(within(sheet).getByText(/Corps gainé, coudes à 45°/)).toBeOnTheScreen();
    expect(within(sheet).getByText('4 × 8-15')).toBeOnTheScreen();
    expect(within(sheet).getByText('Conseil.')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('detail-close-button'));
    await waitFor(() => {
      expect(screen.queryByTestId('exercise-detail-sheet')).toBeNull();
    });

    await fireEvent.press(screen.getByTestId('exercise-card-push-up'));
    await fireEvent.press(
      screen.getByTestId('exercise-detail-sheet-scrim', { includeHiddenElements: true })
    );
    await waitFor(() => {
      expect(screen.queryByTestId('exercise-detail-sheet')).toBeNull();
    });
  });

  it('suit le cycle des séances de l’historique et la progression hebdomadaire', async () => {
    stateStore.setState(
      stateWith({
        selectedSession: 'B',
        history: [makeLog({ id: 'latest', session: 'A', finishedAt: Date.now() - 1000 })],
      })
    );
    await stateStore.flush();

    await renderSeances();

    expect(screen.getByText('Prochaine séance')).toBeOnTheScreen();
    expect(screen.getByTestId('hero-title')).toHaveTextContent('Pull A');
    expect(screen.getByLabelText('1 séance sur 4 cette semaine')).toBeOnTheScreen();
  });

  it('affiche « Séance au choix » quand la séance sélectionnée diffère de la suggestion', async () => {
    stateStore.setState(
      stateWith({
        selectedSession: 'A',
        history: [makeLog({ id: 'latest', session: 'A', finishedAt: Date.now() - 1000 })],
      })
    );
    await stateStore.flush();

    await renderSeances();

    expect(screen.getByText('Séance au choix')).toBeOnTheScreen();
    expect(screen.getByTestId('hero-title')).toHaveTextContent('Push A');
  });
});
