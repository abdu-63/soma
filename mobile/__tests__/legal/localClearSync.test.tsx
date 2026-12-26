import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { AuthService } from '@/auth';
import { CONSENT_STORAGE_KEY, loadLocalConsentRecord, parseLocalConsentRecords } from '@/legal';
import { defaultAppState, type AppState, type CustomProgram, type WorkoutLog } from '@/domain';
import { hideToast } from '@/player/notices';
import { ProgresScreen } from '@/screens';
import { stateStore } from '@/storage';
import { SyncEngine, loadSyncUserState } from '@/sync';
import { ThemeProvider } from '@/theme';

import { createFakeAuthClient, makeSession } from '../../test-utils/auth';
import { createMemoryStorage } from '../../test-utils/cloud';
import { consentStorageValue, makeConsentRecord } from '../../test-utils/legal';
import { createFakeSyncServer } from '../../test-utils/sync';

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

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

async function settle(engine: SyncEngine): Promise<void> {
  for (let index = 0; index < 80; index += 1) {
    await tick();
    const snapshot = engine.getSnapshot();
    if (snapshot.userId && snapshot.status !== 'syncing') {
      await tick();
      return;
    }
  }
}

const program: CustomProgram = {
  id: 'prog-local',
  name: 'Programme local',
  sessions: [
    {
      id: 'session-1',
      name: 'Séance A',
      exercises: [{ id: 'ex-1', exerciseId: 'squat', sets: 4, reps: '8', rest: 120 }],
    },
  ],
  createdAt: 100,
  updatedAt: 200,
};

const log: WorkoutLog = {
  id: 's1000',
  programId: 'full-body-maison',
  programName: 'Full body maison',
  session: 'A',
  sessionName: 'Séance A',
  startedAt: 1_000_000,
  finishedAt: 1_900_000,
  durationSec: 900,
  setsDone: 12,
  setsTotal: 14,
  exercisesDone: 4,
  exercisesTotal: 5,
  skipped: 1,
};

function stateWithData(): AppState {
  return {
    ...defaultAppState(),
    settings: { theme: 'light', sound: false },
    programs: [program],
    history: [log],
  };
}

