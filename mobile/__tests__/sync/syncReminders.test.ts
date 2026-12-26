import type { Session } from '@supabase/supabase-js';

import { AuthService } from '@/auth';
import { defaultAppState } from '@/domain';
import type { AppState, ReminderSettings } from '@/domain';
import {
  getReminderReplanStatus,
  resetReminderReplanStatus,
  startReminderRuntime,
  waitForReminderReplans,
} from '@/reminders';
import { stateStore } from '@/storage';
import {
  SyncEngine,
  convertServerReminders,
  convertServerSettings,
  loadSyncUserState,
} from '@/sync';

import { createFakeAuthClient } from '../../test-utils/auth';
import { createMemoryStorage } from '../../test-utils/cloud';
import { alwaysGrantedConsentGate } from '../../test-utils/legal';
import { createFakeReminderGateway } from '../../test-utils/reminders';
import { createFakeSyncServer } from '../../test-utils/sync';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
  },
}));

function makeUserSession(userId: string): Session {
  return {
    access_token: 'test-access-token',
    refresh_token: 'test-refresh-token',
    expires_in: 3600,
    token_type: 'bearer',
    user: { id: userId, email: `${userId}@example.fr` },
  } as unknown as Session;
}

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

async function settle(engine: SyncEngine): Promise<void> {
  for (let index = 0; index < 120; index += 1) {
    await tick();
    const snapshot = engine.getSnapshot();
    if (snapshot.userId && snapshot.status !== 'syncing') {
      for (let extra = 0; extra < 4; extra += 1) await tick();
      if (engine.getSnapshot().status !== 'syncing') return;
    }
  }
}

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

const engines: SyncEngine[] = [];

async function createHarness(
  options: {
    server?: ReturnType<typeof createFakeSyncServer>;
    initialState?: AppState;
  } = {}
) {
  const storage = createMemoryStorage();
  const server = options.server ?? createFakeSyncServer({ userId: 'user-1' });
  stateStore.setState(options.initialState ?? defaultAppState());
  await stateStore.flush();
  const fakeAuth = createFakeAuthClient(makeUserSession('user-1'));
  const auth = new AuthService(fakeAuth.client);
  await auth.init();
  const engine = new SyncEngine({
    client: server.client,
    storage,
    auth,
    now: () => 1_700_000_000_000,
    debounceMs: 60_000,
    consent: alwaysGrantedConsentGate,
  });
  engines.push(engine);
  engine.start();
  await settle(engine);
  return { engine, server, storage };
}

