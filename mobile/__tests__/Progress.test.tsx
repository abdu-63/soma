import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo, AppState as RuntimeAppState } from 'react-native';

import { PRESET_PROGRAM_ID, PRESET_PROGRAM_NAME, defaultAppState } from '@/domain';
import type { AppState, WorkoutLog } from '@/domain';
import { useScreenAwake } from '@/feedback';
import { hideToast } from '@/player/notices';
import { ProgresScreen } from '@/screens';
import { stateRepository, stateStore } from '@/storage';
import { ThemeProvider, useTheme } from '@/theme';
import { AppText } from '@/ui';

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

function makeLog(index: number, overrides: Partial<WorkoutLog> = {}): WorkoutLog {
  const now = Date.now();
  const session = index % 2 === 0 ? 'A' : 'B';
  return {
    id: `log-${index}`,
    programId: PRESET_PROGRAM_ID,
    programName: PRESET_PROGRAM_NAME,
    session,
    sessionName: `Séance ${session}`,
    startedAt: now - index * 1000 - 600_000,
    finishedAt: now - index * 1000,
    durationSec: 600,
    setsDone: 30,
    setsTotal: 32,
    exercisesDone: 10,
    exercisesTotal: 10,
    skipped: 1,
    ...overrides,
  };
}

function stateWithHistory(history: WorkoutLog[]): AppState {
  return { ...defaultAppState(), history };
}

function ThemeProbe() {
  const { preference, scheme } = useTheme();
  return (
    <>
      <AppText testID="probe-preference">{preference}</AppText>
      <AppText testID="probe-scheme">{scheme}</AppText>
    </>
  );
}

function ScreenAwakeController() {
  useScreenAwake();
  return null;
}

async function renderProgress(withProbe = false) {
  return render(
    <ThemeProvider>
      <ScreenAwakeController />
      {withProbe ? <ThemeProbe /> : null}
      <ProgresScreen />
    </ThemeProvider>
  );
}

