import { defaultAppState } from '@/domain';
import type { AppState, CustomProgram, ReminderSettings } from '@/domain';
import {
  CALENDAR_DELETE_PERMISSION_MESSAGE,
  CALENDAR_PARTIAL_CREATION_MESSAGE,
  CALENDAR_PERMISSION_DENIED_MESSAGE,
  CALENDAR_PERMISSION_UNDETERMINED_MESSAGE,
  CALENDAR_REMINDERS_OFF_MESSAGE,
  CALENDAR_UNAVAILABLE_MESSAGE,
  REMINDER_CALENDAR_STORAGE_KEY,
  buildReminderCalendarPlan,
  getReminderCalendarStatus,
  loadReminderCalendarRecord,
  parseReminderCalendarRecord,
  recoverReminderCalendar,
  reminderCalendarEventNotes,
  reminderCalendarEventTitle,
  replanReminderCalendar,
  resetReminderCalendarStatus,
  saveReminderCalendarRecord,
  setReminderCalendarEnabled,
  waitForReminderCalendarReplans,
} from '@/reminders';

import { createMemoryStorage } from '../../test-utils/cloud';
import { createFakeReminderCalendarGateway } from '../../test-utils/calendar';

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

const customProgram: CustomProgram = {
  id: 'prog-1',
  name: 'Maison',
  sessions: [
    {
      id: 'session-1',
      name: 'Haut',
      exercises: [{ id: 'ex-1', exerciseId: 'pompes', sets: 3, reps: '10', rest: 60 }],
    },
    {
      id: 'session-2',
      name: 'Séance vide',
      exercises: [],
    },
  ],
  createdAt: 1,
  updatedAt: 1,
};

