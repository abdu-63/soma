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

  it('affiche la carte prochaine séance, les 10 exercices de A et 32 séries', async () => {
    await renderSeances();

    expect(screen.getByRole('header', { name: 'Séances' })).toBeOnTheScreen();
    expect(screen.getByText('Prochaine séance')).toBeOnTheScreen();
    expect(screen.getByTestId('hero-title')).toHaveTextContent('Séance A');
    expect(screen.getByTestId('hero-meta')).toHaveTextContent('10 exercices · 32 séries · ~45 min');
    expect(screen.getByTestId('list-count')).toHaveTextContent('10 exercices · 32 séries');
    expect(screen.getAllByText(/^Repos \d+ s$/)).toHaveLength(10);
    expect(screen.getByRole('link', { name: 'weighttraining.guide' })).toBeOnTheScreen();
    expect(screen.getByRole('link', { name: 'RepDB (repdb.co)' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Commencer la séance A' })).toBeOnTheScreen();
    expect(screen.getByText('La séance reste en cours même si tu fermes l’app.')).toBeOnTheScreen();

    const tabA = screen.getByTestId('seg-A');
    const tabB = screen.getByTestId('seg-B');
    expect(tabA.props.accessibilityState).toEqual({ selected: true, disabled: false });
    expect(tabB.props.accessibilityState).toEqual({ selected: false, disabled: false });

    const expectedIds = [
      'pompes',
      'tractions-pronation',
      'dips',
      'curl',
      'squat',
      'gainage',
      'pompes-declinees',
      'crunch-lateral',
      'superman',
      'mollets',
    ];
    expectedIds.forEach((id) => {
      expect(screen.getByTestId(`exercise-card-${id}`)).toBeOnTheScreen();
    });
    expect(screen.getAllByTestId(/^exercise-card-/)).toHaveLength(10);
  });

  it('change de séance via le sélecteur segmenté et met à jour le stateStore', async () => {
    await renderSeances();

    await fireEvent.press(screen.getByTestId('seg-B'));

    expect(stateStore.getState().selectedSession).toBe('B');
    expect(screen.getByTestId('hero-title')).toHaveTextContent('Séance B');
    expect(screen.getByTestId('list-count')).toHaveTextContent('10 exercices · 32 séries');
    expect(screen.getByTestId('exercise-card-pompes-diamant')).toBeOnTheScreen();
    expect(screen.queryByTestId('exercise-card-tractions-pronation')).toBeNull();

    const tabA = screen.getByTestId('seg-A');
    const tabB = screen.getByTestId('seg-B');
    expect(tabA.props.accessibilityState).toEqual({ selected: false, disabled: false });
    expect(tabB.props.accessibilityState).toEqual({ selected: true, disabled: false });
  });

  it('ouvre la fiche exercice en feuille modale puis la ferme', async () => {
    await renderSeances();

    await fireEvent.press(screen.getByTestId('exercise-card-pompes'));

    const sheet = screen.getByTestId('exercise-detail-sheet');
    expect(sheet).toBeOnTheScreen();
    expect(within(sheet).getByText('Séance A · Exercice 1 sur 10')).toBeOnTheScreen();
    expect(within(sheet).getByText('Repos 90 s')).toBeOnTheScreen();
    expect(within(sheet).getByText(/Corps gainé, coudes à 45°/)).toBeOnTheScreen();
    expect(within(sheet).getByText('4 × 8-15')).toBeOnTheScreen();
    expect(within(sheet).getByText('Conseil.')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('detail-close-button'));
    await waitFor(() => {
      expect(screen.queryByTestId('exercise-detail-sheet')).toBeNull();
    });

    await fireEvent.press(screen.getByTestId('exercise-card-pompes'));
    await fireEvent.press(
      screen.getByTestId('exercise-detail-sheet-scrim', { includeHiddenElements: true })
    );
    await waitFor(() => {
      expect(screen.queryByTestId('exercise-detail-sheet')).toBeNull();
    });
  });

  it('suit l’alternance A/B de l’historique et la progression hebdomadaire', async () => {
    stateStore.setState(
      stateWith({
        selectedSession: 'B',
        history: [makeLog({ id: 'latest', session: 'A', finishedAt: Date.now() - 1000 })],
      })
    );
    await stateStore.flush();

    await renderSeances();

    expect(screen.getByText('Prochaine séance')).toBeOnTheScreen();
    expect(screen.getByTestId('hero-title')).toHaveTextContent('Séance B');
    expect(screen.getByLabelText('1 séance sur 3 cette semaine')).toBeOnTheScreen();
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
    expect(screen.getByTestId('hero-title')).toHaveTextContent('Séance A');
  });
});
