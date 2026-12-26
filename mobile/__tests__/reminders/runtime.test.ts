import { AppState as RNAppState } from 'react-native';

import { defaultAppState } from '@/domain';
import type { ReminderSettings, WorkoutTarget } from '@/domain';
import {
  REMINDER_SCHEDULE_STORAGE_KEY,
  loadReminderSchedule,
  resetReminderReplanStatus,
  startReminderRuntime,
  waitForReminderReplans,
} from '@/reminders';
import { stateStore } from '@/storage';

import { createMemoryStorage } from '../../test-utils/cloud';
import { createFakeReminderGateway } from '../../test-utils/reminders';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
  },
}));

const NOW = Date.UTC(2027, 0, 4, 9, 0, 0); // lundi 10:00 à Paris

function reminders(overrides: Partial<ReminderSettings> = {}): ReminderSettings {
  return {
    enabled: true,
    days: [0, 2, 4],
    time: '18:30',
    timezone: 'Europe/Paris',
    programId: null,
    sessionId: null,
    ...overrides,
  };
}

function scheduledDates(gateway: ReturnType<typeof createFakeReminderGateway>): number[] {
  return gateway.mocks.schedule.mock.calls
    .map(([input]: [{ date: number }]) => input.date)
    .sort((a, b) => a - b);
}

