import type { Session } from '@supabase/supabase-js';

import { AuthService } from '@/auth';
import {
  MAX_HISTORY,
  PROGRAM,
  defaultAppState,
  type ActiveWorkout,
  type AppState,
  type CustomProgram,
  type WorkoutLog,
} from '@/domain';
import { stateStore } from '@/storage';
import {
  SYNC_BACKOFF_MS,
  SYNC_ERROR_MESSAGES,
  SYNC_STORAGE_KEY,
  SyncEngine,
  loadSyncUserState,
  parseSyncUserStates,
  syncStatusLabel,
} from '@/sync';

import { createFakeAuthClient } from '../../test-utils/auth';
import { createMemoryStorage } from '../../test-utils/cloud';
import { alwaysGrantedConsentGate } from '../../test-utils/legal';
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

async function settle(engine: SyncEngine, minTicks = 2): Promise<void> {
  for (let index = 0; index < 80; index += 1) {
    await tick();
    const snapshot = engine.getSnapshot();
    if (snapshot.userId && snapshot.status !== 'syncing') {
      for (let extra = 0; extra < minTicks; extra += 1) await tick();
      if (engine.getSnapshot().status !== 'syncing') return;
    }
  }
}

const localProgram: CustomProgram = {
  id: 'prog-1',
  name: 'Mon programme',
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

const localLog: WorkoutLog = {
  id: 's1',
  programId: 'full-body-maison',
  programName: 'Full body maison',
  session: 'A',
  sessionName: 'Séance A',
  startedAt: 1_000_000,
  finishedAt: 1_900_000,
  durationSec: 900,
  setsDone: 10,
  setsTotal: 12,
  exercisesDone: 4,
  exercisesTotal: 5,
  skipped: 1,
};

function activePresetWorkout(): ActiveWorkout {
  return {
    programId: 'full-body-maison',
    programName: 'Full body maison',
    session: 'A',
    sessionName: PROGRAM.A.title,
    exercises: [PROGRAM.A.exercises[0]],
    startedAt: 5_000,
    currentIndex: 0,
    done: [[false, false, false, false]],
    skipped: [false],
    rest: null,
    hold: null,
  };
}

interface HarnessOptions {
  userId?: string | null;
  authUser?: string;
  initialState?: AppState;
  storage?: ReturnType<typeof createMemoryStorage>;
  server?: ReturnType<typeof createFakeSyncServer>;
  debounceMs?: number;
  backoffMs?: readonly number[];
  start?: boolean;
  now?: () => number;
}

const engines: SyncEngine[] = [];

async function createHarness(options: HarnessOptions = {}) {
  const userId = options.userId === undefined ? 'user-1' : options.userId;
  const authUser = options.authUser ?? 'user-1';
  const storage = options.storage ?? createMemoryStorage();
  const server = options.server ?? createFakeSyncServer({ userId });
  stateStore.setState(options.initialState ?? defaultAppState());
  await stateStore.flush();
  const fakeAuth = createFakeAuthClient(makeUserSession(authUser));
  const auth = new AuthService(fakeAuth.client);
  await auth.init();
  let nowMs = 1_700_000_000_000;
  const engine = new SyncEngine({
    client: server.client,
    storage,
    auth,
    now: options.now ?? (() => nowMs),
    debounceMs: options.debounceMs ?? 60_000,
    backoffMs: options.backoffMs ?? [1_000, 2_000, 3_000],
    consent: alwaysGrantedConsentGate,
  });
  engines.push(engine);
  if (options.start !== false) {
    engine.start();
    await settle(engine);
  }
  return {
    engine,
    server,
    storage,
    auth,
    fakeAuth,
    advanceNow: (ms: number) => {
      nowMs += ms;
    },
    getNow: () => nowMs,
  };
}

function mutateState(mutator: (current: AppState) => AppState): void {
  stateStore.setState(mutator);
}

describe('SyncEngine — push/pull offline-first', () => {
  beforeEach(async () => {
    stateStore.setState(defaultAppState());
    await stateStore.flush();
  });

  afterEach(async () => {
    while (engines.length > 0) {
      engines.pop()?.dispose();
    }
    await stateStore.flush();
    jest.restoreAllMocks();
  });

  it('démarre sans rien pousser sur un état vide et pose le curseur serveur', async () => {
    const { engine, server, storage } = await createHarness();

    expect(engine.getSnapshot()).toMatchObject({
      userId: 'user-1',
      status: 'idle',
      pendingCount: 0,
      error: null,
    });
    expect(engine.getSnapshot().lastSyncedAt).not.toBeNull();
    expect(server.mocks.getServerTime).toHaveBeenCalled();
    expect(server.mocks.pushUserSettings).not.toHaveBeenCalled();
    expect(server.state.settings).toHaveLength(0);
    expect(server.state.programs).toHaveLength(0);
    expect(server.state.logs).toHaveLength(0);

    const stored = await loadSyncUserState('user-1', storage);
    expect(stored?.outbox).toEqual([]);
    expect(stored?.lastPulledAt).not.toBeNull();
    expect(stored?.lastSyncedAt).not.toBeNull();
  });

  it('met en file hors ligne puis pousse réglages, programme agrégé et log au retour réseau', async () => {
    const { engine, server, storage } = await createHarness();
    server.setOffline(true);

    mutateState((current) => ({
      ...current,
      settings: { theme: 'light', sound: false },
      programs: [localProgram],
      history: [localLog],
    }));
    expect(engine.getSnapshot().pendingCount).toBe(3);
    await tick();
    const persistedBefore = parseSyncUserStates(storage.values.get(SYNC_STORAGE_KEY) ?? null);
    expect(persistedBefore['user-1']?.outbox).toHaveLength(3);

    const failed = await engine.syncNow();
    expect(failed).toMatchObject({ ok: false, reason: 'error', errorKind: 'network' });
    expect(engine.getSnapshot()).toMatchObject({
      status: 'error',
      pendingCount: 3,
      attempts: 1,
    });
    expect(engine.getSnapshot().error).toMatchObject({ kind: 'network' });
    expect(server.state.programs).toHaveLength(0);
    const persistedFailed = await loadSyncUserState('user-1', storage);
    expect(persistedFailed?.outbox).toHaveLength(3);

    server.setOffline(false);
    const ok = await engine.syncNow();
    expect(ok).toMatchObject({ ok: true, pushed: 3 });
    expect(engine.getSnapshot()).toMatchObject({
      status: 'idle',
      pendingCount: 0,
      error: null,
      attempts: 0,
      retryAt: null,
      lastRunReason: 'manual',
      lastCycle: { pushed: 3, pulled: expect.any(Number) },
    });
    expect(engine.getSnapshot().counters.pushed).toBeGreaterThanOrEqual(3);
    expect(engine.getSnapshot().counters.pulled).toBeGreaterThanOrEqual(0);

    expect(server.state.settings).toEqual([
      {
        user_id: 'user-1',
        theme: 'light',
        sound: false,
        timezone: null,
        reminders_enabled: false,
        reminder_days: [],
        reminder_time: '18:00',
        reminder_program_id: null,
        reminder_session_id: null,
        updated_at: expect.any(String),
        deleted_at: null,
        revision: expect.any(Number),
      },
    ]);
    expect(server.state.programs).toHaveLength(1);
    expect(server.state.programs[0]).toMatchObject({
      user_id: 'user-1',
      client_key: 'prog-1',
      name: 'Mon programme',
      position: 0,
      deleted_at: null,
    });
    expect(server.state.sessions).toHaveLength(1);
    expect(server.state.sessions[0]).toMatchObject({
      client_key: 'session-1',
      name: 'Séance A',
      position: 0,
    });
    expect(server.state.exercises).toHaveLength(1);
    expect(server.state.exercises[0]).toMatchObject({
      client_key: 'ex-1',
      exercise_id: 'squat',
      sets: 4,
      reps: '8',
      rest: 120,
      position: 0,
    });
    expect(server.state.logs).toHaveLength(1);
    expect(server.state.logs[0]).toMatchObject({
      user_id: 'user-1',
      client_key: 's1',
      program_id: 'full-body-maison',
      duration_sec: 900,
    });
    const storedAfter = await loadSyncUserState('user-1', storage);
    expect(storedAfter?.outbox).toEqual([]);
  });

  it('recharge l’outbox après un kill et la pousse avec un nouveau moteur', async () => {
    const storage = createMemoryStorage();
    const server = createFakeSyncServer({ userId: 'user-1' });
    const first = await createHarness({ storage, server });
    server.setOffline(true);

    mutateState((current) => ({
      ...current,
      programs: [localProgram],
    }));
    await first.engine.syncNow();
    await tick();
    expect(await loadSyncUserState('user-1', storage)).toMatchObject({
      outbox: [{ entity: 'program', entityId: 'prog-1', kind: 'upsert' }],
    });

    first.engine.dispose();
    server.setOffline(false);

    const secondFakeAuth = createFakeAuthClient(makeUserSession('user-1'));
    const secondAuth = new AuthService(secondFakeAuth.client);
    await secondAuth.init();
    const second = new SyncEngine({
      client: server.client,
      storage,
      auth: secondAuth,
      debounceMs: 60_000,
      consent: alwaysGrantedConsentGate,
    });
    engines.push(second);
    second.start();
    await settle(second);

    expect(second.getSnapshot()).toMatchObject({ pendingCount: 0, status: 'idle' });
    expect(server.state.programs).toHaveLength(1);
    expect(server.state.programs[0]?.client_key).toBe('prog-1');
    expect(server.state.sessions).toHaveLength(1);
    expect(server.state.exercises).toHaveLength(1);
    expect(secondFakeAuth.getSession).toHaveBeenCalled();
  });

  it('conserve la file en erreur réseau et applique un backoff borné 5 s / 30 s / 2 min', async () => {
    const { engine, server, storage, advanceNow } = await createHarness({
      backoffMs: SYNC_BACKOFF_MS,
    });
    server.setOffline(true);
    mutateState((current) => ({
      ...current,
      settings: { theme: 'light', sound: current.settings.sound },
    }));

    const first = await engine.syncNow();
    expect(first).toMatchObject({ ok: false, errorKind: 'network' });
    const retry1 = engine.getSnapshot().retryAt;
    expect(retry1).toBe(engine.getSnapshot().lastAttemptAt! + 5_000);

    advanceNow(10);
    await engine.syncNow();
    const retry2 = engine.getSnapshot().retryAt;
    expect(engine.getSnapshot().attempts).toBe(2);
    expect(retry2).toBe(engine.getSnapshot().lastAttemptAt! + 30_000);

    advanceNow(10);
    await engine.syncNow();
    const retry3 = engine.getSnapshot().retryAt;
    expect(engine.getSnapshot().attempts).toBe(3);
    expect(retry3).toBe(engine.getSnapshot().lastAttemptAt! + 120_000);

    advanceNow(10);
    await engine.syncNow();
    const retry4 = engine.getSnapshot().retryAt;
    expect(engine.getSnapshot().attempts).toBe(4);
    expect(retry4).toBe(engine.getSnapshot().lastAttemptAt! + 120_000);

    const stored = await loadSyncUserState('user-1', storage);
    expect(stored?.outbox).toHaveLength(1);
    expect(stored?.attempts).toBe(4);

    advanceNow(200_000);
    server.setOffline(false);
    await engine.syncNow();
    expect(engine.getSnapshot()).toMatchObject({
      status: 'idle',
      pendingCount: 0,
      attempts: 0,
      retryAt: null,
      error: null,
    });
    expect(server.state.settings[0]?.theme).toBe('light');
  });

  it('pull fusionne réglages, programmes + enfants et logs sans doublon ni écrasement du local dirty', async () => {
    const { engine, server } = await createHarness();
    const localDirtyProgram: CustomProgram = {
      ...localProgram,
      id: 'prog-remote',
      name: 'Local dirty',
      sessions: [
        {
          id: 'session-1',
          name: 'Séance locale',
          exercises: [{ id: 'ex-1', exerciseId: 'squat', sets: 5, reps: '5', rest: 150 }],
        },
      ],
    };
    server.mocks.updateProgram.mockResolvedValueOnce({
      data: null,
      error: { code: '23502', message: 'not null violation' },
    });
    mutateState((current) => ({
      ...current,
      programs: [localDirtyProgram],
    }));
    expect(engine.getSnapshot().pendingCount).toBe(1);

    server.seedSettings('user-1', { theme: 'light', sound: false });
    server.seedProgram('user-1', {
      client_key: 'prog-remote',
      name: 'Distant',
      sessions: [
        {
          client_key: 'session-distante',
          name: 'Séance distante',
          exercises: [
            {
              client_key: 'ex-distant',
              exercise_id: 'pompes',
              sets: 3,
              reps: '12',
              rest: 60,
            },
          ],
        },
      ],
    });
    server.seedProgram('user-1', {
      client_key: 'prog-other',
      name: 'Autre distant',
      position: 1,
      sessions: [
        {
          client_key: 'session-1',
          name: 'Séance B',
          exercises: [{ client_key: 'ex-1', exercise_id: 'fentes', sets: 3, reps: '10', rest: 90 }],
        },
      ],
    });
    server.seedLog('user-1', {
      client_key: 's-remote',
      started_at: new Date(2_000_000).toISOString(),
      finished_at: new Date(2_900_000).toISOString(),
    });

    const result = await engine.syncNow();
    expect(result).toMatchObject({ ok: false, errorKind: 'validation' });
    expect(engine.getSnapshot()).toMatchObject({
      status: 'error',
      pendingCount: 1,
      error: { kind: 'validation' },
    });

    const state = stateStore.getState();
    expect(state.settings).toEqual({ theme: 'light', sound: false });
    const dirtyProgram = state.programs.find((program) => program.id === 'prog-remote');
    expect(dirtyProgram?.name).toBe('Local dirty');
    expect(dirtyProgram?.sessions[0]?.id).toBe('session-1');
    expect(dirtyProgram?.sessions[0]?.exercises[0]).toMatchObject({
      exerciseId: 'squat',
      sets: 5,
    });
    expect(state.programs).toHaveLength(2);
    const otherProgram = state.programs.find((program) => program.id === 'prog-other');
    expect(otherProgram).toMatchObject({ name: 'Autre distant' });
    expect(otherProgram?.sessions).toEqual([
      {
        id: 'session-1',
        name: 'Séance B',
        exercises: [{ id: 'ex-1', exerciseId: 'fentes', sets: 3, reps: '10', rest: 90 }],
      },
    ]);
    expect(state.history).toHaveLength(1);
    expect(state.history[0]).toMatchObject({ id: 's-remote', programName: 'Full body maison' });

    const ok = await engine.syncNow();
    expect(ok).toMatchObject({ ok: true });
    expect(engine.getSnapshot().pendingCount).toBe(0);
    expect(server.state.programs).toHaveLength(2);
    const pushed = server.state.programs.find((program) => program.client_key === 'prog-remote');
    expect(pushed?.name).toBe('Local dirty');
    const pushedSessions = server.state.sessions.filter(
      (session) => session.program_id === pushed?.id
    );
    expect(pushedSessions.filter((session) => session.deleted_at === null)).toHaveLength(1);
    expect(pushedSessions.find((session) => session.client_key === 'session-1')).toMatchObject({
      deleted_at: null,
      name: 'Séance locale',
    });
    expect(
      pushedSessions.find((session) => session.client_key === 'session-distante')?.deleted_at
    ).not.toBeNull();
    expect(stateStore.getState().programs).toHaveLength(2);
    expect(stateStore.getState().history).toHaveLength(1);
  });

  it('pull n’écrase pas des réglages locaux dirty et pousse la valeur locale après reprise', async () => {
    const { engine, server } = await createHarness();
    server.seedSettings('user-1', { theme: 'light', sound: false });
    mutateState((current) => ({
      ...current,
      settings: { theme: 'light', sound: true },
    }));
    expect(engine.getSnapshot().pendingCount).toBe(1);
    server.mocks.pushUserSettings.mockResolvedValueOnce({
      data: null,
      error: { code: '23514', message: 'check constraint violated' },
    });

    const failed = await engine.syncNow();
    expect(failed).toMatchObject({ ok: false, errorKind: 'validation' });
    expect(stateStore.getState().settings).toEqual({ theme: 'light', sound: true });
    expect(engine.getSnapshot().pendingCount).toBe(1);

    const ok = await engine.syncNow();
    expect(ok).toMatchObject({ ok: true });
    expect(stateStore.getState().settings).toEqual({ theme: 'light', sound: true });
    expect(server.state.settings.find((row) => row.user_id === 'user-1')).toMatchObject({
      theme: 'light',
      sound: true,
    });
    expect(engine.getSnapshot().pendingCount).toBe(0);
  });

  it('client_key garantit l’idempotence : deux syncs et adoption des lignes P1.3 sans doublon', async () => {
    const { engine, server } = await createHarness();

    mutateState((current) => ({
      ...current,
      programs: [localProgram],
      history: [localLog],
    }));
    await engine.syncNow();
    expect(server.state.programs).toHaveLength(1);
    expect(server.state.sessions).toHaveLength(1);
    expect(server.state.exercises).toHaveLength(1);
    expect(server.state.logs).toHaveLength(1);

    mutateState((current) => ({
      ...current,
      programs: [
        {
          ...current.programs[0]!,
          name: 'Mon programme renommé',
          updatedAt: 300,
          sessions: [
            {
              ...current.programs[0]!.sessions[0]!,
              exercises: [
                {
                  ...current.programs[0]!.sessions[0]!.exercises[0]!,
                  sets: 5,
                },
              ],
            },
          ],
        },
      ],
    }));
    await engine.syncNow();
    await engine.syncNow();

    expect(server.state.programs).toHaveLength(1);
    expect(server.state.programs[0]?.name).toBe('Mon programme renommé');
    expect(server.state.sessions).toHaveLength(1);
    expect(server.state.exercises).toHaveLength(1);
    expect(server.state.exercises[0]?.client_key).toBe('ex-1');
    expect(server.state.logs).toHaveLength(1);

    // Lignes importées par P1.3 avant la migration 3 (client_key enfants NULL).
    const seeded = server.seedProgram('user-1', {
      client_key: 'prog-legacy',
      name: 'Programme legacy',
      sessions: [
        {
          client_key: null,
          name: 'Séance A',
          exercises: [{ client_key: null, exercise_id: 'squat', sets: 3, reps: '8', rest: 90 }],
        },
      ],
    });
    mutateState((current) => ({
      ...current,
      programs: [
        ...current.programs,
        {
          id: 'prog-legacy',
          name: 'Programme legacy',
          sessions: [
            {
              id: 'session-1',
              name: 'Séance A',
              exercises: [{ id: 'ex-1', exerciseId: 'squat', sets: 4, reps: '8', rest: 90 }],
            },
          ],
          createdAt: 1,
          updatedAt: 1,
        },
      ],
    }));
    await engine.syncNow();

    const legacySessions = server.state.sessions.filter(
      (session) => session.program_id === seeded.programId
    );
    const legacyExercises = server.state.exercises.filter((exercise) =>
      legacySessions.some((session) => session.id === exercise.session_id)
    );
    expect(legacySessions).toHaveLength(1);
    expect(legacySessions[0]?.client_key).toBe('session-1');
    expect(legacyExercises).toHaveLength(1);
    expect(legacyExercises[0]).toMatchObject({ client_key: 'ex-1', sets: 4 });
    expect(server.state.programs.filter((p) => p.client_key === 'prog-legacy')).toHaveLength(1);
  });

  it('pousse les suppressions locales en tombstones et retire les entités jamais synchronisées', async () => {
    const { engine, server } = await createHarness();
    mutateState((current) => ({
      ...current,
      programs: [localProgram],
      history: [localLog],
    }));
    await engine.syncNow();
    expect(server.state.programs).toHaveLength(1);
    expect(server.state.logs).toHaveLength(1);

    mutateState((current) => ({
      ...current,
      programs: [],
      history: [],
    }));
    expect(engine.getSnapshot().pendingCount).toBe(2);
    const result = await engine.syncNow();
    expect(result).toMatchObject({ ok: true, pushed: 2 });
    expect(server.state.programs[0]?.deleted_at).not.toBeNull();
    expect(server.state.logs[0]?.deleted_at).not.toBeNull();
    expect(engine.getSnapshot().pendingCount).toBe(0);
    const snapshot = stateStore.getState();
    expect(snapshot.programs).toHaveLength(0);
    expect(snapshot.history).toHaveLength(0);
  });

  it('supprime localement un programme jamais synchronisé sans erreur serveur', async () => {
    const { engine, server } = await createHarness({
      initialState: {
        ...defaultAppState(),
        programs: [localProgram],
      },
    });
    expect(server.state.programs).toHaveLength(0);

    mutateState((current) => ({ ...current, programs: [] }));
    expect(engine.getSnapshot().pendingCount).toBe(1);
    const result = await engine.syncNow();
    expect(result).toMatchObject({ ok: true });
    expect(server.state.programs).toHaveLength(0);
    expect(server.mocks.findProgramByClientKey).toHaveBeenCalledWith('user-1', 'prog-1');
    expect(engine.getSnapshot().pendingCount).toBe(0);
  });

  it('retire localement une suppression distante si non dirty et réconcilie la sélection', async () => {
    const { engine, server } = await createHarness();
    mutateState((current) => ({
      ...current,
      programs: [localProgram],
      history: [localLog],
      selectedProgramId: 'prog-1',
      selectedProgramSessionId: 'session-1',
    }));
    await engine.syncNow();
    const program = server.state.programs[0]!;
    const log = server.state.logs[0]!;
    server.tombstoneProgram(program.id);
    server.tombstoneLog(log.id);

    const result = await engine.syncNow();
    expect(result).toMatchObject({ ok: true });
    const state = stateStore.getState();
    expect(state.programs).toHaveLength(0);
    expect(state.history).toHaveLength(0);
    expect(state.selectedProgramId).toBe('full-body-maison');
    expect(state.selectedProgramSessionId).toBeNull();
  });

  it('une suppression distante gagne sur une édition locale dirty (pas de résurrection)', async () => {
    const { engine, server } = await createHarness();
    mutateState((current) => ({
      ...current,
      programs: [localProgram],
    }));
    await engine.syncNow();
    const program = server.state.programs[0]!;
    server.tombstoneProgram(program.id);
    mutateState((current) => ({
      ...current,
      programs: current.programs.map((item) =>
        item.id === 'prog-1' ? { ...item, name: 'Renommé hors ligne', updatedAt: 500 } : item
      ),
    }));
    expect(engine.getSnapshot().pendingCount).toBe(1);

    const result = await engine.syncNow();
    expect(result).toMatchObject({ ok: true });
    const state = stateStore.getState();
    expect(state.programs).toHaveLength(0);
    expect(server.state.programs).toHaveLength(1);
    expect(server.state.programs[0]).toMatchObject({
      deleted_at: expect.any(String),
    });
    expect(engine.getSnapshot().pendingCount).toBe(0);
    expect(engine.getSnapshot().counters.conflicts).toBeGreaterThanOrEqual(1);
  });

  it('pull distant : séance renommée et exercice supprimé (tombstone enfant) appliqués une seule fois', async () => {
    const { engine, server } = await createHarness();
    mutateState((current) => ({
      ...current,
      programs: [localProgram],
      history: [localLog],
    }));
    await engine.syncNow();
    const remoteTime = new Date(2_000_000_000_000).toISOString();

    // Le serveur renomme la séance et supprime logiquement l'exercice.
    server.state.sessions[0]!.name = 'Séance distante';
    server.state.sessions[0]!.updated_at = remoteTime;
    server.state.exercises[0]!.deleted_at = remoteTime;
    server.state.exercises[0]!.updated_at = remoteTime;
    server.touchProgramRemote(server.state.programs[0]!.id);
    await engine.syncNow();

    const state = stateStore.getState();
    expect(state.programs[0]?.sessions[0]?.name).toBe('Séance distante');
    expect(state.programs[0]?.sessions[0]?.exercises).toEqual([]);
    expect(server.state.programs).toHaveLength(1);
  });

  it('la séance active reste strictement locale et n’est jamais écrasée par le pull', async () => {
    const active: ActiveWorkout = {
      programId: 'prog-1',
      programName: 'Mon programme',
      session: 'session-1',
      sessionName: 'Séance A',
      exercises: [PROGRAM.A.exercises[0]],
      startedAt: 5_000,
      currentIndex: 0,
      done: [[false, false, false, false]],
      skipped: [false],
      rest: null,
      hold: null,
    };
    const { engine, server } = await createHarness({
      initialState: {
        ...defaultAppState(),
        programs: [localProgram],
        active,
        selectedProgramId: 'prog-1',
        selectedProgramSessionId: 'session-1',
      },
    });

    // un changement de séance active seule ne crée aucune opération
    mutateState((current) => ({
      ...current,
      active: current.active ? { ...current.active, currentIndex: 0 } : null,
    }));
    const activeOnly: AppState = {
      ...stateStore.getState(),
      active: {
        ...active,
        done: [[true, false, false, false]],
      },
    };
    mutateState(() => activeOnly);
    expect(engine.getSnapshot().pendingCount).toBe(0);

    // un changement distant du programme ciblé ne casse pas la séance active
    server.seedProgram('user-1', {
      client_key: 'prog-1',
      name: 'Distant sans la séance active',
      sessions: [
        {
          client_key: 'session-2',
          name: 'Séance B',
          exercises: [{ client_key: 'ex-1', exercise_id: 'pompes', sets: 3, reps: '10', rest: 60 }],
        },
      ],
    });
    await engine.syncNow();

    const state = stateStore.getState();
    expect(state.active).toEqual(activeOnly.active);
    expect(state.programs[0]?.sessions[0]?.id).toBe('session-1');
    expect(state.selectedProgramSessionId).toBe('session-1');

    mutateState((current) => ({
      ...current,
      settings: { theme: 'light', sound: true },
    }));
    await engine.syncNow();
    expect(server.state.settings[0]?.theme).toBe('light');
    expect(stateStore.getState().active).toEqual(activeOnly.active);
  });

  it('n’envoie jamais la séance active (prédéfinie) même quand elle change', async () => {
    const { engine, server } = await createHarness({
      initialState: { ...defaultAppState(), active: activePresetWorkout() },
    });
    const callsBefore = server.mocks.getServerTime.mock.calls.length;
    mutateState((current) =>
      current.active ? { ...current, active: { ...current.active, skipped: [true] } } : current
    );
    await tick();
    await tick();
    expect(engine.getSnapshot().pendingCount).toBe(0);
    expect(server.mocks.getServerTime.mock.calls.length).toBe(callsBefore);
    expect(stateStore.getState().active?.skipped).toEqual([true]);
    expect(server.state.settings).toHaveLength(0);
    expect(server.state.programs).toHaveLength(0);
    expect(server.state.logs).toHaveLength(0);
  });

  it('verrouille : un seul cycle de synchronisation à la fois', async () => {
    const { engine, server } = await createHarness();
    mutateState((current) => ({
      ...current,
      settings: { theme: 'light', sound: true },
    }));
    const callsBefore = server.mocks.getServerTime.mock.calls.length;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const originalPull = server.mocks.pullWorkoutLogs.getMockImplementation();
    server.mocks.pullWorkoutLogs.mockImplementationOnce(async (ownerId, since) => {
      await gate;
      if (originalPull) return originalPull(ownerId, since);
      return { data: [], error: null };
    });

    const first = engine.syncNow();
    const second = engine.syncNow();
    expect(engine.getSnapshot().status).toBe('syncing');
    release();
    const [resultFirst, resultSecond] = await Promise.all([first, second]);
    expect(resultFirst).toMatchObject({ ok: true });
    expect(resultSecond).toMatchObject({ ok: true });
    expect(server.mocks.getServerTime.mock.calls.length).toBe(callsBefore + 1);
    expect(engine.getSnapshot().status).toBe('idle');
  });

  it('ne déclenche aucun appel sans client ou sans session', async () => {
    const storage = createMemoryStorage();
    const fakeAuth = createFakeAuthClient(makeUserSession('user-1'));
    const auth = new AuthService(fakeAuth.client);
    await auth.init();
    const noClient = new SyncEngine({
      client: null,
      storage,
      auth,
      consent: alwaysGrantedConsentGate,
    });
    engines.push(noClient);
    noClient.start();
    await settle(noClient);
    expect(noClient.getSnapshot().pendingCount).toBe(0);
    await expect(noClient.syncNow()).resolves.toMatchObject({
      ok: false,
      reason: 'unconfigured',
    });
    expect(noClient.getSnapshot().userId).toBeNull();

    const server = createFakeSyncServer({ userId: null });
    const noSession = new SyncEngine({
      client: server.client,
      storage,
      auth,
      consent: alwaysGrantedConsentGate,
    });
    engines.push(noSession);
    noSession.start();
    await settle(noSession, 4);
    expect(noSession.getSnapshot()).toMatchObject({ userId: null, pendingCount: 0 });
    await expect(noSession.syncNow()).resolves.toMatchObject({
      ok: false,
      reason: 'noSession',
    });
    expect(server.mocks.getServerTime).not.toHaveBeenCalled();
    expect(server.mocks.pullPrograms).not.toHaveBeenCalled();
    expect(server.mocks.pushUserSettings).not.toHaveBeenCalled();
  });

  it('isole les états de synchronisation par compte au changement de compte et à la déconnexion', async () => {
    const storage = createMemoryStorage();
    const server = createFakeSyncServer({ userId: 'user-1' });
    const { engine, fakeAuth } = await createHarness({ storage, server, start: false });
    engine.start();
    await settle(engine);
    server.setOffline(true);
    mutateState((current) => ({
      ...current,
      settings: { theme: 'light', sound: true },
    }));
    await engine.syncNow();
    await tick();
    expect((await loadSyncUserState('user-1', storage))?.outbox).toHaveLength(1);

    fakeAuth.emit('SIGNED_OUT', null);
    await settle(engine);
    expect(engine.getSnapshot()).toMatchObject({ userId: null, pendingCount: 0 });
    expect((await loadSyncUserState('user-1', storage))?.outbox).toHaveLength(1);

    // Connexion d'un autre compte : son état démarre à zéro et ne voit pas l'outbox de user-1.
    server.setUserId('user-2');
    server.setOffline(false);
    fakeAuth.getSession.mockResolvedValue({
      data: { session: makeUserSession('user-2') },
      error: null,
    });
    fakeAuth.emit('SIGNED_IN', makeUserSession('user-2'));
    await settle(engine);
    expect(engine.getSnapshot()).toMatchObject({
      userId: 'user-2',
      pendingCount: 0,
      status: 'idle',
    });
    const user2 = await loadSyncUserState('user-2', storage);
    expect(user2?.outbox).toEqual([]);
    expect(server.state.settings.filter((row) => row.user_id === 'user-2')).toHaveLength(0);
    expect((await loadSyncUserState('user-1', storage))?.outbox).toHaveLength(1);

    // Retour sur user-1 : sa file pendant la déconnexion est bien poussée sur son compte.
    server.setUserId('user-1');
    fakeAuth.getSession.mockResolvedValue({
      data: { session: makeUserSession('user-1') },
      error: null,
    });
    fakeAuth.emit('SIGNED_IN', makeUserSession('user-1'));
    await settle(engine);
    expect(engine.getSnapshot()).toMatchObject({
      userId: 'user-1',
      pendingCount: 0,
      status: 'idle',
    });
    expect(server.state.settings.find((row) => row.user_id === 'user-1')?.theme).toBe('light');
    expect(server.state.settings.filter((row) => row.user_id === 'user-2')).toHaveLength(0);
  });

  it('signale une erreur RLS/auth sans perdre la file et réessaie après correction', async () => {
    const { engine, server, storage } = await createHarness();
    mutateState((current) => ({
      ...current,
      settings: { theme: 'dark', sound: false },
    }));
    server.mocks.pushUserSettings.mockResolvedValueOnce({
      data: null,
      error: {
        code: '42501',
        message: 'new row violates row-level security policy for table "user_settings"',
      },
    });
    const failed = await engine.syncNow();
    expect(failed).toMatchObject({
      ok: false,
      reason: 'error',
      errorKind: 'auth',
      error: SYNC_ERROR_MESSAGES.auth,
    });
    expect(engine.getSnapshot()).toMatchObject({
      status: 'error',
      pendingCount: 1,
      error: { kind: 'auth', message: SYNC_ERROR_MESSAGES.auth },
    });
    expect((await loadSyncUserState('user-1', storage))?.outbox).toHaveLength(1);

    const ok = await engine.syncNow();
    expect(ok).toMatchObject({ ok: true });
    expect(engine.getSnapshot().pendingCount).toBe(0);
    expect(server.state.settings[0]?.sound).toBe(false);
  });

  it('relance au retour au premier plan et après un changement d’état (debounce)', async () => {
    const { engine, server } = await createHarness();
    server.setOffline(true);
    mutateState((current) => ({
      ...current,
      settings: { theme: 'light', sound: true },
    }));
    await engine.syncNow();
    expect(engine.getSnapshot().pendingCount).toBe(1);

    server.setOffline(false);
    engine.notifyAppActive();
    await settle(engine);
    expect(engine.getSnapshot()).toMatchObject({ pendingCount: 0, status: 'idle' });
    expect(server.state.settings[0]?.theme).toBe('light');

    const debounced = await createHarness({
      debounceMs: 5,
      storage: createMemoryStorage(),
      server,
    });
    mutateState((current) => ({
      ...current,
      settings: { theme: 'dark', sound: true },
    }));
    expect(debounced.engine.getSnapshot().pendingCount).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 40));
    await settle(debounced.engine, 4);
    expect(debounced.engine.getSnapshot().pendingCount).toBe(0);
    expect(server.state.settings[0]?.theme).toBe('dark');
  });

  it('libellés d’état UI : en attente, syncing, hors ligne, erreur, synchronisé', () => {
    const now = 1_700_000_000_000;
    const base = {
      userId: 'user-1',
      status: 'idle' as const,
      error: null,
      pendingCount: 0,
      lastSyncedAt: null,
      lastAttemptAt: null,
      attempts: 0,
      retryAt: null,
      lastRunReason: null,
      lastCycle: { pushed: 0, pulled: 0, conflicts: 0 },
      counters: { pushed: 0, pulled: 0, conflicts: 0 },
    };
    expect(syncStatusLabel(base, now)).toBe('Pas encore synchronisé');
    expect(syncStatusLabel({ ...base, pendingCount: 2 }, now)).toBe('2 modifications en attente');
    expect(syncStatusLabel({ ...base, pendingCount: 1 }, now)).toBe('1 modification en attente');
    expect(syncStatusLabel({ ...base, status: 'syncing' }, now)).toBe('Synchronisation…');
    expect(
      syncStatusLabel(
        {
          ...base,
          status: 'error',
          pendingCount: 3,
          error: { kind: 'network', message: 'offline', at: now },
        },
        now
      )
    ).toBe('Hors ligne — 3 en attente');
    expect(
      syncStatusLabel(
        {
          ...base,
          status: 'error',
          pendingCount: 3,
          error: { kind: 'auth', message: 'auth', at: now },
        },
        now
      )
    ).toBe('Erreur de synchronisation');
    expect(syncStatusLabel({ ...base, lastSyncedAt: now - 10_000 }, now)).toBe(
      'Synchronisé à l’instant'
    );
    expect(syncStatusLabel({ ...base, lastSyncedAt: now - 120_000 }, now)).toBe(
      'Synchronisé il y a 2 min'
    );
  });

  it('resetUser purge l’état du compte supprimé sans toucher aux autres', async () => {
    const storage = createMemoryStorage();
    const { engine, server } = await createHarness({ storage });
    mutateState((current) => ({
      ...current,
      settings: { theme: 'light', sound: true },
    }));
    await tick();
    expect(
      parseSyncUserStates(storage.values.get(SYNC_STORAGE_KEY) ?? null)['user-1']
    ).toBeDefined();
    server.setOffline(true);
    await engine.syncNow();

    await engine.resetUser('user-1');
    expect(engine.getSnapshot().userId).toBeNull();
    expect(storage.values.has(SYNC_STORAGE_KEY)).toBe(false);
  });

  it('ne pousse pas dans le compte A les modifications locales faites par B (re-base du snapshot)', async () => {
    const storage = createMemoryStorage();
    const server = createFakeSyncServer({ userId: 'user-1' });
    const { engine, fakeAuth } = await createHarness({ storage, server, start: false });
    engine.start();
    await settle(engine);

    // A modifie localement hors ligne : sa file propre contient prog-1.
    server.setOffline(true);
    mutateState((current) => ({ ...current, programs: [localProgram] }));
    await engine.syncNow();
    await tick();
    expect((await loadSyncUserState('user-1', storage))?.outbox).toHaveLength(1);

    fakeAuth.emit('SIGNED_OUT', null);
    await settle(engine);
    await tick();

    // B se connecte sur le même appareil et crée/ajoute ses propres données.
    server.setUserId('user-2');
    server.setOffline(false);
    fakeAuth.getSession.mockResolvedValue({
      data: { session: makeUserSession('user-2') },
      error: null,
    });
    fakeAuth.emit('SIGNED_IN', makeUserSession('user-2'));
    await settle(engine);
    const programB: CustomProgram = {
      ...localProgram,
      id: 'prog-B',
      name: 'Programme B',
    };
    const logB: WorkoutLog = {
      ...localLog,
      id: 's-B',
      startedAt: 5_000_000,
      finishedAt: 5_900_000,
    };
    mutateState((current) => ({
      ...current,
      programs: [...current.programs, programB],
      history: [...current.history, logB],
    }));
    await engine.syncNow();
    await tick();
    expect(
      server.state.programs
        .filter((program) => program.user_id === 'user-2' && program.deleted_at === null)
        .map((program) => program.client_key)
    ).toEqual(['prog-B']);
    expect(server.state.logs.filter((log) => log.user_id === 'user-2')).toHaveLength(1);

    // A se reconnecte : le snapshot est re-base sur l'état local (B inclus) mais
    // seule la clé en attente de A (prog-1) reste dirty et part vers A.
    fakeAuth.emit('SIGNED_OUT', null);
    await settle(engine);
    await tick();
    server.setUserId('user-1');
    fakeAuth.getSession.mockResolvedValue({
      data: { session: makeUserSession('user-1') },
      error: null,
    });
    fakeAuth.emit('SIGNED_IN', makeUserSession('user-1'));
    await settle(engine);
    await engine.syncNow();
    await settle(engine);

    const aPrograms = server.state.programs
      .filter((program) => program.user_id === 'user-1' && program.deleted_at === null)
      .map((program) => program.client_key);
    expect(aPrograms).toEqual(['prog-1']);
    expect(server.state.logs.filter((log) => log.user_id === 'user-1')).toHaveLength(0);
    expect(server.state.settings.filter((row) => row.user_id === 'user-1')).toHaveLength(0);
    expect((await loadSyncUserState('user-1', storage))?.outbox).toEqual([]);
  });

  it('première activation avec user_settings serveur (auto,true) : garde dark local et le pousse', async () => {
    const server = createFakeSyncServer({ userId: 'user-1' });
    server.seedSettings('user-1', { theme: 'auto', sound: true });
    const { engine } = await createHarness({ server });
    await settle(engine);
    await settle(engine);

    expect(stateStore.getState().settings).toEqual({ theme: 'dark', sound: true });
    const row = server.state.settings.find((item) => item.user_id === 'user-1');
    expect(row).toMatchObject({ theme: 'dark', sound: true });
    expect(row?.revision).toBeGreaterThan(1);
    expect(engine.getSnapshot()).toMatchObject({
      status: 'idle',
      pendingCount: 0,
      error: null,
    });
  });

  it('sans RPC serveur : curseur = max(updated_at) - 1 ms, inchangé si aucune ligne', async () => {
    const server = createFakeSyncServer({ userId: 'user-1' });
    server.mocks.getServerTime.mockResolvedValue({
      data: null,
      error: {
        code: 'PGRST202',
        message: 'Could not find the function public.soma_sync_server_time',
      },
    });
    const { engine, storage } = await createHarness({ server });
    expect((await loadSyncUserState('user-1', storage))?.lastPulledAt).toBeNull();

    const logId = server.seedLog('user-1', {
      client_key: 's-remote',
      started_at: new Date(1_000_000).toISOString(),
      finished_at: new Date(1_900_000).toISOString(),
    });
    const updatedAt = server.state.logs.find((log) => log.id === logId)?.updated_at ?? '';
    await engine.syncNow();
    const expectedCursor = new Date(Date.parse(updatedAt) - 1).toISOString();
    expect((await loadSyncUserState('user-1', storage))?.lastPulledAt).toBe(expectedCursor);
    expect(stateStore.getState().history.filter((log) => log.id === 's-remote')).toHaveLength(1);

    server.mocks.pullWorkoutLogs.mockResolvedValueOnce({ data: [], error: null });
    await engine.syncNow();
    expect((await loadSyncUserState('user-1', storage))?.lastPulledAt).toBe(expectedCursor);
  });

  it('diffère le tombstone distant du programme actif puis l’applique après la séance', async () => {
    const active: ActiveWorkout = {
      programId: 'prog-1',
      programName: 'Mon programme',
      session: 'session-1',
      sessionName: 'Séance A',
      exercises: [PROGRAM.A.exercises[0]],
      startedAt: 5_000,
      currentIndex: 0,
      done: [[false, false, false, false]],
      skipped: [false],
      rest: null,
      hold: null,
    };
    const server = createFakeSyncServer({ userId: 'user-1' });
    const { engine, storage } = await createHarness({
      server,
      initialState: {
        ...defaultAppState(),
        programs: [localProgram],
        active,
        selectedProgramId: 'prog-1',
        selectedProgramSessionId: 'session-1',
      },
    });
    const seeded = server.seedProgram('user-1', {
      client_key: 'prog-1',
      name: 'Mon programme',
      sessions: [
        {
          client_key: 'session-1',
          name: 'Séance A',
          exercises: [{ client_key: 'ex-1', exercise_id: 'squat', sets: 4, reps: '8', rest: 120 }],
        },
      ],
    });
    await engine.syncNow();

    server.tombstoneProgram(seeded.programId);
    const before = await loadSyncUserState('user-1', storage);
    await engine.syncNow();
    const deferred = await loadSyncUserState('user-1', storage);
    expect(stateStore.getState().programs.some((program) => program.id === 'prog-1')).toBe(true);
    expect(deferred?.deferredProgramKeys).toEqual(['prog-1']);
    expect(deferred?.lastPulledAt).toBe(before?.lastPulledAt);
    expect(engine.getSnapshot()).toMatchObject({ status: 'idle', error: null });

    mutateState((current) => ({ ...current, active: null }));
    await tick();
    await engine.syncNow();
    const after = await loadSyncUserState('user-1', storage);
    expect(stateStore.getState().programs).toHaveLength(0);
    expect(stateStore.getState().selectedProgramId).toBe('full-body-maison');
    expect(after?.deferredProgramKeys).toEqual([]);
    expect(after?.lastPulledAt).not.toBe(before?.lastPulledAt);
  });

  it('conserve une modification locale faite pendant un push en vol et la pousse au cycle suivant', async () => {
    const { engine, server, storage } = await createHarness();
    mutateState((current) => ({
      ...current,
      settings: { theme: 'light', sound: true },
    }));
    let releaseFirst: () => void = () => undefined;
    let releaseSecond: () => void = () => undefined;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const secondGate = new Promise<void>((resolve) => {
      releaseSecond = resolve;
    });
    let pushCall = 0;
    const originalPush = server.mocks.pushUserSettings.getMockImplementation();
    server.mocks.pushUserSettings.mockImplementation(async (row) => {
      pushCall += 1;
      if (pushCall === 1) await firstGate;
      else if (pushCall === 2) await secondGate;
      if (!originalPush) return { data: null, error: null };
      return originalPush(row);
    });

    const firstRun = engine.syncNow();
    for (
      let index = 0;
      index < 30 && server.mocks.pushUserSettings.mock.calls.length < 1;
      index += 1
    ) {
      await tick();
    }
    mutateState((current) => ({
      ...current,
      settings: { theme: 'dark', sound: false },
    }));
    expect(engine.getSnapshot().pendingCount).toBe(1);
    releaseFirst();
    expect(await firstRun).toMatchObject({ ok: true });

    for (
      let index = 0;
      index < 30 && server.mocks.pushUserSettings.mock.calls.length < 2;
      index += 1
    ) {
      await tick();
    }
    expect(server.mocks.pushUserSettings.mock.calls.length).toBeGreaterThanOrEqual(2);
    const storedDuringSecond = await loadSyncUserState('user-1', storage);
    expect(storedDuringSecond?.outbox).toHaveLength(1);
    expect(storedDuringSecond?.outbox[0]).toMatchObject({
      entity: 'settings',
      entityId: 'settings',
      kind: 'upsert',
    });
    expect(server.state.settings[0]?.theme).toBe('light');

    releaseSecond();
    for (let index = 0; index < 60; index += 1) {
      await tick();
      if (
        engine.getSnapshot().pendingCount === 0 &&
        engine.getSnapshot().status === 'idle' &&
        server.state.settings[0]?.theme === 'dark'
      ) {
        break;
      }
    }
    expect(server.state.settings[0]).toMatchObject({ theme: 'dark', sound: false });
    expect(engine.getSnapshot()).toMatchObject({ status: 'idle', pendingCount: 0, error: null });
    expect((await loadSyncUserState('user-1', storage))?.outbox).toEqual([]);
  });

  it('tronque l’historique fusionné à MAX_HISTORY sans créer de suppression', async () => {
    const { engine, server } = await createHarness();
    for (let index = 0; index < 105; index += 1) {
      server.seedLog('user-1', {
        client_key: `s-cap-${index}`,
        started_at: new Date(1_000_000 + index * 10_000).toISOString(),
        finished_at: new Date(1_900_000 + index * 10_000).toISOString(),
      });
    }
    await engine.syncNow();
    const history = stateStore.getState().history;
    expect(history).toHaveLength(MAX_HISTORY);
    expect(history[0]?.id).toBe('s-cap-104');
    expect(history[MAX_HISTORY - 1]?.id).toBe('s-cap-5');
    expect(engine.getSnapshot()).toMatchObject({ status: 'idle', pendingCount: 0, error: null });

    await engine.syncNow();
    expect(stateStore.getState().history).toHaveLength(MAX_HISTORY);
    expect(engine.getSnapshot()).toMatchObject({ status: 'idle', pendingCount: 0, error: null });
  });

  it('tombstones distants simultanés : le dirty local est retiré (suppression gagne), non-dirty aussi', async () => {
    const { engine, server } = await createHarness();
    const secondProgram: CustomProgram = { ...localProgram, id: 'prog-2', name: 'Programme 2' };
    mutateState((current) => ({
      ...current,
      programs: [localProgram, secondProgram],
    }));
    await engine.syncNow();
    for (const program of server.state.programs) server.tombstoneProgram(program.id);

    mutateState((current) => ({
      ...current,
      programs: current.programs.map((program) =>
        program.id === 'prog-1' ? { ...program, name: 'Dirty local', updatedAt: 999 } : program
      ),
    }));
    expect(engine.getSnapshot().pendingCount).toBe(1);

    const first = await engine.syncNow();
    expect(first).toMatchObject({ ok: true });
    const state = stateStore.getState();
    expect(state.programs).toHaveLength(0);
    expect(engine.getSnapshot()).toMatchObject({
      status: 'idle',
      pendingCount: 0,
      retryAt: null,
      error: null,
    });
    expect(engine.getSnapshot().counters.conflicts).toBeGreaterThanOrEqual(1);
    expect(server.state.programs.every((program) => program.deleted_at !== null)).toBe(true);
  });

  it('validation : entité bloquée persistée, aucun retry automatique, réessai manuel seulement', async () => {
    const { engine, server, storage } = await createHarness();
    mutateState((current) => ({
      ...current,
      settings: { theme: 'light', sound: true },
    }));
    server.mocks.pushUserSettings.mockResolvedValueOnce({
      data: null,
      error: { code: '23514', message: 'check constraint violated' },
    });
    const failed = await engine.syncNow();
    expect(failed).toMatchObject({ ok: false, errorKind: 'validation' });
    expect(engine.getSnapshot()).toMatchObject({
      status: 'error',
      pendingCount: 1,
      retryAt: null,
      error: { kind: 'validation', entity: 'settings', entityId: 'settings' },
    });
    await tick();
    const stored = await loadSyncUserState('user-1', storage);
    expect(stored?.lastError).toMatchObject({
      kind: 'validation',
      entity: 'settings',
      entityId: 'settings',
    });
    expect(stored?.retryAt).toBeNull();

    const callsBefore = server.mocks.getServerTime.mock.calls.length;
    mutateState((current) => ({
      ...current,
      settings: { theme: 'dark', sound: false },
    }));
    engine.notifyAppActive();
    await tick();
    await tick();
    expect(server.mocks.getServerTime.mock.calls.length).toBe(callsBefore);
    expect(server.mocks.pushUserSettings).toHaveBeenCalledTimes(1);

    const ok = await engine.syncNow();
    expect(ok).toMatchObject({ ok: true });
    expect(engine.getSnapshot()).toMatchObject({
      status: 'idle',
      pendingCount: 0,
      error: null,
      retryAt: null,
    });
    expect(server.state.settings[0]).toMatchObject({ theme: 'dark', sound: false });
  });

  it('merge de plus de 20 programmes : tronque explicitement sans erreur bloquante', async () => {
    const { engine, server } = await createHarness();
    for (let index = 0; index < 21; index += 1) {
      server.seedProgram('user-1', {
        client_key: `prog-extra-${index}`,
        name: `Programme ${index}`,
        position: index,
        sessions: [
          {
            client_key: 'session-1',
            name: 'Séance A',
            exercises: [{ client_key: 'ex-1', exercise_id: 'squat', sets: 3, reps: '8', rest: 60 }],
          },
        ],
      });
    }
    const result = await engine.syncNow();
    expect(result).toMatchObject({ ok: true });
    expect(stateStore.getState().programs).toHaveLength(20);
    expect(engine.getSnapshot()).toMatchObject({ status: 'idle', pendingCount: 0, error: null });

    await engine.syncNow();
    expect(stateStore.getState().programs).toHaveLength(20);
    expect(engine.getSnapshot()).toMatchObject({ status: 'idle', pendingCount: 0, error: null });
  });
});