describe('ProgresScreen', () => {
  beforeEach(async () => {
    hideToast();
    RuntimeAppState.currentState = 'active';
    stateStore.setState(defaultAppState());
    await stateStore.flush();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('affiche l’état vide, les statistiques à zéro et les repères', async () => {
    await renderProgress();

    expect(screen.getByText('Aucune séance pour l’instant')).toBeOnTheScreen();
    expect(screen.getByTestId('stat-sessions')).toBeOnTheScreen();
    expect(screen.getByLabelText('Séances : 0')).toBeOnTheScreen();
    expect(screen.getByLabelText('Séries : 0')).toBeOnTheScreen();
    expect(screen.getByLabelText('Temps : 0 min')).toBeOnTheScreen();
    expect(screen.queryByTestId('stat-regularity')).toBeNull();
    expect(screen.getByText('On commence ?')).toBeOnTheScreen();
    expect(screen.queryByTestId('clear-data-button')).toBeNull();
    expect(screen.getByText('Écran allumé')).toBeOnTheScreen();
    await waitFor(() =>
      expect(screen.getByTestId('screen-awake-status')).toHaveTextContent(
        'Actif tant que l’app est ouverte'
      )
    );
  });

  it('affiche la semaine, les statistiques globales et les 8 dernières séances', async () => {
    const history = Array.from({ length: 10 }, (_, index) => makeLog(index));
    stateStore.setState(stateWithHistory(history));
    await stateStore.flush();

    await renderProgress();

    expect(screen.getByTestId('week-count')).toHaveTextContent('10 / 3 séances');
    expect(screen.getByText('Semaine bouclée.')).toBeOnTheScreen();
    expect(screen.getByLabelText('Séances : 10')).toBeOnTheScreen();
    expect(screen.getByLabelText('Séries : 300')).toBeOnTheScreen();
    expect(screen.getByLabelText('Temps : 1 h 40')).toBeOnTheScreen();
    expect(screen.queryByText('Régularité')).toBeNull();
    expect(screen.getByText('10 séances')).toBeOnTheScreen();
    expect(screen.getAllByTestId(/^history-row-/)).toHaveLength(8);
    expect(screen.getAllByText(/Aujourd’hui · Séance [AB]/)).toHaveLength(8);
    expect(screen.getAllByText('10 min')).toHaveLength(8);
    expect(screen.getByTestId('tips-list')).toBeOnTheScreen();
    expect(screen.getByText('Repères de progression')).toBeOnTheScreen();
    expect(screen.getByTestId('clear-data-button')).toBeOnTheScreen();
  });

  it('bascule le thème depuis les réglages et met à jour le stateStore', async () => {
    await renderProgress(true);

    expect(screen.getByTestId('probe-preference')).toHaveTextContent('dark');

    await fireEvent.press(screen.getByRole('radio', { name: 'Sombre' }));

    expect(stateStore.getState().settings.theme).toBe('dark');
    expect(screen.getByTestId('probe-preference')).toHaveTextContent('dark');
    expect(screen.getByTestId('probe-scheme')).toHaveTextContent('dark');

    await fireEvent.press(screen.getByRole('radio', { name: 'Clair' }));

    expect(stateStore.getState().settings.theme).toBe('light');
    expect(screen.getByTestId('probe-preference')).toHaveTextContent('light');
    expect(screen.getByTestId('probe-scheme')).toHaveTextContent('light');
  });

  it('bascule le son en fin de repos dans le stateStore', async () => {
    await renderProgress();

    const soundSwitch = screen.getByRole('switch', { name: 'Son en fin de repos' });
    expect(soundSwitch.props.accessibilityState).toEqual({ checked: true, disabled: false });

    await fireEvent.press(soundSwitch);

    expect(stateStore.getState().settings.sound).toBe(false);
    expect(
      screen.getByRole('switch', { name: 'Son en fin de repos' }).props.accessibilityState
    ).toEqual({ checked: false, disabled: false });
  });

  it('demande confirmation puis efface le dépôt en conservant le thème et le son', async () => {
    stateStore.setState(stateWithHistory([makeLog(0)]));
    await stateStore.flush();
    const clearSpy = jest.spyOn(stateRepository, 'clear');

    await renderProgress(true);

    await fireEvent.press(screen.getByRole('radio', { name: 'Sombre' }));
    await fireEvent.press(screen.getByRole('switch', { name: 'Son en fin de repos' }));
    expect(stateStore.getState().settings).toEqual({ theme: 'dark', sound: false });

    await fireEvent.press(screen.getByTestId('clear-data-button'));

    expect(screen.getByText('Effacer les données de cet appareil ?')).toBeOnTheScreen();
    expect(
      screen.getByText(
        /Efface de cet appareil l’historique des séances, les programmes personnalisés et la séance en cours/
      )
    ).toBeOnTheScreen();
    expect(
      screen.getByText(/Les données de ton compte \(si connecté\) ne sont pas supprimées/)
    ).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('confirm-dialog-cancel'));

    expect(screen.queryByTestId('confirm-dialog')).toBeNull();
    expect(clearSpy).not.toHaveBeenCalled();
    expect(stateStore.getState().history).toHaveLength(1);

    await fireEvent.press(screen.getByTestId('clear-data-button'));
    await fireEvent.press(screen.getByTestId('confirm-dialog-confirm'));

    await waitFor(() => {
      expect(stateStore.getState()).toEqual({
        ...defaultAppState(),
        settings: { theme: 'dark', sound: false },
      });
    });
    expect(clearSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('probe-preference')).toHaveTextContent('dark');
    expect(screen.getByTestId('probe-scheme')).toHaveTextContent('dark');
    await waitFor(() => {
      expect(screen.getByText('Aucune séance pour l’instant')).toBeOnTheScreen();
    });
    expect(screen.getByText('Données de l’appareil effacées')).toBeOnTheScreen();
  });

  it('annonce le toast une seule fois via le service partagé', async () => {
    stateStore.setState(stateWithHistory([makeLog(0)]));
    await stateStore.flush();
    const announceSpy = jest
      .spyOn(AccessibilityInfo, 'announceForAccessibility')
      .mockImplementation(() => undefined);
    announceSpy.mockClear();

    await renderProgress();
    await fireEvent.press(screen.getByTestId('clear-data-button'));
    await fireEvent.press(screen.getByTestId('confirm-dialog-confirm'));

    await waitFor(() => {
      expect(screen.getByText('Données de l’appareil effacées')).toBeOnTheScreen();
    });
    expect(
      announceSpy.mock.calls.filter(([message]) => message === 'Données de l’appareil effacées')
    ).toHaveLength(1);
  });
});