describe('synchronisation des rappels via user_settings (P3.1)', () => {
  beforeEach(async () => {
    stateStore.setState(defaultAppState());
    await stateStore.flush();
  });

  afterEach(async () => {
    while (engines.length > 0) engines.pop()?.dispose();
    await stateStore.flush();
    jest.restoreAllMocks();
  });

  it('pousse les champs de rappels vers user_settings', async () => {
    const { engine, server } = await createHarness();
    stateStore.setState((current) => ({ ...current, reminders: reminders() }));
    const result = await engine.syncNow();
    expect(result).toMatchObject({ ok: true });
    const row = server.state.settings.find((item) => item.user_id === 'user-1');
    expect(row).toMatchObject({
      theme: 'dark',
      sound: true,
      timezone: 'Europe/Paris',
      reminders_enabled: true,
      reminder_days: [0, 2, 4],
      reminder_time: '18:30',
      reminder_program_id: null,
      reminder_session_id: null,
    });
    expect(engine.getSnapshot().pendingCount).toBe(0);
  });

  it('tire les rappels distants et les applique à l’état local', async () => {
    const server = createFakeSyncServer({ userId: 'user-1' });
    server.seedSettings('user-1', {
      theme: 'dark',
      sound: true,
      enabled: true,
      days: [1, 3],
      time: '07:45',
      timezone: 'Europe/Paris',
      programId: 'full-body-maison',
      sessionId: 'B',
    });
    const { engine } = await createHarness({ server });
    expect(stateStore.getState().reminders).toEqual({
      enabled: true,
      days: [1, 3],
      time: '07:45',
      timezone: 'Europe/Paris',
      programId: 'full-body-maison',
      sessionId: 'B',
    });
    expect(engine.getSnapshot().pendingCount).toBe(0);

    server.seedSettings('user-1', {
      theme: 'dark',
      sound: true,
      enabled: true,
      days: [5],
      time: '09:00',
      timezone: 'America/New_York',
    });
    const result = await engine.syncNow();
    expect(result).toMatchObject({ ok: true });
    expect(stateStore.getState().reminders).toMatchObject({
      enabled: true,
      days: [5],
      time: '09:00',
      timezone: 'America/New_York',
      programId: null,
      sessionId: null,
    });
  });

  it('adopte les rappels locaux non désactivés face aux défauts serveur (révision 1) et les pousse', async () => {
    const server = createFakeSyncServer({ userId: 'user-1' });
    server.seedSettings('user-1', { theme: 'dark', sound: true });
    const initialState: AppState = {
      ...defaultAppState(),
      reminders: reminders({ days: [0], time: '18:30' }),
    };
    const { engine } = await createHarness({ server, initialState });
    await engine.syncNow();
    await settle(engine);
    expect(stateStore.getState().reminders).toEqual(reminders({ days: [0], time: '18:30' }));
    const row = server.state.settings.find((item) => item.user_id === 'user-1');
    expect(row).toMatchObject({
      reminders_enabled: true,
      reminder_days: [0],
      reminder_time: '18:30',
      timezone: 'Europe/Paris',
    });
  });

  it('applique un rappel désactivé distant plus récent (révision > 1) sur un état local non dirty', async () => {
    const server = createFakeSyncServer({ userId: 'user-1' });
    server.seedSettings('user-1', {
      theme: 'dark',
      sound: true,
      enabled: true,
      days: [0],
      time: '18:30',
      timezone: 'Europe/Paris',
    });
    server.seedSettings('user-1', {
      theme: 'dark',
      sound: true,
      enabled: false,
      days: [0],
      time: '18:30',
      timezone: 'Europe/Paris',
    });
    const initialState: AppState = {
      ...defaultAppState(),
      reminders: reminders({ days: [0], time: '18:30' }),
    };
    await createHarness({ server, initialState });
    expect(stateStore.getState().reminders.enabled).toBe(false);
  });

  it('reconcilie une cible de rappel distante dont le programme n’existe pas localement', async () => {
    const server = createFakeSyncServer({ userId: 'user-1' });
    server.seedSettings('user-1', {
      theme: 'dark',
      sound: true,
      enabled: true,
      days: [0],
      time: '18:30',
      timezone: 'Europe/Paris',
      programId: 'programme-disparu',
      sessionId: 'session-1',
    });
    await createHarness({ server });
    expect(stateStore.getState().reminders).toEqual({
      enabled: true,
      days: [0],
      time: '18:30',
      timezone: 'Europe/Paris',
      programId: null,
      sessionId: null,
    });
  });

  it('tolère les lignes d’anciens clients sans champs rappels (valeurs par défaut)', async () => {
    expect(
      convertServerReminders({
        theme: 'dark',
        sound: true,
        deleted_at: null,
      })
    ).toEqual({
      enabled: false,
      days: [],
      time: '18:00',
      timezone: null,
      programId: null,
      sessionId: null,
    });
    expect(
      convertServerReminders({
        theme: 'auto',
        sound: true,
        deleted_at: null,
        timezone: 'Europe/Paris',
        reminders_enabled: 'oui',
        reminder_days: [0, 9, 2],
        reminder_time: '99:99',
        reminder_program_id: 'full-body-maison',
        reminder_session_id: 'C',
      })
    ).toEqual({
      enabled: false,
      days: [0, 2],
      time: '18:00',
      timezone: 'Europe/Paris',
      programId: 'full-body-maison',
      sessionId: null,
    });
    expect(convertServerSettings({ theme: 'light', sound: false })).toEqual({
      theme: 'light',
      sound: false,
    });
    expect(convertServerSettings({ theme: 'light', sound: false, deleted_at: 'x' })).toBeNull();
  });

  it('serveur sans migration 0008 : les rappels locaux survivent, restent planifiés et hors snapshot', async () => {
    resetReminderReplanStatus();
    const gateway = createFakeReminderGateway();
    const reminderStorage = createMemoryStorage();
    const server = createFakeSyncServer({ userId: 'user-1', remindersSupported: false });
    server.seedSettings('user-1', { theme: 'light', sound: false });
    const initialState: AppState = { ...defaultAppState(), reminders: reminders() };
    const runtime = startReminderRuntime({
      storage: reminderStorage,
      gateway: gateway.gateway,
      now: () => Date.UTC(2027, 0, 4, 9, 0, 0),
      deviceTimeZone: () => 'Europe/Paris',
    });
    try {
      const { engine, storage } = await createHarness({ server, initialState });
      await runtime.flush();
      await waitForReminderReplans();
      expect(gateway.scheduled.size).toBe(24);
      expect(getReminderReplanStatus().state).toBe('scheduled');

      await engine.syncNow();
      await settle(engine);
      await runtime.flush();
      await waitForReminderReplans();
      expect(stateStore.getState().settings).toEqual({ theme: 'light', sound: false });
      expect(stateStore.getState().reminders).toEqual(reminders());
      expect(gateway.mocks.cancel).not.toHaveBeenCalled();
      expect(gateway.scheduled.size).toBe(24);
      expect(server.state.settings[0]).toMatchObject({
        reminders_enabled: false,
        reminder_days: [],
        reminder_time: '18:00',
      });
      const stored = await loadSyncUserState('user-1', storage);
      expect(stored?.settingsRemindersSupported).toBe(false);

      // Un changement local de rappel met à jour les notifications locales,
      // sans créer d'opération de sync ni être écrasé par le pull suivant.
      stateStore.setState((current) => ({
        ...current,
        reminders: reminders({ time: '19:00' }),
      }));
      await runtime.flush();
      await waitForReminderReplans();
      expect(gateway.mocks.cancel).toHaveBeenCalled();
      expect(gateway.scheduled.size).toBe(24);
      expect(engine.getSnapshot().pendingCount).toBe(0);

      await engine.syncNow();
      await settle(engine);
      expect(stateStore.getState().reminders).toEqual(reminders({ time: '19:00' }));
      expect(gateway.scheduled.size).toBe(24);
      expect(getReminderReplanStatus().state).toBe('scheduled');
    } finally {
      runtime.dispose();
      await waitForReminderReplans();
    }
  });

  it('push vers un serveur legacy : rappels non marqués synchronisés, hors empreinte', async () => {
    const server = createFakeSyncServer({ userId: 'user-1', remindersSupported: false });
    const initialState: AppState = { ...defaultAppState(), reminders: reminders() };
    const { engine, storage } = await createHarness({ server, initialState });
    stateStore.setState((current) => ({
      ...current,
      settings: { theme: 'light', sound: false },
    }));
    const result = await engine.syncNow();
    await settle(engine);
    expect(result).toMatchObject({ ok: true });
    expect(stateStore.getState().reminders).toEqual(reminders());
    const stored = await loadSyncUserState('user-1', storage);
    expect(stored?.settingsRemindersSupported).toBe(false);
    expect(engine.getSnapshot().pendingCount).toBe(0);
    expect(server.state.settings[0]).toMatchObject({
      theme: 'light',
      sound: false,
      reminders_enabled: false,
    });

    stateStore.setState((current) => ({
      ...current,
      reminders: reminders({ days: [1], time: '07:15' }),
    }));
    expect(engine.getSnapshot().pendingCount).toBe(0);
    expect(stateStore.getState().reminders.days).toEqual([1]);
  });
});
