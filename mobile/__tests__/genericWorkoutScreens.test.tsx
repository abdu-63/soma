import { act, fireEvent, render, screen, within } from '@testing-library/react-native';

import {
  PRESET_PROGRAM_ID,
  PRESET_PROGRAM_NAME,
  PROGRAM_ERRORS,
  appStateSchema,
  defaultAppState,
  parseStoredAppState,
} from '@/domain';
import type { AppState, WorkoutLog } from '@/domain';
import { completeSession } from '@/player/engine';
import { hideToast } from '@/player/notices';
import { PlayerScreen } from '@/player/PlayerScreen';
import { ProgramDetailScreen, ProgresScreen, SeancesScreen } from '@/screens';
import {
  addCustomProgramSession,
  addCustomProgramSessionExercises,
  clearProgramSelection,
  createCustomProgram,
  deleteCustomProgram,
  deleteCustomProgramSession,
  renameCustomProgramSession,
  selectProgramSession,
  startOrResumeWorkout,
  updateCustomProgramSessionExercise,
} from '@/screens/appState';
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

const NOW = new Date('2026-12-25T10:00:00.000Z').getTime();

async function seed(state: AppState): Promise<void> {
  stateStore.setState(state);
  await stateStore.flush();
}

async function resetStore(): Promise<void> {
  hideToast();
  stateStore.setState(defaultAppState());
  await stateStore.flush();
}

function seedCustomWorkout(): string {
  const created = createCustomProgram('Programme maison', NOW);
  if (!created.ok || !created.program) throw new Error('Création de programme attendue');
  const programId = created.program.id;
  const addedSession = addCustomProgramSession(programId, NOW + 1_000);
  if (!addedSession.ok) throw new Error('Ajout de séance attendu');
  const addedExercises = addCustomProgramSessionExercises(
    programId,
    'session-1',
    ['pompes', 'gainage'],
    NOW + 2_000
  );
  if (!addedExercises.ok) throw new Error('Ajout d’exercices attendu');
  const renamed = renameCustomProgramSession(programId, 'session-1', 'Haut du corps', NOW + 3_000);
  if (!renamed.ok) throw new Error('Renommage de séance attendu');
  const renamedSecond = renameCustomProgramSession(programId, 'session-2', 'Jambes', NOW + 3_500);
  if (!renamedSecond.ok) throw new Error('Renommage de la seconde séance attendu');
  const first = updateCustomProgramSessionExercise(
    programId,
    'session-1',
    'ex-1',
    { sets: 2, reps: '8-12', rest: 45 },
    NOW + 4_000
  );
  if (!first.ok) throw new Error('Mise à jour de la première ligne attendue');
  const second = updateCustomProgramSessionExercise(
    programId,
    'session-1',
    'ex-2',
    { sets: 1, reps: '40 s', rest: 60 },
    NOW + 5_000
  );
  if (!second.ok) throw new Error('Mise à jour de la seconde ligne attendue');
  const selected = selectProgramSession(programId, 'session-1');
  if (!selected.ok) throw new Error('Sélection attendue');
  return programId;
}

