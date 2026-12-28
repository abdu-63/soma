import { defaultAppState } from '@/domain';
import type { AppState, ReminderSettings } from '@/domain';
import {
  REMINDER_SCHEDULE_STORAGE_KEY,
  getReminderReplanStatus,
  loadReminderSchedule,
  parseReminderScheduleRecord,
  replanReminders,
  resetReminderReplanStatus,
  saveReminderSchedule,
  waitForReminderReplans,
} from '@/reminders';
import type { ScheduleReminderInput } from '@/reminders';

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

function stateWith(remindersSettings: ReminderSettings): AppState {
  return { ...defaultAppState(), reminders: remindersSettings };
}

describe('service de planification des rappels locaux', () => {
  beforeEach(() => {
    resetReminderReplanStatus();
  });

  afterEach(async () => {
    await waitForReminderReplans();
  });

  it('planifie les prochaines occurrences avec bon contenu français, data et identifiants persistés', async () => {
    const gateway = createFakeReminderGateway();
    const storage = createMemoryStorage();
    const state = stateWith(reminders());
    const result = await replanReminders({
      state,
      now: NOW,
      storage,
      gateway: gateway.gateway,
    });

    expect(result).toMatchObject({
      ok: true,
      scheduled: 24,
      cancelled: 0,
      skipped: false,
      timeZone: 'Europe/Paris',
    });
    expect(gateway.mocks.configureHandler).toHaveBeenCalled();
    expect(gateway.mocks.ensureAndroidChannel).toHaveBeenCalled();
    expect(gateway.mocks.getPermissions).toHaveBeenCalled();
    expect(gateway.mocks.schedule).toHaveBeenCalledTimes(24);
    expect(gateway.scheduled.size).toBe(24);

    const scheduled = gateway.mocks.schedule.mock.calls.map(
      ([input]: [ScheduleReminderInput]) => input
    );
    expect(scheduled[0]).toEqual({
      identifier: `soma-reminder-${Date.UTC(2027, 0, 4, 17, 30)}`,
      date: Date.UTC(2027, 0, 4, 17, 30),
      content: {
        title: "C'est l'heure de ta séance Push A",
        body: "« Push / Pull maison » t'attend : 7 exercices · ~40 min. Ouvre Soma pour t'entraîner.",
        data: {
          kind: 'soma-reminder',
          url: 'soma://player?programId=full-body-maison&session=A',
          programId: 'full-body-maison',
          sessionId: 'A',
        },
      },
    });
    expect(scheduled[1]?.date).toBe(Date.UTC(2027, 0, 6, 17, 30));
    expect(scheduled[2]?.date).toBe(Date.UTC(2027, 0, 8, 17, 30));

    const record = await loadReminderSchedule(storage);
    expect(record.version).toBe(1);
    expect(record.ids).toHaveLength(24);
    expect(record.timeZone).toBe('Europe/Paris');
    expect(record.signature).toEqual(result.ok ? result.signature : null);
    const raw = storage.values.get(REMINDER_SCHEDULE_STORAGE_KEY);
    expect(raw).toBeDefined();
    expect(parseReminderScheduleRecord(raw).ids).toEqual(record.ids);
  });

  it('ne replanifie pas quand la signature, le fuseau et les identifiants sont inchangés', async () => {
    const gateway = createFakeReminderGateway();
    const storage = createMemoryStorage();
    const state = stateWith(reminders());
    await replanReminders({ state, now: NOW, storage, gateway: gateway.gateway });
    const firstResult = await replanReminders({
      state,
      now: NOW,
      storage,
      gateway: gateway.gateway,
    });
    expect(firstResult).toMatchObject({ ok: true, scheduled: 0, skipped: true });
    expect(gateway.mocks.schedule).toHaveBeenCalledTimes(24);
    expect(gateway.mocks.cancel).not.toHaveBeenCalled();
  });

  it('refuse de planifier sans permission et annule les anciens identifiants', async () => {
    const gateway = createFakeReminderGateway({
      permission: { status: 'denied', canAskAgain: false },
    });
    const storage = createMemoryStorage({
      [REMINDER_SCHEDULE_STORAGE_KEY]: JSON.stringify({
        version: 1,
        ids: ['old-1', 'old-2'],
        signature: 'ancienne',
        timeZone: 'Europe/Paris',
        updatedAt: 1,
      }),
    });
    gateway.scheduled.set('old-1', {} as ScheduleReminderInput);
    const result = await replanReminders({
      state: stateWith(reminders()),
      now: NOW,
      storage,
      gateway: gateway.gateway,
    });
    expect(result).toMatchObject({ ok: false, reason: 'permission', cancelled: 2 });
    expect(getReminderReplanStatus()).toMatchObject({ state: 'permission' });
    expect(gateway.mocks.schedule).not.toHaveBeenCalled();
    expect(gateway.mocks.cancel).toHaveBeenCalledWith('old-1');
    expect(gateway.mocks.cancel).toHaveBeenCalledWith('old-2');
    expect((await loadReminderSchedule(storage)).ids).toEqual([]);
  });

  it('constate une permission révoquée même quand signature et identifiants sont inchangés', async () => {
    const gateway = createFakeReminderGateway();
    const storage = createMemoryStorage();
    const state = stateWith(reminders());
    await replanReminders({ state, now: NOW, storage, gateway: gateway.gateway });
    expect(gateway.scheduled.size).toBe(24);
    gateway.mocks.schedule.mockClear();
    gateway.mocks.cancel.mockClear();
    gateway.setPermission({ status: 'denied', canAskAgain: false });
    const result = await replanReminders({ state, now: NOW, storage, gateway: gateway.gateway });
    expect(result).toMatchObject({ ok: false, reason: 'permission', cancelled: 24 });
    expect(gateway.mocks.cancel).toHaveBeenCalledTimes(24);
    expect(gateway.mocks.schedule).not.toHaveBeenCalled();
    expect(gateway.scheduled.size).toBe(0);
    expect((await loadReminderSchedule(storage)).ids).toEqual([]);
    expect(getReminderReplanStatus()).toMatchObject({ state: 'permission' });

    gateway.setPermission({ status: 'granted', canAskAgain: true });
    const recovered = await replanReminders({
      state,
      now: NOW,
      storage,
      gateway: gateway.gateway,
    });
    expect(recovered).toMatchObject({ ok: true, scheduled: 24 });
    expect(getReminderReplanStatus()).toMatchObject({ state: 'scheduled' });
  });

  it('mémorise un échec de planification pour l’UI', async () => {
    const gateway = createFakeReminderGateway();
    const storage = createMemoryStorage();
    gateway.mocks.schedule.mockRejectedValueOnce(new Error('échec OS'));
    const result = await replanReminders({
      state: stateWith(reminders()),
      now: NOW,
      storage,
      gateway: gateway.gateway,
    });
    expect(result).toMatchObject({ ok: false, reason: 'scheduling', error: 'échec OS' });
    expect(getReminderReplanStatus()).toMatchObject({
      state: 'scheduling',
      error: 'échec OS',
    });
  });

  it('annule les anciennes notifications avant de replanifier après changement de jours/heure', async () => {
    const gateway = createFakeReminderGateway();
    const storage = createMemoryStorage();
    await replanReminders({
      state: stateWith(reminders()),
      now: NOW,
      storage,
      gateway: gateway.gateway,
    });
    const oldIds = (await loadReminderSchedule(storage)).ids;
    gateway.callOrder.length = 0;
    gateway.mocks.schedule.mockClear();
    gateway.mocks.cancel.mockClear();

    const result = await replanReminders({
      state: stateWith(reminders({ days: [1], time: '07:15' })),
      now: NOW,
      storage,
      gateway: gateway.gateway,
    });
    expect(result).toMatchObject({ ok: true, scheduled: 8, cancelled: 24 });
    expect(gateway.mocks.schedule).toHaveBeenCalledTimes(8);
    const cancelCalls = gateway.callOrder.filter((entry) => entry.startsWith('cancel:'));
    const scheduleCalls = gateway.callOrder.filter((entry) => entry.startsWith('schedule:'));
    expect(cancelCalls).toHaveLength(24);
    expect(scheduleCalls).toHaveLength(8);
    expect(Math.max(...cancelCalls.map((_, index) => index))).toBeLessThan(
      gateway.callOrder.indexOf(scheduleCalls[0] as string)
    );
    oldIds.forEach((id) => {
      expect(gateway.mocks.cancel).toHaveBeenCalledWith(id);
      expect(gateway.scheduled.has(id)).toBe(false);
    });
    const newRecord = await loadReminderSchedule(storage);
    expect(newRecord.ids).toHaveLength(8);
    expect(newRecord.ids).not.toEqual(oldIds);
    const firstNew = gateway.mocks.schedule.mock.calls[0]?.[0] as ScheduleReminderInput;
    expect(firstNew.date).toBe(Date.UTC(2027, 0, 5, 6, 15)); // mardi 07:15 CET
  });

  it('annule tout quand les rappels sont désactivés', async () => {
    const gateway = createFakeReminderGateway();
    const storage = createMemoryStorage();
    await replanReminders({
      state: stateWith(reminders()),
      now: NOW,
      storage,
      gateway: gateway.gateway,
    });
    const oldIds = (await loadReminderSchedule(storage)).ids;
    gateway.mocks.schedule.mockClear();
    gateway.mocks.cancel.mockClear();

    const result = await replanReminders({
      state: stateWith(reminders({ enabled: false })),
      now: NOW,
      storage,
      gateway: gateway.gateway,
    });
    expect(result).toMatchObject({ ok: true, scheduled: 0, cancelled: 24 });
    expect(gateway.mocks.schedule).not.toHaveBeenCalled();
    oldIds.forEach((id) => expect(gateway.mocks.cancel).toHaveBeenCalledWith(id));
    expect(gateway.scheduled.size).toBe(0);
    const record = await loadReminderSchedule(storage);
    expect(record.ids).toEqual([]);
    expect(record.signature).toBe('disabled');
  });

  it('annule proprement les notifications orphelines et les identifiants stockés', async () => {
    const gateway = createFakeReminderGateway();
    gateway.scheduled.set('soma-reminder-orpheline', {} as ScheduleReminderInput);
    gateway.scheduled.set('autre-app', {} as ScheduleReminderInput);
    gateway.mocks.listScheduledSomaIdentifiers.mockResolvedValueOnce(['soma-reminder-orpheline']);
    const storage = createMemoryStorage();
    const result = await replanReminders({
      state: stateWith(reminders({ enabled: false })),
      now: NOW,
      storage,
      gateway: gateway.gateway,
    });
    expect(result).toMatchObject({ ok: true, cancelled: 1 });
    expect(gateway.mocks.cancel).toHaveBeenCalledWith('soma-reminder-orpheline');
    expect(gateway.mocks.cancel).not.toHaveBeenCalledWith('autre-app');
  });

  it('annule les nouvelles notifications et laisse l’état vide si la planification échoue', async () => {
    const gateway = createFakeReminderGateway();
    const storage = createMemoryStorage();
    const original = gateway.mocks.schedule.getMockImplementation();
    let calls = 0;
    gateway.mocks.schedule.mockImplementation(async (input: ScheduleReminderInput) => {
      calls += 1;
      if (calls === 3) throw new Error('échec OS');
      if (!original) throw new Error('implémentation absente');
      return original(input);
    });
    const result = await replanReminders({
      state: stateWith(reminders()),
      now: NOW,
      storage,
      gateway: gateway.gateway,
    });
    expect(result).toMatchObject({
      ok: false,
      reason: 'scheduling',
      error: 'échec OS',
    });
    expect(gateway.mocks.cancel).toHaveBeenCalledTimes(2);
    expect(gateway.scheduled.size).toBe(0);
    expect((await loadReminderSchedule(storage)).ids).toEqual([]);
  });

  it('parse et sauvegarde le stockage des identifiants avec repli sûr', async () => {
    expect(parseReminderScheduleRecord(null)).toEqual({
      version: 1,
      ids: [],
      signature: null,
      timeZone: null,
      updatedAt: 0,
    });
    expect(parseReminderScheduleRecord('{')).toEqual({
      version: 1,
      ids: [],
      signature: null,
      timeZone: null,
      updatedAt: 0,
    });
    expect(parseReminderScheduleRecord(JSON.stringify({ version: 2, ids: ['x'] })).ids).toEqual([]);
    expect(
      parseReminderScheduleRecord(
        JSON.stringify({
          version: 1,
          ids: ['a', 'a', 3, ''],
          signature: 'sig',
          timeZone: 'Europe/Paris',
          updatedAt: 42,
        })
      )
    ).toEqual({
      version: 1,
      ids: ['a'],
      signature: 'sig',
      timeZone: 'Europe/Paris',
      updatedAt: 42,
    });
    const storage = createMemoryStorage();
    await saveReminderSchedule(
      { version: 1, ids: ['a'], signature: 's', timeZone: 'UTC', updatedAt: 3 },
      storage
    );
    expect(await loadReminderSchedule(storage)).toEqual({
      version: 1,
      ids: ['a'],
      signature: 's',
      timeZone: 'UTC',
      updatedAt: 3,
    });
  });
});