describe('runtime des rappels (P3.2)', () => {
  let appStateListener: ((next: string) => void) | null = null;

  beforeEach(async () => {
    resetReminderReplanStatus();
    stateStore.setState(defaultAppState());
    await stateStore.flush();
    appStateListener = null;
    jest.spyOn(RNAppState, 'addEventListener').mockImplementation((_type, handler) => {
      appStateListener = handler as unknown as (next: string) => void;
      return { remove: jest.fn() } as unknown as ReturnType<typeof RNAppState.addEventListener>;
    });
  });

  afterEach(async () => {
    await waitForReminderReplans();
    jest.restoreAllMocks();
  });

  it('replanifie au changement des jours/heure et annule tout à la désactivation', async () => {
    const gateway = createFakeReminderGateway();
    const storage = createMemoryStorage();
    let now = NOW;
    const runtime = startReminderRuntime({
      storage,
      gateway: gateway.gateway,
      now: () => now,
      deviceTimeZone: () => 'Europe/Paris',
    });
    await runtime.flush();
    expect(gateway.mocks.schedule).not.toHaveBeenCalled();

    stateStore.setState((current) => ({
      ...current,
      reminders: reminders(),
    }));
    await runtime.flush();
    expect(gateway.mocks.schedule).toHaveBeenCalledTimes(24);
    const firstIds = (await loadReminderSchedule(storage)).ids;
    expect(firstIds).toHaveLength(24);

    gateway.mocks.schedule.mockClear();
    gateway.mocks.cancel.mockClear();
    now = Date.UTC(2027, 0, 5, 9, 0, 0);
    stateStore.setState((current) => ({
      ...current,
      reminders: reminders({ days: [1], time: '07:15' }),
    }));
    await runtime.flush();
    expect(gateway.mocks.cancel).toHaveBeenCalledTimes(24);
    expect(gateway.mocks.schedule).toHaveBeenCalledTimes(8);
    const secondIds = (await loadReminderSchedule(storage)).ids;
    expect(secondIds).toHaveLength(8);
    expect(secondIds).not.toEqual(firstIds);

    gateway.mocks.schedule.mockClear();
    gateway.mocks.cancel.mockClear();
    stateStore.setState((current) => ({
      ...current,
      reminders: reminders({ enabled: false }),
    }));
    await runtime.flush();
    expect(gateway.mocks.cancel).toHaveBeenCalledTimes(8);
    expect(gateway.mocks.schedule).not.toHaveBeenCalled();
    expect((await loadReminderSchedule(storage)).ids).toEqual([]);
    runtime.dispose();
  });

  it('replanifie au retour au premier plan quand le fuseau change', async () => {
    const gateway = createFakeReminderGateway();
    const storage = createMemoryStorage();
    let deviceTimeZone = 'Europe/Paris';
    const runtime = startReminderRuntime({
      storage,
      gateway: gateway.gateway,
      now: () => NOW,
      deviceTimeZone: () => deviceTimeZone,
    });
    stateStore.setState((current) => ({
      ...current,
      reminders: reminders({ days: [0], timezone: null }),
    }));
    await runtime.flush();
    expect(gateway.mocks.schedule).toHaveBeenCalledTimes(8);
    expect(scheduledDates(gateway)[0]).toBe(Date.UTC(2027, 0, 4, 17, 30)); // 18:30 Paris

    gateway.mocks.schedule.mockClear();
    gateway.mocks.cancel.mockClear();
    deviceTimeZone = 'Asia/Tokyo';
    appStateListener?.('active');
    await runtime.flush();
    expect(gateway.mocks.cancel).toHaveBeenCalledTimes(8);
    expect(gateway.mocks.schedule).toHaveBeenCalledTimes(8);
    expect(scheduledDates(gateway)[0]).toBe(Date.UTC(2027, 0, 4, 9, 30)); // 18:30 Tokyo
    runtime.dispose();
  });

  it('replanifie au retour au premier plan après le passage à l’heure d’été', async () => {
    const gateway = createFakeReminderGateway();
    const storage = createMemoryStorage();
    let now = Date.UTC(2027, 2, 20, 9, 0, 0); // samedi 20 mars 2027
    const runtime = startReminderRuntime({
      storage,
      gateway: gateway.gateway,
      now: () => now,
      deviceTimeZone: () => 'Europe/Paris',
    });
    stateStore.setState((current) => ({
      ...current,
      reminders: reminders({ days: [6], timezone: 'Europe/Paris' }),
    }));
    await runtime.flush();
    expect(scheduledDates(gateway)).toEqual([
      Date.UTC(2027, 2, 21, 17, 30), // dimanche 18:30 CET
      Date.UTC(2027, 2, 28, 16, 30), // dimanche 18:30 CEST
      Date.UTC(2027, 3, 4, 16, 30),
      Date.UTC(2027, 3, 11, 16, 30),
      Date.UTC(2027, 3, 18, 16, 30),
      Date.UTC(2027, 3, 25, 16, 30),
      Date.UTC(2027, 4, 2, 16, 30),
      Date.UTC(2027, 4, 9, 16, 30),
    ]);

    gateway.mocks.schedule.mockClear();
    gateway.mocks.cancel.mockClear();
    now = Date.UTC(2027, 2, 27, 9, 0, 0); // samedi après le changement d'heure
    appStateListener?.('active');
    await runtime.flush();
    expect(gateway.mocks.cancel).toHaveBeenCalled();
    const dates = scheduledDates(gateway);
    expect(dates[0]).toBe(Date.UTC(2027, 2, 28, 16, 30));
    runtime.dispose();
  });

  it('replanifie quand le repos/les exercices d’une séance changent (corps ~X min)', async () => {
    const gateway = createFakeReminderGateway();
    const storage = createMemoryStorage();
    const customProgram = {
      id: 'prog-1',
      name: 'Maison',
      sessions: [
        {
          id: 'session-1',
          name: 'Haut',
          exercises: [{ id: 'ex-1', exerciseId: 'pompes', sets: 3, reps: '10', rest: 60 }],
        },
      ],
      createdAt: 1,
      updatedAt: 1,
    };
    stateStore.setState((current) => ({
      ...current,
      programs: [customProgram],
      reminders: reminders({
        days: [0],
        programId: 'prog-1',
        sessionId: 'session-1',
      }),
    }));
    const runtime = startReminderRuntime({
      storage,
      gateway: gateway.gateway,
      now: () => NOW,
      deviceTimeZone: () => 'Europe/Paris',
    });
    await runtime.flush();
    expect(gateway.mocks.schedule).toHaveBeenCalledTimes(8);
    const firstBody = (gateway.mocks.schedule.mock.calls[0]?.[0] as { content: { body: string } })
      .content.body;
    expect(firstBody).toContain('~5 min');

    gateway.mocks.schedule.mockClear();
    gateway.mocks.cancel.mockClear();
    stateStore.setState((current) => ({
      ...current,
      programs: [
        {
          ...customProgram,
          sessions: [
            {
              ...customProgram.sessions[0]!,
              exercises: [{ id: 'ex-1', exerciseId: 'pompes', sets: 3, reps: '10', rest: 180 }],
            },
          ],
        },
      ],
    }));
    await runtime.flush();
    expect(gateway.mocks.cancel).toHaveBeenCalledTimes(8);
    expect(gateway.mocks.schedule).toHaveBeenCalledTimes(8);
    const updatedBody = (gateway.mocks.schedule.mock.calls[0]?.[0] as { content: { body: string } })
      .content.body;
    expect(updatedBody).toContain('~11 min');
    runtime.dispose();
  });

  it('replanifie quand des réglages rappels arrivent d’une synchronisation distante', async () => {
    const gateway = createFakeReminderGateway();
    const storage = createMemoryStorage();
    const runtime = startReminderRuntime({
      storage,
      gateway: gateway.gateway,
      now: () => NOW,
      deviceTimeZone: () => 'Europe/Paris',
    });
    await runtime.flush();
    expect(gateway.mocks.schedule).not.toHaveBeenCalled();

    // Ce que produit le moteur de synchro après un pull `user_settings`.
    stateStore.setState((current) => ({
      ...current,
      reminders: reminders({ days: [2], time: '19:00', timezone: 'Europe/Paris' }),
    }));
    await runtime.flush();
    expect(gateway.mocks.schedule).toHaveBeenCalledTimes(8);
    expect(scheduledDates(gateway)[0]).toBe(Date.UTC(2027, 0, 6, 18, 0)); // mercredi 19:00 Paris
    runtime.dispose();
  });

  it('ouvre la séance proposée au tap sur une notification (deep link + sélection)', async () => {
    const gateway = createFakeReminderGateway();
    const storage = createMemoryStorage();
    const openSpy = jest.fn((_target: WorkoutTarget) => undefined);
    gateway.setLastResponse(null);
    const runtime = startReminderRuntime({
      storage,
      gateway: gateway.gateway,
      now: () => NOW,
      deviceTimeZone: () => 'Europe/Paris',
      onOpenSession: openSpy,
    });
    await runtime.flush();
    await waitForReminderReplans();

    gateway.triggerResponse({
      kind: 'soma-reminder',
      url: 'soma://player?programId=full-body-maison&session=B',
      programId: 'full-body-maison',
      sessionId: 'B',
    });
    expect(openSpy).toHaveBeenCalledWith({
      programId: 'full-body-maison',
      sessionId: 'B',
    });
    expect(stateStore.getState().selectedSession).toBe('B');
    runtime.dispose();
  });

  it('ignore le tap d’une notification pendant une séance active (aucune navigation/sélection)', async () => {
    const gateway = createFakeReminderGateway();
    const storage = createMemoryStorage();
    const openSpy = jest.fn((_target: WorkoutTarget) => undefined);
    gateway.setLastResponse(null);
    const activeState = {
      ...defaultAppState(),
      active: {
        programId: 'full-body-maison',
        programName: 'Full body maison',
        session: 'A',
        sessionName: 'Séance A',
        exercises: [],
        startedAt: 1,
        currentIndex: 0,
        done: [],
        skipped: [],
        rest: null,
        hold: null,
      },
    };
    stateStore.setState(activeState);
    const runtime = startReminderRuntime({
      storage,
      gateway: gateway.gateway,
      now: () => NOW,
      deviceTimeZone: () => 'Europe/Paris',
      onOpenSession: openSpy,
    });
    await runtime.flush();
    await waitForReminderReplans();

    gateway.triggerResponse({
      kind: 'soma-reminder',
      url: 'soma://player?programId=full-body-maison&session=B',
      programId: 'full-body-maison',
      sessionId: 'B',
    });
    expect(openSpy).not.toHaveBeenCalled();
    expect(stateStore.getState().selectedSession).toBe('A');
    expect(stateStore.getState().active?.session).toBe('A');
    runtime.dispose();
  });

  it('gère la réponse de notification reçue au démarrage à froid puis la consomme', async () => {
    const gateway = createFakeReminderGateway();
    const storage = createMemoryStorage();
    const openSpy = jest.fn((_target: WorkoutTarget) => undefined);
    gateway.setLastResponse({
      notification: {
        date: 0,
        request: {
          identifier: 'soma-reminder-test',
          content: {
            title: 't',
            body: 'b',
            data: {
              kind: 'soma-reminder',
              programId: 'full-body-maison',
              sessionId: 'A',
            },
          },
          trigger: null,
        },
      },
      actionIdentifier: 'expo.modules.notifications.actions.DEFAULT',
    } as never);
    const runtime = startReminderRuntime({
      storage,
      gateway: gateway.gateway,
      now: () => NOW,
      deviceTimeZone: () => 'Europe/Paris',
      onOpenSession: openSpy,
    });
    expect(openSpy).toHaveBeenCalledWith({ programId: 'full-body-maison', sessionId: 'A' });
    expect(gateway.mocks.clearLastResponse).toHaveBeenCalledTimes(1);
    expect(stateStore.getState().selectedSession).toBe('A');
    await runtime.flush();
    runtime.dispose();
  });

  it('persiste les identifiants dans soma.reminders.v1 et arrête de réagir après dispose', async () => {
    const gateway = createFakeReminderGateway();
    const storage = createMemoryStorage();
    let now = NOW;
    const runtime = startReminderRuntime({
      storage,
      gateway: gateway.gateway,
      now: () => now,
      deviceTimeZone: () => 'Europe/Paris',
    });
    stateStore.setState((current) => ({ ...current, reminders: reminders() }));
    await runtime.flush();
    const raw = storage.values.get(REMINDER_SCHEDULE_STORAGE_KEY);
    expect(raw).toBeDefined();
    expect(JSON.parse(raw as string).ids).toHaveLength(24);
    runtime.dispose();
    gateway.mocks.schedule.mockClear();
    gateway.mocks.cancel.mockClear();
    now = Date.UTC(2027, 1, 1, 9, 0, 0);
    stateStore.setState((current) => ({
      ...current,
      reminders: reminders({ days: [5], time: '12:00' }),
    }));
    appStateListener?.('active');
    await runtime.flush();
    expect(gateway.mocks.schedule).not.toHaveBeenCalled();
    expect(gateway.mocks.cancel).not.toHaveBeenCalled();
  });
});