async function advance(ms: number): Promise<void> {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

beforeEach(async () => {
  await resetStore();
});

afterEach(() => {
  hideToast();
  jest.restoreAllMocks();
});

describe('démarrage et reprise d’une séance personnalisée', () => {
  it('démarre la séance sélectionnée depuis Séances et crée une séance active générique', async () => {
    const programId = seedCustomWorkout();
    const onStart = jest.fn();
    await render(
      <ThemeProvider>
        <SeancesScreen onStart={onStart} />
      </ThemeProvider>
    );

    const banner = screen.getByTestId('custom-selection-banner');
    expect(within(banner).getByText('Programme maison')).toBeOnTheScreen();
    expect(within(banner).queryByText(/lot P2\.4/)).toBeNull();
    expect(screen.queryByText(/lot P2\.4/)).toBeNull();
    expect(screen.getByTestId('hero-title')).toHaveTextContent('Haut du corps');
    expect(screen.getByTestId('hero-meta')).toHaveTextContent(/2 exercices · 3 séries/);
    expect(screen.getByRole('button', { name: 'Commencer la séance' })).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('start-workout-button'));

    const state = stateStore.getState();
    expect(state.active).toMatchObject({
      programId,
      programName: 'Programme maison',
      session: 'session-1',
      sessionName: 'Haut du corps',
      currentIndex: 0,
      startedAt: expect.any(Number),
    });
    expect(state.active?.exercises.map((exercise) => exercise.id)).toEqual(['pompes', 'gainage']);
    expect(state.active?.exercises[0]).toMatchObject({
      name: 'Pompes',
      sets: 2,
      reps: '8-12',
      rest: 45,
    });
    expect(state.active?.exercises[1]).toMatchObject({
      name: 'Gainage',
      sets: 1,
      reps: '40 s',
      rest: 60,
    });
    expect(state.selectedProgramId).toBe(programId);
    expect(state.selectedProgramSessionId).toBe('session-1');
    expect(onStart).toHaveBeenCalledWith('session-1');
    expect(appStateSchema.safeParse(state).success).toBe(true);
  });

  it('reprend une séance personnalisée après kill depuis Séances', async () => {
    const programId = seedCustomWorkout();
    const activeState = beginFromStore(programId);
    const restored = parseStoredAppState(JSON.stringify(activeState), NOW);
    expect(restored.active).not.toBeNull();
    await seed(restored);
    const onStart = jest.fn();
    await render(
      <ThemeProvider>
        <SeancesScreen onStart={onStart} />
      </ThemeProvider>
    );

    expect(screen.getByTestId('hero-title')).toHaveTextContent('Haut du corps');
    expect(screen.getByRole('button', { name: 'Reprendre la séance' })).toBeOnTheScreen();
    expect(screen.getByTestId('clear-program-selection').props.accessibilityState).toEqual({
      disabled: true,
    });

    await fireEvent.press(screen.getByTestId('start-workout-button'));

    expect(onStart).toHaveBeenCalledWith('session-1');
    expect(stateStore.getState().active).toEqual(restored.active);
    expect(stateStore.getState().active?.done[0]).toEqual([true, false]);
  });

  it('démarre une séance personnalisée depuis le détail du programme', async () => {
    const programId = seedCustomWorkout();
    const onStartSession = jest.fn();
    await render(
      <ThemeProvider>
        <ProgramDetailScreen programId={programId} onStartSession={onStartSession} />
      </ThemeProvider>
    );

    expect(screen.getByTestId('start-custom-session-session-1').props.accessibilityState).toEqual({
      disabled: false,
    });
    expect(screen.getByTestId('start-custom-session-session-2').props.accessibilityState).toEqual({
      disabled: true,
    });
    expect(screen.queryByText(/lot P2\.4/)).toBeNull();

    await fireEvent.press(screen.getByTestId('start-custom-session-session-1'));

    expect(stateStore.getState().active).toMatchObject({
      programId,
      session: 'session-1',
      sessionName: 'Haut du corps',
    });
    expect(onStartSession).toHaveBeenCalledWith('session-1');
    expect(appStateSchema.safeParse(stateStore.getState()).success).toBe(true);
  });

  it('refuse la suppression du programme ou de la séance actifs puis la libère après abandon', async () => {
    const programId = seedCustomWorkout();
    expect(startOrResumeWorkout({ programId, sessionId: 'session-1' }, NOW)).toBe('session-1');

    expect(deleteCustomProgramSession(programId, 'session-1')).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.activeWorkoutLocked,
    });
    expect(deleteCustomProgram(programId)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.activeWorkoutLocked,
    });
    expect(stateStore.getState().programs).toHaveLength(1);
    expect(stateStore.getState().active).not.toBeNull();

    clearProgramSelection();
    expect(stateStore.getState().selectedProgramId).toBe(programId);
    expect(stateStore.getState().selectedProgramSessionId).toBe('session-1');

    const abandoned = completeSession(stateStore.getState(), NOW + 1_000);
    expect(abandoned.outcome).toBe('abandon');
    await seed(abandoned.state);
    expect(deleteCustomProgramSession(programId, 'session-1')).toMatchObject({ ok: true });
    expect(deleteCustomProgram(programId)).toMatchObject({ ok: true });
    expect(stateStore.getState().selectedProgramId).toBe(PRESET_PROGRAM_ID);
    expect(appStateSchema.safeParse(stateStore.getState()).success).toBe(true);
  });
});

function beginFromStore(programId: string): AppState {
  const started = startOrResumeWorkout({ programId, sessionId: 'session-1' }, NOW);
  expect(started).toBe('session-1');
  const state = stateStore.getState();
  if (!state.active) throw new Error('Séance active attendue');
  return {
    ...state,
    active: {
      ...state.active,
      currentIndex: 0,
      done: state.active.done.map((sets, index) => (index === 0 ? [true, false] : sets)),
    },
  };
}

