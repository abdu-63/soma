import { AppState as RNAppState } from 'react-native';

import { defaultAppState } from '@/domain';
import type { AppState, ReminderSettings } from '@/domain';
import {
  REMINDER_CALENDAR_STORAGE_KEY,
  getReminderCalendarStatus,
  loadReminderCalendarRecord,
  reminderRuntimeInputKey,
  resetReminderCalendarStatus,
  resetReminderReplanStatus,
  setReminderCalendarEnabled,
  startReminderRuntime,
  waitForReminderCalendarReplans,
  waitForReminderReplans,
} from '@/reminders';
import { stateStore } from '@/storage';

import { createFakeReminderCalendarGateway } from '../../test-utils/calendar';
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

function stateWith(
  remindersSettings: ReminderSettings,
  overrides: Partial<AppState> = {}
): AppState {
  return { ...defaultAppState(), reminders: remindersSettings, ...overrides };
}

describe('runtime des rappels — replanification du calendrier (P3.3)', () => {
  let appStateListener: ((next: string) => void) | null = null;

  beforeEach(async () => {
    resetReminderCalendarStatus();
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
    await waitForReminderCalendarReplans();
    jest.restoreAllMocks();
  });

  it('replanifie le calendrier sur changement des jours/heure et à la désactivation des rappels', async () => {
    const calendar = createFakeReminderCalendarGateway();
    const storage = createMemoryStorage();
    const notifications = createFakeReminderGateway();
    const initial = stateWith(reminders({ days: [0] }));
    stateStore.setState(initial);
    await setReminderCalendarEnabled(true, {
      state: initial,
      now: NOW,
      storage,
      gateway: calendar.gateway,
    });
    expect(calendar.events.size).toBe(8);
    expect(storage.values.get(REMINDER_CALENDAR_STORAGE_KEY)).toBeDefined();
    calendar.mocks.createEvent.mockClear();
    calendar.mocks.deleteEvent.mockClear();

    const runtime = startReminderRuntime({
      storage,
      gateway: notifications.gateway,
      calendarGateway: calendar.gateway,
      now: () => NOW,
      deviceTimeZone: () => 'Europe/Paris',
    });
    await runtime.flush();
    await waitForReminderCalendarReplans();
    expect(notifications.mocks.schedule).toHaveBeenCalledTimes(8);
    expect(calendar.mocks.createEvent).not.toHaveBeenCalled();
    expect(calendar.mocks.deleteEvent).not.toHaveBeenCalled();

    const oldIds = Array.from(calendar.events.keys());
    stateStore.setState((current) => ({
      ...current,
      reminders: reminders({ days: [1], time: '07:15' }),
    }));
    await runtime.flush();
    await waitForReminderCalendarReplans();
    expect(calendar.mocks.deleteEvent).toHaveBeenCalledTimes(8);
    expect(calendar.mocks.createEvent).toHaveBeenCalledTimes(8);
    oldIds.forEach((id) => expect(calendar.events.has(id)).toBe(false));
    expect(calendar.events.size).toBe(8);
    const newRecord = await loadReminderCalendarRecord(storage);
    expect(newRecord.eventIds).toHaveLength(8);
    expect(newRecord.eventIds.some((id) => oldIds.includes(id))).toBe(false);

    calendar.mocks.createEvent.mockClear();
    calendar.mocks.deleteEvent.mockClear();
    stateStore.setState((current) => ({
      ...current,
      reminders: reminders({ days: [1], time: '07:15', enabled: false }),
    }));
    await runtime.flush();
    await waitForReminderCalendarReplans();
    expect(calendar.mocks.deleteEvent).toHaveBeenCalledTimes(8);
    expect(calendar.mocks.createEvent).not.toHaveBeenCalled();
    expect(calendar.events.size).toBe(0);
    expect(getReminderCalendarStatus()).toMatchObject({ enabled: true, state: 'disabled' });
    runtime.dispose();
  });

  it('replanifie le calendrier au retour au premier plan quand le fuseau change', async () => {
    const calendar = createFakeReminderCalendarGateway();
    const storage = createMemoryStorage();
    const notifications = createFakeReminderGateway();
    let deviceTimeZone = 'Europe/Paris';
    const initial = stateWith(reminders({ days: [0], timezone: null }));
    stateStore.setState(initial);
    await setReminderCalendarEnabled(true, {
      state: initial,
      now: NOW,
      storage,
      gateway: calendar.gateway,
    });
    const runtime = startReminderRuntime({
      storage,
      gateway: notifications.gateway,
      calendarGateway: calendar.gateway,
      now: () => NOW,
      deviceTimeZone: () => deviceTimeZone,
    });
    await runtime.flush();
    await waitForReminderCalendarReplans();
    expect(calendar.events.size).toBe(8);
    const firstStart = Array.from(calendar.events.values())
      .map((entry) => entry.event.startDate)
      .sort((a, b) => a - b)[0];
    expect(firstStart).toBe(Date.UTC(2027, 0, 4, 17, 30));
    calendar.mocks.createEvent.mockClear();
    calendar.mocks.deleteEvent.mockClear();

    deviceTimeZone = 'Asia/Tokyo';
    appStateListener?.('active');
    await runtime.flush();
    await waitForReminderCalendarReplans();
    expect(calendar.mocks.deleteEvent).toHaveBeenCalledTimes(8);
    expect(calendar.mocks.createEvent).toHaveBeenCalledTimes(8);
    const shiftedStart = Array.from(calendar.events.values())
      .map((entry) => entry.event.startDate)
      .sort((a, b) => a - b)[0];
    expect(shiftedStart).toBe(Date.UTC(2027, 0, 4, 9, 30));
    runtime.dispose();
  });

  it('replanifie le calendrier quand des réglages rappels arrivent d’une synchronisation', async () => {
    const calendar = createFakeReminderCalendarGateway();
    const storage = createMemoryStorage();
    const notifications = createFakeReminderGateway();
    const initial = stateWith(reminders({ days: [0], time: '18:30' }));
    stateStore.setState(initial);
    await setReminderCalendarEnabled(true, {
      state: initial,
      now: NOW,
      storage,
      gateway: calendar.gateway,
    });
    const runtime = startReminderRuntime({
      storage,
      gateway: notifications.gateway,
      calendarGateway: calendar.gateway,
      now: () => NOW,
      deviceTimeZone: () => 'Europe/Paris',
    });
    await runtime.flush();
    calendar.mocks.createEvent.mockClear();
    calendar.mocks.deleteEvent.mockClear();

    // Ce que produit le moteur de synchro après un pull `user_settings`.
    stateStore.setState((current) => ({
      ...current,
      reminders: reminders({ days: [2], time: '19:00', timezone: 'Europe/Paris' }),
    }));
    await runtime.flush();
    await waitForReminderCalendarReplans();
    expect(calendar.mocks.deleteEvent).toHaveBeenCalledTimes(8);
    expect(calendar.mocks.createEvent).toHaveBeenCalledTimes(8);
    const firstStart = Array.from(calendar.events.values())
      .map((entry) => entry.event.startDate)
      .sort((a, b) => a - b)[0];
    expect(firstStart).toBe(Date.UTC(2027, 0, 6, 18, 0)); // mercredi 19:00 Paris
    expect((await loadReminderCalendarRecord(storage)).eventIds).toHaveLength(8);
    runtime.dispose();
  });

  it('inclut le calendrier dans l’empreinte runtime (replanification déclenchée)', () => {
    const state = stateWith(reminders());
    expect(reminderRuntimeInputKey(state, true)).not.toBe(reminderRuntimeInputKey(state, false));
    expect(reminderRuntimeInputKey(stateWith(reminders({ days: [1] })), true)).not.toBe(
      reminderRuntimeInputKey(state, true)
    );
    expect(reminderRuntimeInputKey(stateWith(reminders({ time: '07:00' })), true)).not.toBe(
      reminderRuntimeInputKey(state, true)
    );
    expect(
      reminderRuntimeInputKey(stateWith(reminders({ timezone: 'Asia/Tokyo' })), true)
    ).not.toBe(reminderRuntimeInputKey(state, true));
  });

  it('n’altère pas les notifications si le calendrier échoue', async () => {
    const calendar = createFakeReminderCalendarGateway();
    const storage = createMemoryStorage();
    const notifications = createFakeReminderGateway();
    const initial = stateWith(reminders({ days: [0] }));
    stateStore.setState(initial);
    await setReminderCalendarEnabled(true, {
      state: initial,
      now: NOW,
      storage,
      gateway: calendar.gateway,
    });
    calendar.mocks.createEvent.mockRejectedValue(new Error('calendrier indisponible'));
    const runtime = startReminderRuntime({
      storage,
      gateway: notifications.gateway,
      calendarGateway: calendar.gateway,
      now: () => NOW,
      deviceTimeZone: () => 'Europe/Paris',
    });
    await runtime.flush();
    await waitForReminderCalendarReplans();
    notifications.mocks.schedule.mockClear();
    stateStore.setState((current) => ({
      ...current,
      reminders: reminders({ days: [1], time: '07:15' }),
    }));
    await runtime.flush();
    await waitForReminderCalendarReplans();
    expect(notifications.mocks.schedule).toHaveBeenCalledTimes(8);
    expect(getReminderCalendarStatus().state).toBe('scheduling');
    expect(stateStore.getState().reminders.days).toEqual([1]);
    runtime.dispose();
  });
});