describe('Effacer mes données — effacement réellement local sans tombstones', () => {
  afterEach(() => {
    hideToast();
  });

  it('connecté : aucune opération de synchro/suppression poussée, données du compte conservées et restaurables', async () => {
    stateStore.setState(defaultAppState());
    await stateStore.flush();
    const storage = createMemoryStorage({
      [CONSENT_STORAGE_KEY]: consentStorageValue(makeConsentRecord()),
    });
    const server = createFakeSyncServer({ userId: 'user-1' });
    server.seedSettings('user-1', { theme: 'light', sound: false });
    server.seedProgram('user-1', {
      client_key: program.id,
      name: program.name,
      sessions: program.sessions.map((session) => ({
        client_key: session.id,
        name: session.name,
        exercises: session.exercises.map((exercise) => ({
          client_key: exercise.id,
          exercise_id: exercise.exerciseId,
          sets: exercise.sets,
          reps: exercise.reps,
          rest: exercise.rest,
        })),
      })),
    });
    server.seedLog('user-1', {
      client_key: log.id,
      program_id: log.programId,
      program_name: log.programName,
      session: log.session,
      session_name: log.sessionName,
      started_at: new Date(log.startedAt).toISOString(),
      finished_at: new Date(log.finishedAt).toISOString(),
      duration_sec: log.durationSec,
      sets_done: log.setsDone,
      sets_total: log.setsTotal,
      exercises_done: log.exercisesDone,
      exercises_total: log.exercisesTotal,
      skipped: log.skipped,
    });
    const fakeAuth = createFakeAuthClient(makeSession('alice@example.fr'));
    const auth = new AuthService(fakeAuth.client);
    await auth.init();
    const engine = new SyncEngine({
      client: server.client,
      storage,
      auth,
      debounceMs: 60_000,
    });

    try {
      engine.start();
      await settle(engine);
      await waitFor(() => {
        expect(stateStore.getState().programs).toHaveLength(1);
        expect(stateStore.getState().history).toHaveLength(1);
      });
      const updateProgramCalls = server.mocks.updateProgram.mock.calls.length;
      const updateLogCalls = server.mocks.updateWorkoutLog.mock.calls.length;
      const pullCalls = server.mocks.pullPrograms.mock.calls.length;
      const pushCalls = server.mocks.pushUserSettings.mock.calls.length;

      const view = await render(
        <ThemeProvider initialPreference="dark">
          <ProgresScreen auth={auth} sync={engine} />
        </ThemeProvider>
      );

      await fireEvent.press(screen.getByTestId('clear-data-button'));
      expect(screen.getByText('Effacer les données de cet appareil ?')).toBeOnTheScreen();
      expect(
        screen.getByText(/Les données de ton compte \(si connecté\) ne sont pas supprimées/)
      ).toBeOnTheScreen();
      await fireEvent.press(screen.getByTestId('confirm-dialog-confirm'));

      await waitFor(() => {
        expect(stateStore.getState()).toEqual({
          ...defaultAppState(),
          settings: { theme: 'light', sound: false },
        });
      });
      expect(screen.getByText('Données de l’appareil effacées')).toBeOnTheScreen();
      for (let index = 0; index < 8; index += 1) await tick();

      // Aucune suppression/tombstone ni push réseau déclenché par l'effacement.
      expect(server.mocks.updateProgram).toHaveBeenCalledTimes(updateProgramCalls);
      expect(server.mocks.updateWorkoutLog).toHaveBeenCalledTimes(updateLogCalls);
      expect(server.mocks.pullPrograms).toHaveBeenCalledTimes(pullCalls);
      expect(server.mocks.pushUserSettings).toHaveBeenCalledTimes(pushCalls);
      expect(server.state.programs[0]?.deleted_at).toBeNull();
      expect(server.state.logs[0]?.deleted_at).toBeNull();

      const syncState = await loadSyncUserState('user-1', storage);
      expect(syncState?.outbox).toEqual([]);
      expect(syncState?.lastPulledAt).toBeNull();
      expect(syncState?.snapshot.programs).toEqual({});
      expect(syncState?.snapshot.logs).toEqual({});

      // Preuve locale de consentement et réglages conservés.
      expect(
        parseLocalConsentRecords(storage.values.get(CONSENT_STORAGE_KEY) ?? '')['user-1']
      ).toMatchObject({ status: 'granted' });
      expect(await loadLocalConsentRecord('user-1', storage)).not.toBeNull();
      expect(stateStore.getState().settings).toEqual({ theme: 'light', sound: false });

      // Le prochain pull complet restitue les données du compte.
      const restored = await engine.syncNow();
      expect(restored).toMatchObject({ ok: true });
      await waitFor(() => {
        expect(stateStore.getState().programs).toHaveLength(1);
        expect(stateStore.getState().history).toHaveLength(1);
      });
      expect(stateStore.getState().programs[0]?.id).toBe('prog-local');
      expect(stateStore.getState().history[0]?.id).toBe('s1000');
      expect(server.state.programs[0]?.deleted_at).toBeNull();
      expect(server.state.logs[0]?.deleted_at).toBeNull();
      view.unmount();
    } finally {
      engine.dispose();
      await stateStore.flush();
    }
  });

  it('le moteur sans compte efface aussi sans appel serveur', async () => {
    stateStore.setState(stateWithData());
    await stateStore.flush();
    const engine = new SyncEngine({ client: null, storage: createMemoryStorage() });
    await engine.runLocalOnlyReset(async () => {
      stateStore.setState(defaultAppState());
      await stateStore.flush();
    });
    expect(stateStore.getState()).toEqual(defaultAppState());
    engine.dispose();
  });
});