describe('calendrier système des séances (P3.3)', () => {
  beforeEach(() => {
    resetReminderCalendarStatus();
  });

  afterEach(async () => {
    await waitForReminderCalendarReplans();
  });

  it('active l’option, crée le calendrier cible et les 8 semaines d’événements', async () => {
    const fake = createFakeReminderCalendarGateway();
    const storage = createMemoryStorage();
    const result = await setReminderCalendarEnabled(true, {
      state: stateWith(reminders()),
      now: NOW,
      storage,
      gateway: fake.gateway,
    });

    expect(result).toMatchObject({
      ok: true,
      enabled: true,
      scheduled: 24,
      removed: 0,
      skipped: false,
      timeZone: 'Europe/Paris',
    });
    expect(fake.mocks.getPermissions).toHaveBeenCalledTimes(1);
    expect(fake.mocks.requestPermissions).not.toHaveBeenCalled();
    expect(fake.mocks.ensureCalendar).toHaveBeenCalledWith(null);
    expect(fake.mocks.ensureCalendar).toHaveBeenCalledTimes(1);
    expect(fake.mocks.createEvent).toHaveBeenCalledTimes(24);
    expect(fake.events.size).toBe(24);

    const [firstCall] = fake.mocks.createEvent.mock.calls;
    expect(firstCall?.[0]).toBe('soma-calendar-id');
    expect(firstCall?.[1]).toEqual({
      title: 'Soma — Séance A',
      startDate: Date.UTC(2027, 0, 4, 17, 30),
      endDate: Date.UTC(2027, 0, 4, 18, 15),
      timeZone: 'Europe/Paris',
      notes:
        "« Full body maison » — 10 exercices · ~45 min. Ouvre Soma pour t'entraîner : soma://player?programId=full-body-maison&session=A",
      url: 'soma://player?programId=full-body-maison&session=A',
    });
    expect(fake.mocks.createEvent.mock.calls[1]?.[1].startDate).toBe(Date.UTC(2027, 0, 6, 17, 30));
    expect(fake.mocks.createEvent.mock.calls[2]?.[1].startDate).toBe(Date.UTC(2027, 0, 8, 17, 30));

    const record = await loadReminderCalendarRecord(storage);
    expect(record).toMatchObject({
      version: 1,
      enabled: true,
      calendarId: 'soma-calendar-id',
      timeZone: 'Europe/Paris',
      status: 'scheduled',
      message: null,
      updatedAt: NOW,
      signature: result.ok ? result.signature : null,
    });
    expect(record.eventIds).toHaveLength(24);
    expect(record.eventIds).toEqual(Array.from(fake.events.keys()));
    const raw = storage.values.get(REMINDER_CALENDAR_STORAGE_KEY);
    expect(parseReminderCalendarRecord(raw).eventIds).toEqual(record.eventIds);
    expect(getReminderCalendarStatus()).toMatchObject({
      enabled: true,
      state: 'scheduled',
      message: null,
      eventCount: 24,
      updatedAt: NOW,
    });
  });

  it('demande la permission uniquement à l’activation puis la refuse proprement', async () => {
    const undetermined = createFakeReminderCalendarGateway({
      permission: { status: 'undetermined', canAskAgain: true },
      requestResult: { status: 'granted', canAskAgain: true },
    });
    const storage = createMemoryStorage();
    const enabled = await setReminderCalendarEnabled(true, {
      state: stateWith(reminders({ days: [0] })),
      now: NOW,
      storage,
      gateway: undetermined.gateway,
    });
    expect(enabled).toMatchObject({ ok: true, scheduled: 8 });
    expect(undetermined.mocks.requestPermissions).toHaveBeenCalledTimes(1);
    expect(undetermined.mocks.createEvent).toHaveBeenCalledTimes(8);

    resetReminderCalendarStatus();
    const denied = createFakeReminderCalendarGateway({
      permission: { status: 'undetermined', canAskAgain: true },
      requestResult: { status: 'denied', canAskAgain: false },
    });
    const deniedStorage = createMemoryStorage();
    const refused = await setReminderCalendarEnabled(true, {
      state: stateWith(reminders()),
      now: NOW,
      storage: deniedStorage,
      gateway: denied.gateway,
    });
    expect(refused).toEqual({
      ok: false,
      reason: 'permission',
      error: CALENDAR_PERMISSION_DENIED_MESSAGE,
      removed: 0,
    });
    expect(denied.mocks.ensureCalendar).not.toHaveBeenCalled();
    expect(denied.mocks.createEvent).not.toHaveBeenCalled();
    const record = await loadReminderCalendarRecord(deniedStorage);
    expect(record).toMatchObject({
      enabled: false,
      eventIds: [],
      calendarId: null,
      status: 'permission',
      message: CALENDAR_PERMISSION_DENIED_MESSAGE,
    });
    expect(getReminderCalendarStatus()).toMatchObject({
      enabled: false,
      state: 'permission',
      message: CALENDAR_PERMISSION_DENIED_MESSAGE,
      eventCount: 0,
    });

    resetReminderCalendarStatus();
    const alreadyDenied = createFakeReminderCalendarGateway({
      permission: { status: 'denied', canAskAgain: false },
    });
    const refusedAgain = await setReminderCalendarEnabled(true, {
      state: stateWith(reminders()),
      now: NOW,
      storage: createMemoryStorage(),
      gateway: alreadyDenied.gateway,
    });
    expect(refusedAgain).toMatchObject({ ok: false, reason: 'permission' });
    expect(alreadyDenied.mocks.requestPermissions).not.toHaveBeenCalled();
    expect(alreadyDenied.mocks.createEvent).not.toHaveBeenCalled();
  });

  it('ne recrée pas les événements quand la signature est inchangée', async () => {
    const fake = createFakeReminderCalendarGateway();
    const storage = createMemoryStorage();
    const state = stateWith(reminders());
    await setReminderCalendarEnabled(true, {
      state,
      now: NOW,
      storage,
      gateway: fake.gateway,
    });
    const firstRecord = await loadReminderCalendarRecord(storage);
    fake.mocks.createEvent.mockClear();
    fake.mocks.deleteEvent.mockClear();

    const replan = await replanReminderCalendar({
      state,
      now: NOW + 60_000,
      storage,
      gateway: fake.gateway,
    });
    expect(replan).toMatchObject({
      ok: true,
      enabled: true,
      scheduled: 0,
      removed: 0,
      skipped: true,
      signature: firstRecord.signature,
    });
    expect(fake.mocks.createEvent).not.toHaveBeenCalled();
    expect(fake.mocks.deleteEvent).not.toHaveBeenCalled();
    expect((await loadReminderCalendarRecord(storage)).eventIds).toEqual(firstRecord.eventIds);
  });

  it('replanifie en supprimant d’abord les anciens IDs Soma puis recrée sans doublon', async () => {
    const fake = createFakeReminderCalendarGateway();
    const storage = createMemoryStorage();
    await setReminderCalendarEnabled(true, {
      state: stateWith(reminders()),
      now: NOW,
      storage,
      gateway: fake.gateway,
    });
    const oldIds = (await loadReminderCalendarRecord(storage)).eventIds;
    fake.addExternalEvent('evenement-tiers');
    fake.callOrder.length = 0;
    fake.mocks.createEvent.mockClear();
    fake.mocks.deleteEvent.mockClear();

    const result = await replanReminderCalendar({
      state: stateWith(reminders({ days: [1], time: '07:15' })),
      now: NOW,
      storage,
      gateway: fake.gateway,
    });
    expect(result).toMatchObject({
      ok: true,
      enabled: true,
      scheduled: 8,
      removed: 24,
      skipped: false,
    });
    expect(fake.mocks.deleteEvent).toHaveBeenCalledTimes(24);
    expect(fake.mocks.createEvent).toHaveBeenCalledTimes(8);
    oldIds.forEach((id) => {
      expect(fake.mocks.deleteEvent).toHaveBeenCalledWith(id);
      expect(fake.events.has(id)).toBe(false);
    });
    expect(fake.mocks.deleteEvent).not.toHaveBeenCalledWith('evenement-tiers');
    expect(fake.events.has('evenement-tiers')).toBe(true);
    const firstDeleteIndex = fake.callOrder.findIndex((entry) => entry.startsWith('delete:'));
    const firstCreateIndex = fake.callOrder.findIndex((entry) => entry.startsWith('create:'));
    expect(firstDeleteIndex).toBeGreaterThanOrEqual(0);
    expect(firstCreateIndex).toBeGreaterThan(firstDeleteIndex);
    const newRecord = await loadReminderCalendarRecord(storage);
    expect(newRecord.eventIds).toHaveLength(8);
    expect(newRecord.eventIds).not.toEqual(oldIds);
    expect(fake.mocks.ensureCalendar).toHaveBeenLastCalledWith('soma-calendar-id');
    const firstNew = fake.mocks.createEvent.mock.calls[0]?.[1];
    expect(firstNew?.startDate).toBe(Date.UTC(2027, 0, 5, 6, 15)); // mardi 07:15 CET

    const third = await replanReminderCalendar({
      state: stateWith(reminders({ days: [1], time: '07:15' })),
      now: NOW + 1000,
      storage,
      gateway: fake.gateway,
    });
    expect(third).toMatchObject({ ok: true, skipped: true, scheduled: 0 });
    expect(fake.events.size).toBe(9); // 8 Soma + 1 événement tiers
  });

  it('désactive l’option en supprimant uniquement les événements créés par Soma', async () => {
    const fake = createFakeReminderCalendarGateway();
    const storage = createMemoryStorage();
    await setReminderCalendarEnabled(true, {
      state: stateWith(reminders()),
      now: NOW,
      storage,
      gateway: fake.gateway,
    });
    const oldIds = (await loadReminderCalendarRecord(storage)).eventIds;
    fake.addExternalEvent('evenement-tiers');
    fake.mocks.createEvent.mockClear();

    const result = await setReminderCalendarEnabled(false, {
      state: stateWith(reminders()),
      now: NOW,
      storage,
      gateway: fake.gateway,
    });
    expect(result).toMatchObject({
      ok: true,
      enabled: false,
      scheduled: 0,
      removed: 24,
    });
    oldIds.forEach((id) => expect(fake.events.has(id)).toBe(false));
    expect(fake.events.has('evenement-tiers')).toBe(true);
    expect(fake.mocks.createEvent).not.toHaveBeenCalled();
    expect(await loadReminderCalendarRecord(storage)).toMatchObject({
      enabled: false,
      eventIds: [],
      signature: null,
      timeZone: null,
      status: 'disabled',
      message: null,
    });
    expect(getReminderCalendarStatus()).toMatchObject({
      enabled: false,
      state: 'disabled',
      eventCount: 0,
    });

    fake.mocks.deleteEvent.mockClear();
    const replanDisabled = await replanReminderCalendar({
      state: stateWith(reminders()),
      now: NOW,
      storage,
      gateway: fake.gateway,
    });
    expect(replanDisabled).toMatchObject({ ok: true, enabled: false, skipped: false });
    expect(fake.mocks.deleteEvent).not.toHaveBeenCalled();
  });

  it('supprime les événements quand les rappels sont désactivés puis les recrée', async () => {
    const fake = createFakeReminderCalendarGateway();
    const storage = createMemoryStorage();
    await setReminderCalendarEnabled(true, {
      state: stateWith(reminders()),
      now: NOW,
      storage,
      gateway: fake.gateway,
    });
    fake.mocks.createEvent.mockClear();

    const disabledReminders = await replanReminderCalendar({
      state: stateWith(reminders({ enabled: false })),
      now: NOW,
      storage,
      gateway: fake.gateway,
    });
    expect(disabledReminders).toMatchObject({
      ok: true,
      enabled: true,
      scheduled: 0,
      removed: 24,
    });
    expect(fake.events.size).toBe(0);
    expect(fake.mocks.createEvent).not.toHaveBeenCalled();
    expect(await loadReminderCalendarRecord(storage)).toMatchObject({
      enabled: true,
      eventIds: [],
      status: 'disabled',
      message: CALENDAR_REMINDERS_OFF_MESSAGE,
    });
    expect(getReminderCalendarStatus()).toMatchObject({
      enabled: true,
      state: 'disabled',
      message: CALENDAR_REMINDERS_OFF_MESSAGE,
    });

    const reenabled = await replanReminderCalendar({
      state: stateWith(reminders()),
      now: NOW,
      storage,
      gateway: fake.gateway,
    });
    expect(reenabled).toMatchObject({ ok: true, enabled: true, scheduled: 24, skipped: false });
    expect(fake.events.size).toBe(24);
  });

  it('ignore les identifiants inconnus (événement supprimé à la main) sans échouer', async () => {
    const fake = createFakeReminderCalendarGateway();
    const storage = createMemoryStorage();
    const existingId = await fake.gateway.createEvent('soma-calendar-id', {
      title: 'Soma — Séance A',
      startDate: NOW + 1000,
      endDate: NOW + 2000,
      timeZone: 'Europe/Paris',
      notes: '',
      url: 'soma://player?programId=full-body-maison&session=A',
    });
    await saveReminderCalendarRecord(
      {
        version: 1,
        enabled: true,
        calendarId: 'soma-calendar-id',
        eventIds: [existingId, 'id-supprime-a-la-main'],
        signature: 'ancienne-signature',
        timeZone: 'Europe/Paris',
        status: 'scheduled',
        message: null,
        canAskAgain: true,
        updatedAt: 1,
      },
      storage
    );
    fake.mocks.deleteEvent.mockClear();
    fake.mocks.createEvent.mockClear();

    const result = await replanReminderCalendar({
      state: stateWith(reminders()),
      now: NOW,
      storage,
      gateway: fake.gateway,
    });
    expect(result).toMatchObject({ ok: true, scheduled: 24, removed: 2 });
    expect(fake.mocks.deleteEvent).toHaveBeenCalledWith(existingId);
    expect(fake.mocks.deleteEvent).toHaveBeenCalledWith('id-supprime-a-la-main');
    const record = await loadReminderCalendarRecord(storage);
    expect(record.eventIds).toHaveLength(24);
    expect(record.eventIds).not.toContain('id-supprime-a-la-main');
  });

  it('refuse de dupliquer en écriture seule, expose la récupération et conserve les IDs', async () => {
    const fake = createFakeReminderCalendarGateway();
    const storage = createMemoryStorage();
    await setReminderCalendarEnabled(true, {
      state: stateWith(reminders()),
      now: NOW,
      storage,
      gateway: fake.gateway,
    });
    const initialIds = (await loadReminderCalendarRecord(storage)).eventIds;
    fake.setForbidDeletes(true);
    fake.mocks.createEvent.mockClear();

    const replan = await replanReminderCalendar({
      state: stateWith(reminders({ days: [1] })),
      now: NOW,
      storage,
      gateway: fake.gateway,
    });
    expect(replan).toEqual({
      ok: false,
      reason: 'deletion',
      error: CALENDAR_DELETE_PERMISSION_MESSAGE,
      removed: 0,
    });
    expect(fake.mocks.createEvent).not.toHaveBeenCalled();
    expect((await loadReminderCalendarRecord(storage)).eventIds).toEqual(initialIds);
    expect(getReminderCalendarStatus()).toMatchObject({
      enabled: true,
      state: 'recovery',
      message: CALENDAR_DELETE_PERMISSION_MESSAGE,
      canAskAgain: false,
    });

    const disable = await setReminderCalendarEnabled(false, {
      state: stateWith(reminders()),
      now: NOW,
      storage,
      gateway: fake.gateway,
    });
    expect(disable).toMatchObject({ ok: false, reason: 'deletion' });
    expect(await loadReminderCalendarRecord(storage)).toMatchObject({
      enabled: false,
      eventIds: initialIds,
      status: 'recovery',
    });
    expect(fake.mocks.createEvent).not.toHaveBeenCalled();

    fake.setForbidDeletes(false);
    const cleanup = await replanReminderCalendar({
      state: stateWith(reminders()),
      now: NOW,
      storage,
      gateway: fake.gateway,
    });
    expect(cleanup).toMatchObject({ ok: true, enabled: false });
    expect((await loadReminderCalendarRecord(storage)).eventIds).toEqual([]);
    expect(fake.events.size).toBe(0);
  });

  it('signale un refus de permission réel quand la suppression est interdite sans accès', async () => {
    const fake = createFakeReminderCalendarGateway();
    const storage = createMemoryStorage();
    await setReminderCalendarEnabled(true, {
      state: stateWith(reminders()),
      now: NOW,
      storage,
      gateway: fake.gateway,
    });
    fake.setForbidDeletes(true);
    fake.setPermission({ status: 'denied', canAskAgain: false });
    fake.mocks.createEvent.mockClear();

    const replan = await replanReminderCalendar({
      state: stateWith(reminders({ days: [1] })),
      now: NOW,
      storage,
      gateway: fake.gateway,
    });
    expect(replan).toEqual({
      ok: false,
      reason: 'permission',
      error: CALENDAR_PERMISSION_DENIED_MESSAGE,
      removed: 0,
    });
    expect(fake.mocks.createEvent).not.toHaveBeenCalled();
    expect(getReminderCalendarStatus()).toMatchObject({
      state: 'permission',
      message: CALENDAR_PERMISSION_DENIED_MESSAGE,
      canAskAgain: false,
    });
  });

  it('récupère après suppression manuelle dans Calendrier (écriture seule, option active)', async () => {
    const fake = createFakeReminderCalendarGateway();
    const storage = createMemoryStorage();
    await setReminderCalendarEnabled(true, {
      state: stateWith(reminders()),
      now: NOW,
      storage,
      gateway: fake.gateway,
    });
    fake.setForbidDeletes(true);
    const blocked = await replanReminderCalendar({
      state: stateWith(reminders({ days: [0] })),
      now: NOW,
      storage,
      gateway: fake.gateway,
    });
    expect(blocked).toMatchObject({ ok: false, reason: 'deletion' });
    const oldIds = (await loadReminderCalendarRecord(storage)).eventIds;
    expect(oldIds).toHaveLength(24);

    // L'utilisateur a supprimé les séances dans Calendrier, puis confirme.
    fake.events.clear();
    fake.mocks.deleteEvent.mockClear();
    fake.mocks.createEvent.mockClear();
    const recovered = await recoverReminderCalendar({
      state: stateWith(reminders({ days: [0] })),
      now: NOW,
      storage,
      gateway: fake.gateway,
    });
    expect(recovered).toMatchObject({
      ok: true,
      enabled: true,
      scheduled: 8,
      removed: 0,
      skipped: false,
    });
    expect(fake.mocks.deleteEvent).not.toHaveBeenCalled();
    expect(fake.mocks.createEvent).toHaveBeenCalledTimes(8);
    expect(fake.mocks.ensureCalendar).toHaveBeenLastCalledWith(null);
    const record = await loadReminderCalendarRecord(storage);
    expect(record).toMatchObject({
      enabled: true,
      status: 'scheduled',
      message: null,
      canAskAgain: true,
    });
    expect(record.eventIds).toHaveLength(8);
    expect(record.eventIds.some((id) => oldIds.includes(id))).toBe(false);
  });

  it('récupère après désactivation en écriture seule : purge les IDs et retire le statut bloquant', async () => {
    const fake = createFakeReminderCalendarGateway();
    const storage = createMemoryStorage();
    await setReminderCalendarEnabled(true, {
      state: stateWith(reminders()),
      now: NOW,
      storage,
      gateway: fake.gateway,
    });
    fake.setForbidDeletes(true);
    const disabled = await setReminderCalendarEnabled(false, {
      state: stateWith(reminders()),
      now: NOW,
      storage,
      gateway: fake.gateway,
    });
    expect(disabled).toMatchObject({ ok: false, reason: 'deletion' });
    expect((await loadReminderCalendarRecord(storage)).status).toBe('recovery');

    fake.mocks.deleteEvent.mockClear();
    fake.mocks.createEvent.mockClear();
    const recovered = await recoverReminderCalendar({
      state: stateWith(reminders()),
      now: NOW,
      storage,
      gateway: fake.gateway,
    });
    expect(recovered).toMatchObject({
      ok: true,
      enabled: false,
      scheduled: 0,
      removed: 0,
    });
    expect(fake.mocks.deleteEvent).not.toHaveBeenCalled();
    expect(fake.mocks.createEvent).not.toHaveBeenCalled();
    const record = await loadReminderCalendarRecord(storage);
    expect(record).toMatchObject({
      enabled: false,
      calendarId: null,
      eventIds: [],
      signature: null,
      timeZone: null,
      status: 'disabled',
      message: null,
    });
    expect(getReminderCalendarStatus()).toMatchObject({
      enabled: false,
      state: 'disabled',
      message: null,
    });
  });

  it('annule les événements partiellement créés en cas d’échec de création', async () => {
    const fake = createFakeReminderCalendarGateway();
    const storage = createMemoryStorage();
    const original = fake.mocks.createEvent.getMockImplementation();
    let calls = 0;
    fake.mocks.createEvent.mockImplementation(async (calendarId, input) => {
      calls += 1;
      if (calls === 3) throw new Error('échec OS');
      if (!original) throw new Error('implémentation absente');
      return original(calendarId, input);
    });
    const result = await setReminderCalendarEnabled(true, {
      state: stateWith(reminders()),
      now: NOW,
      storage,
      gateway: fake.gateway,
    });
    expect(result).toEqual({
      ok: false,
      reason: 'scheduling',
      error: 'échec OS',
      removed: 0,
    });
    expect(fake.mocks.deleteEvent).toHaveBeenCalledTimes(2);
    expect(fake.events.size).toBe(0);
    expect(await loadReminderCalendarRecord(storage)).toMatchObject({
      enabled: true,
      eventIds: [],
      status: 'scheduling',
      message: 'échec OS',
      canAskAgain: true,
    });
    expect(getReminderCalendarStatus()).toMatchObject({
      enabled: true,
      state: 'scheduling',
      message: 'échec OS',
    });

    fake.mocks.createEvent.mockImplementation(original as never);
    const retry = await replanReminderCalendar({
      state: stateWith(reminders()),
      now: NOW,
      storage,
      gateway: fake.gateway,
    });
    expect(retry).toMatchObject({ ok: true, scheduled: 24 });
    expect(fake.events.size).toBe(24);
  });

  it('conserve les IDs créés si le rollback échoue (événements orphelins évités)', async () => {
    const fake = createFakeReminderCalendarGateway();
    const storage = createMemoryStorage();
    const originalCreate = fake.mocks.createEvent.getMockImplementation();
    let calls = 0;
    fake.mocks.createEvent.mockImplementation(async (calendarId, input) => {
      calls += 1;
      if (calls === 3) {
        fake.setForbidDeletes(true);
        throw new Error('échec OS');
      }
      if (!originalCreate) throw new Error('implémentation absente');
      return originalCreate(calendarId, input);
    });
    const result = await setReminderCalendarEnabled(true, {
      state: stateWith(reminders()),
      now: NOW,
      storage,
      gateway: fake.gateway,
    });
    expect(result).toEqual({
      ok: false,
      reason: 'deletion',
      error: CALENDAR_PARTIAL_CREATION_MESSAGE,
      removed: 0,
    });
    const record = await loadReminderCalendarRecord(storage);
    expect(record.eventIds).toHaveLength(2);
    expect(record).toMatchObject({
      enabled: true,
      calendarId: 'soma-calendar-id',
      status: 'recovery',
      message: CALENDAR_PARTIAL_CREATION_MESSAGE,
      canAskAgain: false,
    });
    expect(getReminderCalendarStatus()).toMatchObject({
      enabled: true,
      state: 'recovery',
      eventCount: 2,
    });

    // Suppression manuelle des 2 orphelins + confirmation utilisateur.
    record.eventIds.forEach((id) => fake.events.delete(id));
    fake.setForbidDeletes(false);
    fake.mocks.createEvent.mockImplementation(originalCreate as never);
    const recovered = await recoverReminderCalendar({
      state: stateWith(reminders()),
      now: NOW,
      storage,
      gateway: fake.gateway,
    });
    expect(recovered).toMatchObject({ ok: true, scheduled: 24 });
    expect((await loadReminderCalendarRecord(storage)).eventIds).toHaveLength(24);
    expect(fake.events.size).toBe(24);
  });

  it('demande la permission dès l’activation même avec les rappels désactivés', async () => {
    const fake = createFakeReminderCalendarGateway({
      permission: { status: 'undetermined', canAskAgain: true },
      requestResult: { status: 'granted', canAskAgain: true },
    });
    const storage = createMemoryStorage();
    const result = await setReminderCalendarEnabled(true, {
      state: stateWith(reminders({ enabled: false, days: [0] })),
      now: NOW,
      storage,
      gateway: fake.gateway,
    });
    expect(result).toMatchObject({
      ok: true,
      enabled: true,
      scheduled: 0,
      removed: 0,
    });
    expect(fake.mocks.requestPermissions).toHaveBeenCalledTimes(1);
    expect(fake.mocks.createEvent).not.toHaveBeenCalled();
    expect(await loadReminderCalendarRecord(storage)).toMatchObject({
      enabled: true,
      eventIds: [],
      status: 'disabled',
      message: CALENDAR_REMINDERS_OFF_MESSAGE,
      canAskAgain: true,
    });

    fake.mocks.requestPermissions.mockClear();
    const replanned = await replanReminderCalendar({
      state: stateWith(reminders({ enabled: true, days: [0] })),
      now: NOW,
      storage,
      gateway: fake.gateway,
    });
    expect(replanned).toMatchObject({ ok: true, scheduled: 8 });
    expect(fake.mocks.requestPermissions).not.toHaveBeenCalled();
  });

  it('distingue une permission indéterminée d’un refus définitif', async () => {
    const fake = createFakeReminderCalendarGateway({
      permission: { status: 'undetermined', canAskAgain: true },
      requestResult: { status: 'undetermined', canAskAgain: true },
    });
    const storage = createMemoryStorage();
    const result = await setReminderCalendarEnabled(true, {
      state: stateWith(reminders()),
      now: NOW,
      storage,
      gateway: fake.gateway,
    });
    expect(result).toEqual({
      ok: false,
      reason: 'permission',
      error: CALENDAR_PERMISSION_UNDETERMINED_MESSAGE,
      removed: 0,
    });
    expect(fake.mocks.createEvent).not.toHaveBeenCalled();
    expect(await loadReminderCalendarRecord(storage)).toMatchObject({
      enabled: false,
      status: 'permission',
      message: CALENDAR_PERMISSION_UNDETERMINED_MESSAGE,
      canAskAgain: true,
    });
    expect(getReminderCalendarStatus()).toMatchObject({
      state: 'permission',
      message: CALENDAR_PERMISSION_UNDETERMINED_MESSAGE,
      canAskAgain: true,
    });

    fake.setRequestResult({ status: 'granted', canAskAgain: true });
    const authorized = await setReminderCalendarEnabled(true, {
      state: stateWith(reminders()),
      now: NOW,
      storage,
      gateway: fake.gateway,
    });
    expect(authorized).toMatchObject({ ok: true, scheduled: 24 });
  });

  it('signale le module calendrier indisponible (Expo Go) sans demande de permission', async () => {
    const fake = createFakeReminderCalendarGateway({
      permission: { status: 'unavailable', canAskAgain: false },
    });
    const storage = createMemoryStorage();
    const result = await setReminderCalendarEnabled(true, {
      state: stateWith(reminders()),
      now: NOW,
      storage,
      gateway: fake.gateway,
    });
    expect(result).toEqual({
      ok: false,
      reason: 'unavailable',
      error: CALENDAR_UNAVAILABLE_MESSAGE,
      removed: 0,
    });
    expect(fake.mocks.requestPermissions).not.toHaveBeenCalled();
    expect(fake.mocks.ensureCalendar).not.toHaveBeenCalled();
    expect(fake.mocks.createEvent).not.toHaveBeenCalled();
    expect(await loadReminderCalendarRecord(storage)).toMatchObject({
      enabled: false,
      status: 'unavailable',
      message: CALENDAR_UNAVAILABLE_MESSAGE,
      canAskAgain: false,
    });
    expect(getReminderCalendarStatus()).toMatchObject({
      enabled: false,
      state: 'unavailable',
      message: CALENDAR_UNAVAILABLE_MESSAGE,
    });
  });

  it('gère un échec de résolution du calendrier cible puis réessaie', async () => {
    const fake = createFakeReminderCalendarGateway();
    const storage = createMemoryStorage();
    fake.mocks.ensureCalendar.mockRejectedValueOnce(new Error('calendrier indisponible'));
    const failed = await setReminderCalendarEnabled(true, {
      state: stateWith(reminders()),
      now: NOW,
      storage,
      gateway: fake.gateway,
    });
    expect(failed).toEqual({
      ok: false,
      reason: 'scheduling',
      error: 'calendrier indisponible',
      removed: 0,
    });
    expect(fake.mocks.createEvent).not.toHaveBeenCalled();
    expect(await loadReminderCalendarRecord(storage)).toMatchObject({
      enabled: true,
      calendarId: null,
      eventIds: [],
      status: 'scheduling',
      message: 'calendrier indisponible',
    });

    const retried = await replanReminderCalendar({
      state: stateWith(reminders()),
      now: NOW,
      storage,
      gateway: fake.gateway,
    });
    expect(retried).toMatchObject({ ok: true, scheduled: 24 });
    expect(fake.events.size).toBe(24);
  });

  it('classe un échec de résolution Expo Go comme module indisponible', async () => {
    const fake = createFakeReminderCalendarGateway();
    const storage = createMemoryStorage();
    fake.mocks.ensureCalendar.mockRejectedValueOnce(
      new Error('Calendar@next functionality is not available in Expo Go')
    );
    const result = await setReminderCalendarEnabled(true, {
      state: stateWith(reminders()),
      now: NOW,
      storage,
      gateway: fake.gateway,
    });
    expect(result).toEqual({
      ok: false,
      reason: 'unavailable',
      error: CALENDAR_UNAVAILABLE_MESSAGE,
      removed: 0,
    });
    expect(getReminderCalendarStatus()).toMatchObject({
      state: 'unavailable',
      message: CALENDAR_UNAVAILABLE_MESSAGE,
    });
  });

  it('conserve l’ID et remonte scheduling sur erreur de suppression inattendue', async () => {
    const fake = createFakeReminderCalendarGateway();
    const storage = createMemoryStorage();
    await setReminderCalendarEnabled(true, {
      state: stateWith(reminders()),
      now: NOW,
      storage,
      gateway: fake.gateway,
    });
    const oldIds = (await loadReminderCalendarRecord(storage)).eventIds;
    fake.mocks.deleteEvent.mockRejectedValueOnce(new Error('base corrompue'));
    fake.mocks.createEvent.mockClear();

    const failed = await replanReminderCalendar({
      state: stateWith(reminders({ days: [1] })),
      now: NOW,
      storage,
      gateway: fake.gateway,
    });
    expect(failed).toEqual({
      ok: false,
      reason: 'scheduling',
      error: 'base corrompue',
      removed: 0,
    });
    expect(fake.mocks.createEvent).not.toHaveBeenCalled();
    const record = await loadReminderCalendarRecord(storage);
    expect(record.eventIds).toEqual(oldIds);
    expect(record).toMatchObject({
      signature: null,
      status: 'scheduling',
      message: 'base corrompue',
    });

    fake.mocks.createEvent.mockClear();
    const retried = await replanReminderCalendar({
      state: stateWith(reminders({ days: [1] })),
      now: NOW,
      storage,
      gateway: fake.gateway,
    });
    expect(retried).toMatchObject({ ok: true, scheduled: 8, removed: 24 });
    expect(fake.events.size).toBe(8);
  });

  it('ne saute pas la signature si le calendrier cible a disparu', async () => {
    const fake = createFakeReminderCalendarGateway();
    const storage = createMemoryStorage();
    await setReminderCalendarEnabled(true, {
      state: stateWith(reminders({ days: [0] })),
      now: NOW,
      storage,
      gateway: fake.gateway,
    });
    const firstIds = (await loadReminderCalendarRecord(storage)).eventIds;
    fake.mocks.createEvent.mockClear();
    fake.mocks.ensureCalendar.mockClear();
    fake.setCalendarExists(false);

    const replanned = await replanReminderCalendar({
      state: stateWith(reminders({ days: [0] })),
      now: NOW,
      storage,
      gateway: fake.gateway,
    });
    expect(replanned).toMatchObject({
      ok: true,
      scheduled: 8,
      removed: 8,
      skipped: false,
    });
    expect(fake.mocks.ensureCalendar).toHaveBeenCalledTimes(1);
    expect(fake.mocks.createEvent).toHaveBeenCalledTimes(8);
    const newIds = (await loadReminderCalendarRecord(storage)).eventIds;
    expect(newIds).toHaveLength(8);
    expect(newIds.some((id) => firstIds.includes(id))).toBe(false);

    fake.mocks.createEvent.mockClear();
    fake.setCalendarExists(true);
    const skipped = await replanReminderCalendar({
      state: stateWith(reminders({ days: [0] })),
      now: NOW,
      storage,
      gateway: fake.gateway,
    });
    expect(skipped).toMatchObject({ ok: true, skipped: true, scheduled: 0 });
    expect(fake.mocks.createEvent).not.toHaveBeenCalled();
  });

  it('construit un plan français pour une séance personnalisée (titre, durée estimée)', async () => {
    expect(reminderCalendarEventTitle('full-body-maison', 'A', 'Séance A')).toBe('Soma — Séance A');
    expect(reminderCalendarEventTitle('prog-1', 'session-1', 'Haut')).toBe('Soma — Séance Haut');
    expect(reminderCalendarEventTitle('prog-1', 'session-2', 'Abdos + gainage')).toBe(
      'Soma — Séance Abdos + gainage'
    );
    expect(reminderCalendarEventTitle('prog-1', 'session-3', '')).toBe('Soma — Séance');
    expect(
      reminderCalendarEventNotes(
        'Maison',
        4,
        30,
        'soma://player?programId=prog-1&session=session-1'
      )
    ).toBe(
      "« Maison » — 4 exercices · ~30 min. Ouvre Soma pour t'entraîner : soma://player?programId=prog-1&session=session-1"
    );
    expect(reminderCalendarEventNotes('Maison', 0, 45, 'url')).toContain('séance à compléter');

    const plan = buildReminderCalendarPlan(
      stateWith(reminders({ days: [0], programId: 'prog-1', sessionId: 'session-1' }), {
        programs: [customProgram],
      }),
      NOW
    );
    expect(plan.items).toHaveLength(8);
    expect(plan.items[0]).toMatchObject({
      title: 'Soma — Séance Haut',
      startDate: Date.UTC(2027, 0, 4, 17, 30),
      endDate: Date.UTC(2027, 0, 4, 17, 35),
      timeZone: 'Europe/Paris',
      url: 'soma://player?programId=prog-1&session=session-1',
    });
    expect(plan.items[0]?.notes).toContain('1 exercice · ~5 min');

    const emptyPlan = buildReminderCalendarPlan(stateWith(reminders({ enabled: false })), NOW);
    expect(emptyPlan.items).toEqual([]);
    expect(emptyPlan.signature).toBe('disabled');
    const fallbackTarget = buildReminderCalendarPlan(
      stateWith(reminders({ days: [0], programId: 'absent', sessionId: null })),
      NOW
    );
    expect(fallbackTarget.target).toEqual({
      programId: 'full-body-maison',
      sessionId: 'A',
    });
    expect(fallbackTarget.items).toHaveLength(8);
    const noDays = buildReminderCalendarPlan(stateWith(reminders({ days: [] })), NOW);
    expect(noDays.items).toEqual([]);
    expect(noDays.signature).toBe('empty:Europe/Paris');
  });

  it('parse et sauvegarde le stockage calendrier avec repli sûr', async () => {
    expect(parseReminderCalendarRecord(null)).toMatchObject({
      version: 1,
      enabled: false,
      calendarId: null,
      eventIds: [],
      signature: null,
      timeZone: null,
      status: 'unknown',
      message: null,
      canAskAgain: true,
      updatedAt: 0,
    });
    expect(parseReminderCalendarRecord('{').enabled).toBe(false);
    expect(
      parseReminderCalendarRecord(JSON.stringify({ version: 2, eventIds: ['x'] })).eventIds
    ).toEqual([]);
    expect(
      parseReminderCalendarRecord(
        JSON.stringify({
          version: 1,
          enabled: true,
          calendarId: 'cal-1',
          eventIds: ['a', 'a', 3, ''],
          signature: 'sig',
          timeZone: 'Europe/Paris',
          status: 'scheduled',
          message: null,
          canAskAgain: false,
          updatedAt: 42,
        })
      )
    ).toEqual({
      version: 1,
      enabled: true,
      calendarId: 'cal-1',
      eventIds: ['a'],
      signature: 'sig',
      timeZone: 'Europe/Paris',
      status: 'scheduled',
      message: null,
      canAskAgain: false,
      updatedAt: 42,
    });
    expect(
      parseReminderCalendarRecord(JSON.stringify({ version: 1, status: 'invalide' })).status
    ).toBe('unknown');
    expect(parseReminderCalendarRecord(JSON.stringify({ version: 1 })).canAskAgain).toBe(true);

    const storage = createMemoryStorage();
    await saveReminderCalendarRecord(
      {
        version: 1,
        enabled: true,
        calendarId: 'cal-1',
        eventIds: ['a'],
        signature: 'sig',
        timeZone: 'UTC',
        status: 'scheduled',
        message: null,
        canAskAgain: true,
        updatedAt: 7,
      },
      storage
    );
    expect(await loadReminderCalendarRecord(storage)).toMatchObject({
      calendarId: 'cal-1',
      eventIds: ['a'],
      updatedAt: 7,
    });
  });
});