describe('lecteur générique avec séance personnalisée', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  it('joue une séance personnalisée : séries, repos, gainage, fin, log et suggestion', async () => {
    const programId = seedCustomWorkout();
    expect(startOrResumeWorkout({ programId, sessionId: 'session-1' }, NOW)).toBe('session-1');
    const firstState = stateStore.getState();
    if (!firstState.active) throw new Error('Séance active attendue');
    await seed({
      ...firstState,
      active: { ...firstState.active, done: [[true, false], [false]], currentIndex: 0 },
    });
    const onClose = jest.fn();
    await render(
      <ThemeProvider>
        <PlayerScreen onClose={onClose} />
      </ThemeProvider>
    );

    expect(screen.getByTestId('player-heading')).toHaveTextContent('Pompes');
    expect(screen.getByText('Haut du corps · 1/2')).toBeOnTheScreen();
    expect(screen.getByText('2 × 8-12')).toBeOnTheScreen();
    expect(screen.getByTestId('sets-count')).toHaveTextContent('1 sur 2 validée');
    expect(screen.getByText(/repos 45 s entre les séries/)).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('complete-set-button'));
    expect(stateStore.getState().active?.rest).toEqual({
      endsAt: NOW + 45_000,
      totalMs: 45_000,
      origin: 0,
      advanceTo: 1,
    });
    expect(screen.getByTestId('rest-time')).toHaveTextContent('00:45');
    expect(screen.getByTestId('rest-next')).toHaveTextContent('Ensuite · Gainage');

    await fireEvent.press(screen.getByTestId('rest-skip'));
    await advance(300);
    expect(screen.getByTestId('player-heading')).toHaveTextContent('Gainage');
    expect(screen.getByTestId('hold-goal')).toHaveTextContent('Objectif 40 s');

    await fireEvent.press(screen.getByRole('button', { name: 'Démarrer' }));
    await advance(40_000);
    expect(screen.getByTestId('hold-status')).toHaveTextContent('Objectif atteint · 40 s');

    await fireEvent.press(screen.getByTestId('complete-set-button'));

    const state = stateStore.getState();
    expect(state.active).toBeNull();
    expect(state.history).toHaveLength(1);
    expect(state.history[0]).toMatchObject({
      programId,
      programName: 'Programme maison',
      session: 'session-1',
      sessionName: 'Haut du corps',
      setsDone: 3,
      setsTotal: 3,
      exercisesDone: 2,
      exercisesTotal: 2,
      skipped: 0,
    });
    expect(state.selectedProgramId).toBe(programId);
    expect(state.selectedProgramSessionId).toBe('session-2');
    expect(appStateSchema.safeParse(state).success).toBe(true);

    expect(screen.getByTestId('completion-heading')).toHaveTextContent('Bien joué.');
    expect(screen.getByTestId('completion-subtitle')).toHaveTextContent(
      /Séance Haut du corps terminée · Programme maison/
    );
    expect(screen.getByText('Séance Jambes')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('completion-done-button'));
    expect(onClose).toHaveBeenCalled();
  });

  it('affiche l’historique et les statistiques mixtes prédéfini + personnalisé', async () => {
    jest.useRealTimers();
    const programId = seedCustomWorkout();
    const now = Date.now();
    const customLog: WorkoutLog = {
      id: 'custom-log',
      programId,
      programName: 'Programme maison',
      session: 'session-1',
      sessionName: 'Haut du corps',
      startedAt: now - 900_000,
      finishedAt: now - 500,
      durationSec: 900,
      setsDone: 5,
      setsTotal: 7,
      exercisesDone: 2,
      exercisesTotal: 2,
      skipped: 0,
    };
    const presetLog: WorkoutLog = {
      id: 'preset-log',
      programId: PRESET_PROGRAM_ID,
      programName: PRESET_PROGRAM_NAME,
      session: 'A',
      sessionName: 'Séance A',
      startedAt: now - 3_600_000,
      finishedAt: now - 1_800_000,
      durationSec: 1_800,
      setsDone: 30,
      setsTotal: 32,
      exercisesDone: 9,
      exercisesTotal: 10,
      skipped: 1,
    };
    await seed({
      ...stateStore.getState(),
      history: [customLog, presetLog],
      selectedProgramId: PRESET_PROGRAM_ID,
      selectedProgramSessionId: null,
    });
    await render(
      <ThemeProvider>
        <ProgresScreen />
      </ThemeProvider>
    );

    expect(screen.getByTestId('week-count')).toHaveTextContent('2 / 3 séances');
    expect(screen.getByLabelText('Séances : 2')).toBeOnTheScreen();
    expect(screen.getByLabelText('Séries : 35')).toBeOnTheScreen();
    expect(screen.getByLabelText('Temps : 45 min')).toBeOnTheScreen();
    expect(screen.getAllByTestId(/^history-row-/)).toHaveLength(2);
    expect(screen.getByText(/Séance Haut du corps · Programme maison/)).toBeOnTheScreen();
    expect(screen.getByText(/Séance A/)).toBeOnTheScreen();
    expect(screen.getByTestId('history-row-custom-log')).toBeOnTheScreen();
  });
});
