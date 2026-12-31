import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import * as GestureHandler from 'react-native-gesture-handler';
import { AccessibilityInfo, AppState as RuntimeAppState } from 'react-native';

import {
  MAX_HISTORY,
  PRESET_PROGRAM_ID,
  PRESET_PROGRAM_NAME,
  PROGRAM,
  SCHEMA_VERSION,
  appStateSchema,
  defaultAppState,
  parseStoredAppState,
} from '@/domain';
import type { ActiveWorkout, AppState, LegacySessionId, SessionId, WorkoutLog } from '@/domain';
import { playerFeedback } from '@/player/feedback';
import { hideToast } from '@/player/notices';
import { PlayerScreen } from '@/player/PlayerScreen';
import { RestWatcher } from '@/player/restMonitor';
import { SeancesScreen } from '@/screens';
import { stateStore } from '@/storage';
import { ThemeProvider } from '@/theme';

import SeancesRoute from '../app/(tabs)/index';
import PlayerRoute from '../app/player';

jest.mock('expo-router', () => ({
  router: {
    push: jest.fn(),
    back: jest.fn(),
    replace: jest.fn(),
    canGoBack: jest.fn(() => true),
  },
}));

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
  const state: { lastPanGesture: unknown } = { lastPanGesture: null };
  return {
    GestureHandlerRootView: ({ children }: { children?: React.ReactNode }) =>
      React.createElement(React.Fragment, null, children),
    GestureDetector: ({ children }: { children?: React.ReactNode }) =>
      React.createElement(React.Fragment, null, children),
    usePanGesture: (config: unknown) => {
      state.lastPanGesture = config;
      return {};
    },
    __panGestureState: state,
  };
});

interface PanGestureTestEvent {
  translationX?: number;
  translationY?: number;
  velocityX?: number;
  velocityY?: number;
  canceled?: boolean;
}

interface PanGestureTestConfig {
  enabled?: boolean;
  onBegin?: () => void;
  onUpdate?: (event: PanGestureTestEvent) => void;
  onDeactivate?: (event: PanGestureTestEvent) => void;
  onFinalize?: (event: PanGestureTestEvent) => void;
}

function getLastPanGesture(): PanGestureTestConfig | null {
  const module = GestureHandler as unknown as {
    __panGestureState: { lastPanGesture: PanGestureTestConfig | null };
  };
  return module.__panGestureState.lastPanGesture;
}

jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({
  __esModule: true,
  default: jest.fn(() => 'light'),
}));

const BASE_TIME = new Date('2026-12-25T10:00:00.000Z').getTime();

function makeActive(
  session: SessionId = 'A',
  overrides: Partial<ActiveWorkout> = {}
): ActiveWorkout {
  const program = PROGRAM[session as LegacySessionId];
  return {
    programId: PRESET_PROGRAM_ID,
    programName: PRESET_PROGRAM_NAME,
    session,
    sessionName: program.title,
    exercises: program.exercises,
    startedAt: BASE_TIME - 60_000,
    currentIndex: 0,
    done: program.exercises.map((exercise) => Array<boolean>(exercise.sets).fill(false)),
    skipped: program.exercises.map(() => false),
    rest: null,
    hold: null,
    ...overrides,
  };
}

function stateWith(active: ActiveWorkout | null, overrides: Partial<AppState> = {}): AppState {
  return {
    ...defaultAppState(),
    selectedSession:
      active && ['A', 'B', 'C', 'D'].includes(active.session) ? (active.session as SessionId) : 'A',
    selectedProgramId:
      active && active.programId !== PRESET_PROGRAM_ID ? active.programId : PRESET_PROGRAM_ID,
    selectedProgramSessionId:
      active && active.programId !== PRESET_PROGRAM_ID ? active.session : null,
    active,
    ...overrides,
  };
}

async function seed(state: AppState): Promise<void> {
  stateStore.setState(state);
  await stateStore.flush();
}

async function renderPlayer(onClose: () => void = jest.fn()) {
  const utils = await render(
    <ThemeProvider>
      <PlayerScreen onClose={onClose} />
    </ThemeProvider>
  );
  return { ...utils, onClose };
}

async function advance(ms: number): Promise<void> {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

beforeEach(async () => {
  jest.useFakeTimers();
  jest.setSystemTime(BASE_TIME);
  RuntimeAppState.currentState = 'active';
  hideToast();
  jest.clearAllMocks();
  stateStore.setState(defaultAppState());
  await stateStore.flush();
});

afterEach(() => {
  hideToast();
  jest.clearAllTimers();
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('démarrage et reprise', () => {
  it('crée une séance active valide au démarrage puis ouvre le lecteur', async () => {
    const onStart = jest.fn();
    await render(
      <ThemeProvider>
        <SeancesScreen onStart={onStart} />
      </ThemeProvider>
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Commencer Push A' }));

    const state = stateStore.getState();
    expect(state.active).not.toBeNull();
    expect(state.active?.session).toBe('A');
    expect(state.active?.startedAt).toBe(BASE_TIME);
    expect(state.active?.currentIndex).toBe(0);
    expect(state.active?.done).toHaveLength(PROGRAM.A.exercises.length);
    expect(state.active?.done[0]).toEqual([false, false, false, false]);
    expect(state.active?.skipped.every((value) => value === false)).toBe(true);
    expect(state.active?.rest).toBeNull();
    expect(state.active?.hold).toBeNull();
    expect(appStateSchema.safeParse(state).success).toBe(true);
    expect(onStart).toHaveBeenCalledWith('A');
  });

  it('reprend une séance active existante sans la recréer', async () => {
    const active = makeActive('A', { startedAt: BASE_TIME - 300_000, currentIndex: 1 });
    active.done[0] = [true, true, false, false];
    await seed(stateWith(active));
    const onStart = jest.fn();
    await render(
      <ThemeProvider>
        <SeancesScreen onStart={onStart} />
      </ThemeProvider>
    );

    expect(screen.getByRole('button', { name: 'Reprendre la séance' })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Reprendre la séance' }));

    expect(onStart).toHaveBeenCalledWith('A');
    expect(stateStore.getState().active).toEqual(active);
  });

  it('ouvre la route du lecteur après avoir créé la séance', async () => {
    await render(
      <ThemeProvider>
        <SeancesRoute />
      </ThemeProvider>
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Commencer Push A' }));

    expect(stateStore.getState().active?.session).toBe('A');
    expect(router.push).toHaveBeenCalledWith('/player');
  });

  it('ferme la route du lecteur en mettant la séance en pause', async () => {
    await seed(stateWith(makeActive('A')));
    await render(
      <ThemeProvider>
        <PlayerRoute />
      </ThemeProvider>
    );

    await fireEvent.press(screen.getByTestId('player-minimize'));
    expect(router.back).toHaveBeenCalled();
    expect(stateStore.getState().active).not.toBeNull();
  });

  it('ne résout plus silencieusement un repos expiré au moment de reprendre', async () => {
    const active = makeActive('A');
    active.done[0] = [true, true, true, true];
    active.rest = {
      endsAt: BASE_TIME - 1_000,
      totalMs: 90_000,
      origin: 0,
      advanceTo: 1,
    };
    await seed(stateWith(active));
    const onStart = jest.fn();
    await render(
      <ThemeProvider>
        <SeancesScreen onStart={onStart} />
      </ThemeProvider>
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Reprendre la séance' }));

    expect(stateStore.getState().active?.rest).not.toBeNull();
    expect(stateStore.getState().active?.currentIndex).toBe(0);
    expect(onStart).toHaveBeenCalledWith('A');
  });

  it('refuse un changement de séance pendant une séance active et garde un état valide', async () => {
    await seed(stateWith(makeActive('A')));
    await render(
      <ThemeProvider>
        <SeancesScreen />
      </ThemeProvider>
    );

    await fireEvent.press(screen.getByTestId('seg-B'));

    const tabA = screen.getByTestId('seg-A');
    const tabB = screen.getByTestId('seg-B');
    expect(tabA.props.accessibilityState).toEqual({ selected: true, disabled: true });
    expect(tabB.props.accessibilityState).toEqual({ selected: false, disabled: true });
    expect(getLastPanGesture()?.enabled).toBe(false);
    await fireEvent.press(tabB);

    expect(stateStore.getState().selectedSession).toBe('A');
    expect(stateStore.getState().active?.session).toBe('A');
    expect(appStateSchema.safeParse(stateStore.getState()).success).toBe(true);
    expect(screen.getByTestId('hero-title')).toHaveTextContent('Push A');
    expect(screen.getByTestId('seg-A').props.accessibilityState).toEqual({
      selected: true,
      disabled: true,
    });
    expect(screen.getByTestId('seg-B').props.accessibilityState).toEqual({
      selected: false,
      disabled: true,
    });
  });

  it('laisse le sélecteur glissable et pressable hors séance active', async () => {
    await render(
      <ThemeProvider>
        <SeancesScreen />
      </ThemeProvider>
    );

    expect(screen.getByTestId('seg-A').props.accessibilityState).toEqual({
      selected: true,
      disabled: false,
    });
    expect(getLastPanGesture()?.enabled).toBe(true);
  });

  it('propose de faire un exercice depuis sa fiche pendant une séance active', async () => {
    const active = makeActive('A', { currentIndex: 1 });
    await seed(stateWith(active));
    const onStart = jest.fn();
    await render(
      <ThemeProvider>
        <SeancesScreen onStart={onStart} />
      </ThemeProvider>
    );

    await fireEvent.press(screen.getByTestId('exercise-card-push-up'));
    expect(screen.getByRole('button', { name: 'Faire cet exercice maintenant' })).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('detail-continue-button'));

    expect(stateStore.getState().active?.currentIndex).toBe(0);
    expect(stateStore.getState().active?.skipped[0]).toBe(false);
    expect(onStart).toHaveBeenCalledWith('A');
    expect(appStateSchema.safeParse(stateStore.getState()).success).toBe(true);
    await advance(300);
    expect(screen.queryByTestId('exercise-detail-sheet')).toBeNull();
  });

  it('affiche « Continuer la séance » pour l’exercice courant actif', async () => {
    await seed(stateWith(makeActive('A', { currentIndex: 1 })));
    await render(
      <ThemeProvider>
        <SeancesScreen />
      </ThemeProvider>
    );

    await fireEvent.press(screen.getByTestId('exercise-card-pompes-inclinees'));
    expect(screen.getByRole('button', { name: 'Continuer la séance' })).toBeOnTheScreen();
  });
});

describe('lecteur de séance', () => {
  it('affiche l’exercice courant, ses séries et la progression', async () => {
    await seed(stateWith(makeActive('A')));
    await renderPlayer();

    expect(screen.getByTestId('player-heading')).toHaveTextContent('Pompes');
    expect(
      screen.getByText('Pectoraux (portion moyenne) · triceps · deltoïde antérieur')
    ).toBeOnTheScreen();
    expect(screen.getByRole('image', { name: PROGRAM.A.exercises[0].alt })).toBeOnTheScreen();
    expect(screen.getByTestId('player-progress').props.accessibilityValue).toEqual({
      min: 0,
      max: 22,
      now: 0,
    });
    expect(screen.getByText('4 × 8-15')).toBeOnTheScreen();
    expect(screen.getByTestId('sets-count')).toHaveTextContent('0 sur 4 validées');
    expect(screen.getByText(/Objectif : 8 à 15 répétitions/)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Valider la série 1' })).toBeOnTheScreen();
  });

  it('valide une série, démarre le repos puis permet de corriger un rond', async () => {
    await seed(stateWith(makeActive('A')));
    await renderPlayer();

    await fireEvent.press(screen.getByTestId('complete-set-button'));

    let active = stateStore.getState().active;
    expect(active?.done[0][0]).toBe(true);
    expect(active?.rest).toEqual({
      endsAt: BASE_TIME + 90_000,
      totalMs: 90_000,
      origin: 0,
      advanceTo: 0,
    });
    expect(screen.getByTestId('rest-sheet')).toBeOnTheScreen();
    expect(screen.getByTestId('rest-time')).toHaveTextContent('01:30');
    expect(screen.getByTestId('rest-next')).toHaveTextContent('Série 2 sur 4 · Pompes');

    await fireEvent.press(screen.getByTestId('rest-skip'));
    active = stateStore.getState().active;
    expect(active?.rest).toBeNull();
    await advance(300);
    expect(screen.queryByTestId('rest-sheet')).toBeNull();
    expect(screen.getByText('1 sur 4 validée')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('set-dot-0'));
    active = stateStore.getState().active;
    expect(active?.done[0][0]).toBe(false);
    expect(active?.rest).toBeNull();
    expect(screen.getByTestId('sets-count')).toHaveTextContent('0 sur 4 validées');
  });

  it('passe à l’exercice suivant et saute un exercice sans double-tap', async () => {
    await seed(stateWith(makeActive('A')));
    await renderPlayer();

    await fireEvent.press(screen.getByTestId('player-skip'));
    expect(stateStore.getState().active?.skipped[0]).toBe(true);
    expect(stateStore.getState().active?.currentIndex).toBe(1);
    expect(screen.getByTestId('player-heading')).toHaveTextContent('Pompes inclinées');

    // Verrou anti double-tap : un second appui immédiat ne saute pas un deuxième exercice.
    await fireEvent.press(screen.getByTestId('player-skip'));
    expect(stateStore.getState().active?.currentIndex).toBe(1);

    await advance(350);
    await fireEvent.press(screen.getByTestId('player-skip'));
    expect(stateStore.getState().active?.currentIndex).toBe(2);
    expect(screen.getByTestId('player-heading')).toHaveTextContent('Dips entre chaises');

    await fireEvent.press(screen.getByTestId('exercise-grid-5'));
    expect(stateStore.getState().active?.currentIndex).toBe(5);
    expect(screen.getByTestId('player-heading')).toHaveTextContent('Relevés de jambes');
  });

  it('demande confirmation avant de passer un exercice déjà commencé', async () => {
    const active = makeActive('A');
    active.done[0][0] = true;
    await seed(stateWith(active));
    await renderPlayer();

    await fireEvent.press(screen.getByTestId('player-skip'));
    expect(screen.getByText('Passer cet exercice ?')).toBeOnTheScreen();
    expect(stateStore.getState().active?.skipped[0]).toBe(false);

    await fireEvent.press(screen.getByTestId('skip-confirm-cancel'));
    expect(stateStore.getState().active?.skipped[0]).toBe(false);

    await fireEvent.press(screen.getByTestId('player-skip'));
    await fireEvent.press(screen.getByTestId('skip-confirm-confirm'));
    expect(stateStore.getState().active?.skipped[0]).toBe(true);
    expect(stateStore.getState().active?.currentIndex).toBe(1);
  });

  it('met la séance en pause et reprend exactement où elle en était', async () => {
    const active = makeActive('A', { currentIndex: 1 });
    active.done[0] = [true, true, false, false];
    active.done[1] = [true, false, false];
    await seed(stateWith(active));
    const first = await renderPlayer();

    expect(screen.getByTestId('sets-count')).toHaveTextContent('1 sur 3 validée');
    expect(screen.getByTestId('set-dot-0').props.accessibilityState).toEqual({ selected: true });
    expect(screen.getByTestId('set-dot-1').props.accessibilityState).toEqual({ selected: false });

    await fireEvent.press(screen.getByTestId('player-minimize'));
    expect(first.onClose).toHaveBeenCalled();
    expect(stateStore.getState().active?.currentIndex).toBe(1);
    expect(stateStore.getState().active?.done[0]).toEqual([true, true, false, false]);
    first.unmount();
  });

  it('reprend après kill depuis un store pré-rempli (séance et repos expiré)', async () => {
    const active = makeActive('A', { startedAt: BASE_TIME - 120_000, currentIndex: 1 });
    active.done[0] = [true, true, false, false];
    active.done[1] = [true, false, false];
    const restored = parseStoredAppState(JSON.stringify(stateWith(active)), BASE_TIME);
    await seed(restored);
    await renderPlayer();

    expect(screen.getByTestId('player-heading')).toHaveTextContent('Pompes inclinées');
    expect(screen.getByTestId('sets-count')).toHaveTextContent('1 sur 3 validée');
    expect(screen.getByTestId('set-dot-0').props.accessibilityState).toEqual({ selected: true });
    expect(screen.getByTestId('player-progress').props.accessibilityValue).toEqual({
      min: 0,
      max: 22,
      now: 3,
    });

    const finishedExercise = makeActive('A');
    finishedExercise.done[0] = [true, true, true, true];
    finishedExercise.rest = {
      endsAt: BASE_TIME - 5_000,
      totalMs: 90_000,
      origin: 0,
      advanceTo: 1,
    };
    const hydrated = parseStoredAppState(JSON.stringify(stateWith(finishedExercise)), BASE_TIME);
    expect(hydrated.active?.rest).toBeNull();
    expect(hydrated.active?.currentIndex).toBe(1);
  });
});

describe('chrono de repos', () => {
  it('ajuste le repos de ±15 s et avance automatiquement à la fin', async () => {
    const active = makeActive('A');
    active.done[0] = [true, true, true, false];
    await seed(stateWith(active));
    const playChime = jest.spyOn(playerFeedback, 'playChime');
    const haptic = jest.spyOn(playerFeedback, 'haptic');
    await renderPlayer();

    await fireEvent.press(screen.getByTestId('complete-set-button'));
    expect(stateStore.getState().active?.done[0]).toEqual([true, true, true, true]);
    expect(stateStore.getState().active?.rest?.advanceTo).toBe(1);
    expect(screen.getByTestId('rest-time')).toHaveTextContent('01:30');
    expect(screen.getByTestId('rest-next')).toHaveTextContent('Ensuite · Pompes inclinées');

    await fireEvent.press(screen.getByRole('button', { name: 'Retirer 15 secondes' }));
    expect(screen.getByTestId('rest-time')).toHaveTextContent('01:15');
    expect(stateStore.getState().active?.rest?.endsAt).toBe(BASE_TIME + 75_000);
    expect(stateStore.getState().active?.rest?.totalMs).toBe(75_000);

    await fireEvent.press(screen.getByRole('button', { name: 'Ajouter 15 secondes' }));
    expect(screen.getByTestId('rest-time')).toHaveTextContent('01:30');
    expect(stateStore.getState().active?.rest?.endsAt).toBe(BASE_TIME + 90_000);

    await advance(30_000);
    expect(screen.getByTestId('rest-time')).toHaveTextContent('01:00');
    expect(screen.getByTestId('rest-hint')).toHaveTextContent('Respire, ça revient');
    let ancestor = screen.getByTestId('rest-hint').parent;
    let hidden = false;
    while (ancestor) {
      if (ancestor.props.importantForAccessibility === 'no-hide-descendants') hidden = true;
      ancestor = ancestor.parent;
    }
    expect(hidden).toBe(false);
    expect(screen.getByTestId('rest-hint').props.accessibilityLiveRegion).toBe('polite');

    await advance(60_000);
    expect(stateStore.getState().active?.rest).toBeNull();
    expect(stateStore.getState().active?.currentIndex).toBe(1);
    expect(playChime).toHaveBeenCalledWith(false, true);
    expect(haptic).toHaveBeenCalledWith([18, 40, 18]);
    await advance(300);
    expect(screen.queryByTestId('rest-sheet')).toBeNull();
    expect(screen.getByTestId('player-heading')).toHaveTextContent('Pompes inclinées');
  });

  it('résout le repos quand −15 s le fait expirer', async () => {
    const active = makeActive('A');
    active.done[0] = [true, true, true, false];
    await seed(stateWith(active));
    const playChime = jest.spyOn(playerFeedback, 'playChime');
    await renderPlayer();

    await fireEvent.press(screen.getByTestId('complete-set-button'));
    await advance(80_000);
    expect(screen.getByTestId('rest-time')).toHaveTextContent('00:10');

    await fireEvent.press(screen.getByRole('button', { name: 'Retirer 15 secondes' }));

    expect(stateStore.getState().active?.rest).toBeNull();
    expect(stateStore.getState().active?.currentIndex).toBe(1);
    expect(playChime).not.toHaveBeenCalled();
    expect(screen.getByTestId('player-heading')).toHaveTextContent('Pompes inclinées');
    await advance(300);
    expect(screen.queryByTestId('rest-sheet')).toBeNull();
  });

  it('ignore une validation pendant un repos actif et un double appui', async () => {
    await seed(stateWith(makeActive('A')));
    await renderPlayer();

    await fireEvent.press(screen.getByTestId('complete-set-button'));
    const afterFirst = stateStore.getState().active;

    await fireEvent.press(screen.getByTestId('complete-set-button'));
    await fireEvent.press(screen.getByTestId('set-dot-1'));
    expect(stateStore.getState().active).toEqual(afterFirst);
    expect(stateStore.getState().active?.done[0]).toEqual([true, false, false, false]);
    expect(stateStore.getState().active?.rest).not.toBeNull();

    await fireEvent.press(screen.getByTestId('rest-skip'));
    await advance(300);
    await fireEvent.press(screen.getByTestId('complete-set-button'));
    expect(stateStore.getState().active?.done[0]).toEqual([true, true, false, false]);
  });

  it('utilise 60 s de repos sur les exercices non polyarticulaires', async () => {
    const active = makeActive('A', { currentIndex: 4 });
    await seed(stateWith(active));
    await renderPlayer();

    await fireEvent.press(screen.getByTestId('complete-set-button'));
    expect(stateStore.getState().active?.rest?.totalMs).toBe(60_000);
    expect(screen.getByTestId('rest-time')).toHaveTextContent('01:00');
  });

  it('passer le repos ferme la feuille sans carillon', async () => {
    await seed(stateWith(makeActive('A')));
    const playChime = jest.spyOn(playerFeedback, 'playChime');
    await renderPlayer();

    await fireEvent.press(screen.getByTestId('complete-set-button'));
    await fireEvent.press(screen.getByRole('button', { name: 'Passer le repos' }));

    expect(stateStore.getState().active?.rest).toBeNull();
    expect(playChime).not.toHaveBeenCalled();
  });
});

describe('surveillance globale du repos', () => {
  it('reste ouvert si le glissement est sous le seuil de distance et de vitesse', async () => {
    await seed(stateWith(makeActive('A')));
    await renderPlayer();
    await fireEvent.press(screen.getByTestId('complete-set-button'));
    const gesture = getLastPanGesture();
    expect(gesture?.onDeactivate).toBeDefined();

    await act(async () => {
      gesture?.onBegin?.();
      gesture?.onUpdate?.({ translationX: 0, translationY: 10, velocityX: 0, velocityY: 0 });
      gesture?.onDeactivate?.({ translationX: 0, translationY: 10, velocityX: 0, velocityY: 0 });
    });
    await advance(300);

    expect(stateStore.getState().active?.rest).not.toBeNull();
    expect(screen.getByTestId('rest-sheet')).toBeOnTheScreen();
  });

  it('ferme la feuille de repos par glissement au-delà de la vitesse', async () => {
    await seed(stateWith(makeActive('A')));
    await renderPlayer();
    await fireEvent.press(screen.getByTestId('complete-set-button'));
    const gesture = getLastPanGesture();

    await act(async () => {
      gesture?.onBegin?.();
      gesture?.onUpdate?.({ translationX: 0, translationY: 0, velocityX: 0, velocityY: 0 });
      gesture?.onDeactivate?.({ translationX: 0, translationY: 0, velocityX: 0, velocityY: 1200 });
    });
    await advance(2_000);

    expect(stateStore.getState().active?.rest).toBeNull();
    await advance(300);
    expect(screen.queryByTestId('rest-sheet')).toBeNull();
  });

  it('ferme la feuille de repos par glissement au-delà du seuil de distance', async () => {
    await seed(stateWith(makeActive('A')));
    await renderPlayer();
    await fireEvent.press(screen.getByTestId('complete-set-button'));
    const gesture = getLastPanGesture();

    await act(async () => {
      gesture?.onBegin?.();
      gesture?.onUpdate?.({ translationX: 0, translationY: 300, velocityX: 0, velocityY: 0 });
      gesture?.onDeactivate?.({ translationX: 0, translationY: 300, velocityX: 0, velocityY: 0 });
    });
    await advance(2_000);

    expect(stateStore.getState().active?.rest).toBeNull();
    await advance(300);
    expect(screen.queryByTestId('rest-sheet')).toBeNull();
  });

  it('résout un repos expiré lecteur fermé, joue le carillon et affiche un toast', async () => {
    const active = makeActive('A');
    active.done[0] = [true, true, true, true];
    active.rest = {
      endsAt: BASE_TIME + 5_000,
      totalMs: 90_000,
      origin: 0,
      advanceTo: 1,
    };
    await seed(stateWith(active));
    const playChime = jest.spyOn(playerFeedback, 'playChime');
    const haptic = jest.spyOn(playerFeedback, 'haptic');
    const announceSpy = jest
      .spyOn(AccessibilityInfo, 'announceForAccessibility')
      .mockImplementation(() => undefined);
    await render(
      <ThemeProvider>
        <RestWatcher />
        <SeancesScreen />
      </ThemeProvider>
    );

    await advance(5_000);

    expect(stateStore.getState().active?.rest).toBeNull();
    expect(stateStore.getState().active?.currentIndex).toBe(1);
    expect(playChime).toHaveBeenCalledWith(false, true);
    expect(haptic).toHaveBeenCalledWith([18, 40, 18]);
    expect(screen.getByText('Repos terminé · à toi de jouer')).toBeOnTheScreen();
    expect(announceSpy).toHaveBeenCalledWith('Repos terminé · à toi de jouer');
  });

  it('rattrape un repos expiré au retour au premier plan', async () => {
    const listeners: ((next: string) => void)[] = [];
    jest.spyOn(RuntimeAppState, 'addEventListener').mockImplementation((type, handler) => {
      if (type === 'change') listeners.push(handler as (next: string) => void);
      return {
        remove: jest.fn(),
      } as unknown as ReturnType<typeof RuntimeAppState.addEventListener>;
    });
    const active = makeActive('A');
    active.done[0] = [true, true, true, true];
    active.rest = {
      endsAt: BASE_TIME + 5_000,
      totalMs: 90_000,
      origin: 0,
      advanceTo: 1,
    };
    await seed(stateWith(active));
    const playChime = jest.spyOn(playerFeedback, 'playChime');
    await renderPlayer();
    expect(screen.getByTestId('rest-sheet')).toBeOnTheScreen();

    jest.setSystemTime(BASE_TIME + 10_000);
    await act(async () => {
      listeners.forEach((listener) => listener('active'));
    });

    expect(stateStore.getState().active?.rest).toBeNull();
    expect(stateStore.getState().active?.currentIndex).toBe(1);
    expect(playChime).toHaveBeenCalledWith(false, true);
  });

  it('ne résout pas un repos expiré en arrière-plan et le rattrape au retour avec toast et annonce', async () => {
    const listeners: ((next: string) => void)[] = [];
    jest.spyOn(RuntimeAppState, 'addEventListener').mockImplementation((type, handler) => {
      if (type === 'change') listeners.push(handler as (next: string) => void);
      return {
        remove: jest.fn(),
      } as unknown as ReturnType<typeof RuntimeAppState.addEventListener>;
    });
    const previousState = RuntimeAppState.currentState;
    const active = makeActive('A');
    active.done[0] = [true, true, true, true];
    active.rest = {
      endsAt: BASE_TIME + 5_000,
      totalMs: 90_000,
      origin: 0,
      advanceTo: 1,
    };
    await seed(stateWith(active));
    const playChime = jest.spyOn(playerFeedback, 'playChime');
    const announceSpy = jest
      .spyOn(AccessibilityInfo, 'announceForAccessibility')
      .mockImplementation(() => undefined);
    await render(
      <ThemeProvider>
        <RestWatcher />
        <SeancesScreen />
      </ThemeProvider>
    );
    expect(getLastPanGesture()?.enabled).toBe(false);

    RuntimeAppState.currentState = 'background';
    await advance(10_000);

    expect(stateStore.getState().active?.rest).not.toBeNull();
    expect(playChime).not.toHaveBeenCalled();
    expect(screen.queryByText('Repos terminé · à toi de jouer')).toBeNull();

    RuntimeAppState.currentState = 'active';
    await act(async () => {
      listeners.forEach((listener) => listener('active'));
    });

    expect(stateStore.getState().active?.rest).toBeNull();
    expect(stateStore.getState().active?.currentIndex).toBe(1);
    expect(playChime).toHaveBeenCalledWith(false, true);
    expect(screen.getByText('Repos terminé · à toi de jouer')).toBeOnTheScreen();
    expect(announceSpy).toHaveBeenCalledWith('Repos terminé · à toi de jouer');
    RuntimeAppState.currentState = previousState;
  });

  it('joue le retour de fin de séance si un repos expiré termine la séance', async () => {
    const lastIndex = PROGRAM.A.exercises.length - 1;
    const active = makeActive('A', { currentIndex: lastIndex });
    PROGRAM.A.exercises.forEach((exercise, index) => {
      active.done[index] = Array<boolean>(exercise.sets).fill(true);
    });
    active.rest = {
      endsAt: BASE_TIME + 5_000,
      totalMs: 90_000,
      origin: lastIndex,
      advanceTo: lastIndex,
    };
    await seed(stateWith(active));
    const playChime = jest.spyOn(playerFeedback, 'playChime');
    const haptic = jest.spyOn(playerFeedback, 'haptic');
    await render(
      <ThemeProvider>
        <RestWatcher />
        <SeancesScreen />
      </ThemeProvider>
    );

    await advance(5_000);

    const state = stateStore.getState();
    expect(state.active).toBeNull();
    expect(state.history).toHaveLength(1);
    expect(state.history[0]).toMatchObject({ session: 'A', setsDone: 22, setsTotal: 22 });
    expect(playChime).toHaveBeenCalledWith(true, true);
    expect(haptic).toHaveBeenCalledWith([20, 45, 20, 45, 30]);
    expect(screen.getByText('Séance terminée · bien joué')).toBeOnTheScreen();
  });
});

describe('chrono de gainage', () => {
  it('gère lancer, pause, reprise, objectif 30 s et réinitialisation', async () => {
    await seed(stateWith(makeActive('C', { currentIndex: 6 })));
    const haptic = jest.spyOn(playerFeedback, 'haptic');
    const playChime = jest.spyOn(playerFeedback, 'playChime');
    await renderPlayer();

    expect(screen.getByTestId('player-heading')).toHaveTextContent('Gainage latéral');
    expect(screen.getByTestId('hold-goal')).toHaveTextContent('Objectif 30 s');
    expect(screen.getByTestId('hold-time')).toHaveTextContent('00:00');
    expect(screen.getByTestId('hold-status')).toHaveTextContent('Prêt · objectif 30 s');
    expect(screen.getByRole('button', { name: 'Réinitialiser' }).props.accessibilityState).toEqual({
      disabled: true,
    });

    await fireEvent.press(screen.getByRole('button', { name: 'Démarrer' }));
    expect(stateStore.getState().active?.hold).toEqual({
      elapsedMs: 0,
      running: true,
      startedAt: BASE_TIME,
    });

    await advance(10_000);
    expect(screen.getByTestId('hold-time')).toHaveTextContent('00:10');
    expect(screen.getByTestId('hold-status')).toHaveTextContent('En cours');
    expect(screen.getByLabelText('Anneau de tenue : 00:10 sur 30 s (33 %)')).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Pause' }));
    expect(stateStore.getState().active?.hold).toEqual({
      elapsedMs: 10_000,
      running: false,
      startedAt: 0,
    });
    expect(screen.getByTestId('hold-status')).toHaveTextContent('En pause');

    await advance(5_000);
    expect(screen.getByTestId('hold-time')).toHaveTextContent('00:10');

    await fireEvent.press(screen.getByRole('button', { name: 'Reprendre' }));
    expect(stateStore.getState().active?.hold).toEqual({
      elapsedMs: 10_000,
      running: true,
      startedAt: BASE_TIME + 15_000,
    });

    await advance(20_000);
    expect(screen.getByTestId('hold-time')).toHaveTextContent('00:30');
    expect(screen.getByTestId('hold-status')).toHaveTextContent('Objectif atteint · 30 s');
    expect(screen.getByLabelText('Anneau de tenue : 00:30 sur 30 s (100 %)')).toBeOnTheScreen();
    expect(playChime).toHaveBeenCalledWith(false, true);
    expect(haptic).toHaveBeenCalledWith([20, 35, 20]);
    expect(screen.getByTestId('hold-status').props.accessibilityLiveRegion).toBe('none');

    await advance(3_000);
    expect(screen.getByTestId('hold-status')).toHaveTextContent('Objectif atteint · +3 s');
    expect(screen.getByTestId('hold-status').props.accessibilityLiveRegion).toBe('none');
    expect(playChime).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByRole('button', { name: 'Réinitialiser' }));
    expect(stateStore.getState().active?.hold).toBeNull();
    expect(screen.getByTestId('hold-time')).toHaveTextContent('00:00');
    expect(screen.getByTestId('hold-status')).toHaveTextContent('Prêt · objectif 30 s');
    expect(screen.getByRole('button', { name: 'Démarrer' })).toBeOnTheScreen();
  });

  it('conserve le temps de gainage quand la séance est mise en pause', async () => {
    await seed(stateWith(makeActive('C', { currentIndex: 6 })));
    const first = await renderPlayer();

    await fireEvent.press(screen.getByRole('button', { name: 'Démarrer' }));
    await advance(12_000);
    await fireEvent.press(screen.getByRole('button', { name: 'Mettre la séance en pause' }));

    expect(first.onClose).toHaveBeenCalled();
    expect(stateStore.getState().active?.hold).toEqual({
      elapsedMs: 12_000,
      running: false,
      startedAt: 0,
    });
    expect(stateStore.getState().active?.currentIndex).toBe(6);
    first.unmount();

    await seed(stateStore.getState());
    await renderPlayer();
    expect(screen.getByTestId('hold-time')).toHaveTextContent('00:12');
    expect(screen.getByTestId('hold-status')).toHaveTextContent('En pause');
    expect(screen.getByRole('button', { name: 'Reprendre' })).toBeOnTheScreen();
  });

  it('ne réinitialise pas le chrono de gainage en touchant la cellule courante', async () => {
    await seed(stateWith(makeActive('C', { currentIndex: 6 })));
    await renderPlayer();

    await fireEvent.press(screen.getByRole('button', { name: 'Démarrer' }));
    await advance(5_000);
    await fireEvent.press(screen.getByTestId('exercise-grid-6'));

    expect(stateStore.getState().active?.hold).toEqual({
      elapsedMs: 0,
      running: true,
      startedAt: BASE_TIME,
    });
    expect(screen.getByTestId('hold-time')).toHaveTextContent('00:05');
  });

  it('recharge un chrono de gainage en cours après kill via parseStoredAppState', async () => {
    const active = makeActive('C', {
      currentIndex: 6,
      hold: { elapsedMs: 5_000, running: true, startedAt: BASE_TIME - 3_000 },
    });
    const restored = parseStoredAppState(JSON.stringify(stateWith(active)), BASE_TIME);
    expect(restored.active?.hold).toEqual({
      elapsedMs: 5_000,
      running: true,
      startedAt: BASE_TIME - 3_000,
    });
    await seed(restored);
    await renderPlayer();

    expect(screen.getByTestId('hold-time')).toHaveTextContent('00:08');
    expect(screen.getByTestId('hold-status')).toHaveTextContent('En cours');
  });
});

describe('fin de séance et abandon', () => {
  function makeOldLog(index: number): WorkoutLog {
    const finishedAt = BASE_TIME - 86_400_000 * (index + 1);
    const session = index % 2 === 0 ? 'A' : 'B';
    return {
      id: `old-${index}`,
      programId: PRESET_PROGRAM_ID,
      programName: PRESET_PROGRAM_NAME,
      session,
      sessionName: `Séance ${session}`,
      startedAt: finishedAt - 1_800_000,
      finishedAt,
      durationSec: 1_800,
      setsDone: 28,
      setsTotal: 32,
      exercisesDone: 9,
      exercisesTotal: 10,
      skipped: 1,
    };
  }

  it('enregistre le log dans l’historique (plafonné), vide active et propose la suite', async () => {
    const lastIndex = PROGRAM.A.exercises.length - 1;
    const active = makeActive('A', { startedAt: BASE_TIME - 180_000, currentIndex: lastIndex });
    PROGRAM.A.exercises.forEach((exercise, index) => {
      active.done[index] = Array<boolean>(exercise.sets).fill(true);
    });
    const lastSets = PROGRAM.A.exercises[lastIndex].sets;
    active.done[lastIndex][lastSets - 1] = false;
    const history = Array.from({ length: MAX_HISTORY }, (_, index) => makeOldLog(index));
    await seed(stateWith(active, { history }));
    const haptic = jest.spyOn(playerFeedback, 'haptic');
    const playChime = jest.spyOn(playerFeedback, 'playChime');
    const { onClose } = await renderPlayer();

    await fireEvent.press(screen.getByTestId('complete-set-button'));

    const state = stateStore.getState();
    expect(state.active).toBeNull();
    expect(state.history).toHaveLength(MAX_HISTORY);
    const log = state.history[0];
    expect(log).toMatchObject({
      id: `s${BASE_TIME}`,
      session: 'A',
      startedAt: BASE_TIME - 180_000,
      finishedAt: BASE_TIME,
      durationSec: 180,
      setsDone: 22,
      setsTotal: 22,
      exercisesDone: 7,
      exercisesTotal: 7,
      skipped: 0,
    });
    expect(state.history[state.history.length - 1].id).toBe('old-98');
    expect(state.selectedSession).toBe('B');
    expect(appStateSchema.safeParse(state).success).toBe(true);
    expect(playChime).toHaveBeenCalledWith(true, true);
    expect(haptic).toHaveBeenCalledWith([20, 45, 20, 45, 30]);

    expect(screen.getByTestId('completion-heading')).toHaveTextContent('Bien joué.');
    expect(screen.getByText('3 min')).toBeOnTheScreen();
    expect(screen.getByText('22/22')).toBeOnTheScreen();
    expect(screen.getByText('7/7')).toBeOnTheScreen();
    expect(screen.getByText('Pull A')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('completion-done-button'));
    expect(onClose).toHaveBeenCalled();
  });

  it('enregistre silencieusement une séance déjà terminée au montage du lecteur', async () => {
    const lastIndex = PROGRAM.A.exercises.length - 1;
    const active = makeActive('A', { startedAt: BASE_TIME - 180_000, currentIndex: lastIndex });
    PROGRAM.A.exercises.forEach((exercise, index) => {
      active.done[index] = Array<boolean>(exercise.sets).fill(true);
    });
    await seed(stateWith(active));
    const playChime = jest.spyOn(playerFeedback, 'playChime');

    await renderPlayer();

    const state = stateStore.getState();
    expect(state.active).toBeNull();
    expect(state.history).toHaveLength(1);
    expect(state.history[0]).toMatchObject({ session: 'A', setsDone: 22, setsTotal: 22 });
    expect(playChime).not.toHaveBeenCalled();
    expect(screen.getByTestId('completion-heading')).toHaveTextContent('Bien joué.');
  });

  it('complète la séance si des séries sont validées puis que le reste est passé', async () => {
    const lastIndex = PROGRAM.A.exercises.length - 1;
    const active = makeActive('A', { currentIndex: lastIndex });
    PROGRAM.A.exercises.forEach((_, index) => {
      active.skipped[index] = index < lastIndex;
    });
    active.done[0][0] = true;
    await seed(stateWith(active));
    await renderPlayer();

    await fireEvent.press(screen.getByTestId('player-skip'));

    const state = stateStore.getState();
    expect(state.active).toBeNull();
    expect(state.history).toHaveLength(1);
    expect(state.history[0]).toMatchObject({
      session: 'A',
      setsDone: 1,
      setsTotal: 22,
      exercisesDone: 0,
      exercisesTotal: 7,
      skipped: 7,
    });
    expect(screen.getByTestId('completion-heading')).toBeOnTheScreen();
  });

  it('abandonne proprement quand tous les exercices sont passés sans série validée', async () => {
    await seed(stateWith(makeActive('A')));
    const { onClose } = await renderPlayer();

    for (let index = 0; index < PROGRAM.A.exercises.length; index += 1) {
      await fireEvent.press(screen.getByTestId('player-skip'));
      if (index < PROGRAM.A.exercises.length - 1) {
        expect(stateStore.getState().active?.currentIndex).toBe(index + 1);
        await advance(350);
      }
    }

    const state = stateStore.getState();
    expect(state.active).toBeNull();
    expect(state.history).toHaveLength(0);
    expect(state.selectedSession).toBe('A');
    expect(state.schemaVersion).toBe(SCHEMA_VERSION);
    expect(onClose).toHaveBeenCalled();

    await render(
      <ThemeProvider>
        <SeancesScreen />
      </ThemeProvider>
    );
    expect(screen.getByText('Séance abandonnée')).toBeOnTheScreen();
  });
});
