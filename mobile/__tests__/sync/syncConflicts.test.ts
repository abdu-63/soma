import type { Session } from '@supabase/supabase-js';

import { AuthService } from '@/auth';
import {
  PROGRAM,
  defaultAppState,
  type ActiveWorkout,
  type AppState,
  type CustomProgram,
  type WorkoutLog,
} from '@/domain';
import { StateRepository, StateStore } from '@/storage';
import { SYNC_ERROR_MESSAGES, SyncEngine, loadSyncUserState } from '@/sync';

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
  for (let index = 0; index < 120; index += 1) {
    await tick();
    const snapshot = engine.getSnapshot();
    if (snapshot.userId && snapshot.status !== 'syncing') {
      for (let extra = 0; extra < minTicks; extra += 1) await tick();
      if (engine.getSnapshot().status !== 'syncing') return;
    }
  }
}

const engines: SyncEngine[] = [];

interface DeviceOptions {
  initialState?: AppState;
  nowStart?: number;
  backoffMs?: readonly number[];
}

async function createDevice(
  server: ReturnType<typeof createFakeSyncServer>,
  options: DeviceOptions = {}
) {
  const storage = createMemoryStorage();
  const store = new StateStore(new StateRepository(storage));
  const initial = options.initialState ?? defaultAppState();
  store.setState(initial);
  await store.flush();
  const fakeAuth = createFakeAuthClient(makeUserSession('user-1'));
  const auth = new AuthService(fakeAuth.client);
  await auth.init();
  let nowMs = options.nowStart ?? 1_700_000_000_000;
  const engine = new SyncEngine({
    client: server.client,
    storage,
    store,
    auth,
    now: () => nowMs,
    debounceMs: 60_000,
    backoffMs: options.backoffMs ?? [1_000, 2_000, 3_000],
    consent: alwaysGrantedConsentGate,
  });
  engines.push(engine);
  engine.start();
  await settle(engine);
  return {
    engine,
    store,
    storage,
    auth,
    fakeAuth,
    mutate: (mutator: (current: AppState) => AppState) => {
      store.setState(mutator);
    },
    advanceNow: (ms: number) => {
      nowMs += ms;
    },
    getNow: () => nowMs,
  };
}

const baseProgram: CustomProgram = {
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

function activeWorkoutFor(program: CustomProgram, sessionId: string): ActiveWorkout {
  const session = program.sessions.find((candidate) => candidate.id === sessionId)!;
  return {
    programId: program.id,
    programName: program.name,
    session: session.id,
    sessionName: session.name,
    exercises: [PROGRAM.A.exercises[0]],
    startedAt: 5_000,
    currentIndex: 0,
    done: [[false, false, false, false]],
    skipped: [false],
    rest: null,
    hold: null,
  };
}

describe('SyncEngine — P1.4b conflits, tombstones et purge deux appareils', () => {
  afterEach(async () => {
    while (engines.length > 0) {
      engines.pop()?.dispose();
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
    jest.restoreAllMocks();
  });

  it('édition concurrente des réglages : dernier horodatage gagne, convergence et conflit compté', async () => {
    const server = createFakeSyncServer({ userId: 'user-1' });
    server.seedSettings('user-1', { theme: 'dark', sound: true });
    const deviceA = await createDevice(server);
    const deviceB = await createDevice(server);
    expect(deviceA.store.getState().settings).toEqual({ theme: 'dark', sound: true });
    expect(deviceB.store.getState().settings).toEqual({ theme: 'dark', sound: true });

    server.setOffline(true);
    deviceA.advanceNow(1_000);
    deviceA.mutate((current) => ({
      ...current,
      settings: { theme: 'light', sound: false },
    }));
    deviceB.advanceNow(60_000);
    deviceB.mutate((current) => ({
      ...current,
      settings: { theme: 'dark', sound: false },
    }));
    expect(deviceA.engine.getSnapshot().pendingCount).toBe(1);
    expect(deviceB.engine.getSnapshot().pendingCount).toBe(1);

    server.setOffline(false);
    expect(await deviceA.engine.syncNow()).toMatchObject({ ok: true });
    const resultB = await deviceB.engine.syncNow();
    expect(resultB).toMatchObject({ ok: true });
    expect(deviceB.engine.getSnapshot().lastCycle.conflicts).toBeGreaterThanOrEqual(1);
    expect(deviceB.engine.getSnapshot().counters.conflicts).toBeGreaterThanOrEqual(1);

    await deviceA.engine.syncNow();
    await deviceB.engine.syncNow();

    expect(deviceA.store.getState().settings).toEqual({ theme: 'dark', sound: false });
    expect(deviceB.store.getState().settings).toEqual({ theme: 'dark', sound: false });
    expect(server.state.settings.find((row) => row.user_id === 'user-1')).toMatchObject({
      theme: 'dark',
      sound: false,
    });
    expect(deviceA.engine.getSnapshot()).toMatchObject({
      status: 'idle',
      pendingCount: 0,
      error: null,
    });
    expect(deviceB.engine.getSnapshot()).toMatchObject({
      status: 'idle',
      pendingCount: 0,
      error: null,
    });
  });

  it('édition concurrente d’un même programme : fusion sans doublon ni écrasement d’un enfant non modifié', async () => {
    const server = createFakeSyncServer({ userId: 'user-1' });
    const deviceA = await createDevice(server);
    deviceA.mutate((current) => ({ ...current, programs: [baseProgram] }));
    await deviceA.engine.syncNow();
    const deviceB = await createDevice(server);
    expect(deviceB.store.getState().programs).toHaveLength(1);

    server.setOffline(true);
    deviceA.advanceNow(1_000);
    deviceA.mutate((current) => ({
      ...current,
      programs: current.programs.map((program) => ({
        ...program,
        name: 'Nom A',
        updatedAt: 300,
        sessions: program.sessions.map((session) => ({
          ...session,
          exercises: session.exercises.map((exercise) =>
            exercise.id === 'ex-1' ? { ...exercise, sets: 5 } : exercise
          ),
        })),
      })),
    }));
    deviceB.advanceNow(60_000);
    deviceB.mutate((current) => ({
      ...current,
      programs: current.programs.map((program) => ({
        ...program,
        name: 'Nom B',
        updatedAt: 400,
        sessions: [
          ...program.sessions,
          {
            id: 'session-2',
            name: 'Séance B',
            exercises: [{ id: 'ex-2', exerciseId: 'pompes', sets: 3, reps: '10', rest: 60 }],
          },
        ],
      })),
    }));

    server.setOffline(false);
    expect(await deviceA.engine.syncNow()).toMatchObject({ ok: true });
    const resultB = await deviceB.engine.syncNow();
    expect(resultB).toMatchObject({ ok: true });
    expect(deviceB.engine.getSnapshot().lastCycle.conflicts).toBeGreaterThanOrEqual(1);
    await deviceA.engine.syncNow();
    await deviceB.engine.syncNow();

    const stateA = deviceA.store.getState();
    const stateB = deviceB.store.getState();
    expect(stateA.programs).toHaveLength(1);
    expect(stateB.programs).toHaveLength(1);
    const programA = stateA.programs[0]!;
    const programB = stateB.programs[0]!;
    expect(programA.name).toBe('Nom B');
    expect(programB.name).toBe('Nom B');
    expect(programA.sessions.map((session) => session.name)).toEqual(['Séance A', 'Séance B']);
    expect(programB.sessions.map((session) => session.name)).toEqual(['Séance A', 'Séance B']);
    // L'édition distante des séries (A) n'est pas écrasée par l'enfant local non modifié (B).
    expect(programA.sessions[0]?.exercises[0]).toMatchObject({ id: 'ex-1', sets: 5 });
    expect(programB.sessions[0]?.exercises[0]).toMatchObject({ id: 'ex-1', sets: 5 });
    expect(programA.sessions[1]?.exercises).toEqual([
      { id: 'ex-2', exerciseId: 'pompes', sets: 3, reps: '10', rest: 60 },
    ]);
    expect(programB.sessions[1]?.exercises).toEqual([
      { id: 'ex-2', exerciseId: 'pompes', sets: 3, reps: '10', rest: 60 },
    ]);
    const serverSessions = server.state.sessions.filter((session) => session.deleted_at === null);
    expect(serverSessions).toHaveLength(2);
    expect(server.state.exercises.filter((exercise) => exercise.deleted_at === null)).toHaveLength(
      2
    );
    expect(deviceA.engine.getSnapshot()).toMatchObject({ pendingCount: 0, error: null });
    expect(deviceB.engine.getSnapshot()).toMatchObject({ pendingCount: 0, error: null });
  });

  it('suppression sur A puis resynchronisation : supprimé partout, jamais ressuscité même si B a édité', async () => {
    const server = createFakeSyncServer({ userId: 'user-1' });
    const deviceA = await createDevice(server);
    deviceA.mutate((current) => ({ ...current, programs: [baseProgram] }));
    await deviceA.engine.syncNow();
    const deviceB = await createDevice(server);
    expect(deviceB.store.getState().programs).toHaveLength(1);

    // B édite hors ligne, A supprime et pousse le tombstone.
    deviceB.mutate((current) => ({
      ...current,
      programs: current.programs.map((program) => ({
        ...program,
        name: 'Édition B concurrente',
        updatedAt: 900,
      })),
    }));
    deviceA.mutate((current) => ({ ...current, programs: [] }));
    expect(await deviceA.engine.syncNow()).toMatchObject({ ok: true });
    expect(server.state.programs).toHaveLength(1);
    expect(server.state.programs[0]?.deleted_at).not.toBeNull();

    // B pousse son édition dirty : le tombstone distant gagne, aucun écrasement serveur.
    const resultB = await deviceB.engine.syncNow();
    expect(resultB).toMatchObject({ ok: true });
    expect(deviceB.engine.getSnapshot().counters.conflicts).toBeGreaterThanOrEqual(1);
    expect(deviceB.store.getState().programs).toHaveLength(0);
    expect(server.state.programs).toHaveLength(1);
    expect(server.state.programs[0]).toMatchObject({
      name: 'Mon programme',
      deleted_at: expect.any(String),
    });

    // Resynchronisations suivantes : rien ne réapparaît.
    await deviceA.engine.syncNow();
    await deviceB.engine.syncNow();
    await deviceB.engine.syncNow();
    expect(deviceA.store.getState().programs).toHaveLength(0);
    expect(deviceB.store.getState().programs).toHaveLength(0);
    expect(server.state.programs).toHaveLength(1);
    expect(server.state.programs[0]?.deleted_at).not.toBeNull();
    expect(deviceB.engine.getSnapshot()).toMatchObject({ pendingCount: 0, error: null });
  });

  it('purge des tombstones anciens (serveur + reprise complète locale si curseur > rétention)', async () => {
    const server = createFakeSyncServer({ userId: 'user-1' });
    const deviceA = await createDevice(server);
    deviceA.mutate((current) => ({ ...current, programs: [baseProgram] }));
    await deviceA.engine.syncNow();
    const deviceB = await createDevice(server);
    expect(deviceB.store.getState().programs).toHaveLength(1);

    deviceA.mutate((current) => ({ ...current, programs: [] }));
    await deviceA.engine.syncNow();
    const tombstone = server.state.programs[0];
    expect(tombstone?.deleted_at).not.toBeNull();

    // 31 jours plus tard : la purge serveur supprime physiquement le tombstone.
    const dayMs = 24 * 60 * 60 * 1000;
    server.advanceClock(31 * dayMs);
    await deviceA.engine.syncNow();
    expect(server.state.programs).toHaveLength(0);

    // B est resté hors ligne > 30 jours : pull complet, l'entité locale purge-recovery est retirée.
    await deviceB.engine.syncNow();
    expect(server.state.programs).toHaveLength(0);
    expect(deviceB.store.getState().programs).toHaveLength(0);
    const storedB = await loadSyncUserState('user-1', deviceB.storage);
    expect(storedB?.snapshot.programs).toEqual({});
    expect(storedB?.bases.programs).toEqual({});
    expect(deviceB.engine.getSnapshot()).toMatchObject({ pendingCount: 0, error: null });

    // Une synchro supplémentaire ne ressuscite toujours rien.
    await deviceB.engine.syncNow();
    expect(server.state.programs).toHaveLength(0);
    expect(deviceB.store.getState().programs).toHaveLength(0);
  });

  it('purge recovery : une édition locale dirty d’une entité supprimée et purgée est retirée', async () => {
    const server = createFakeSyncServer({ userId: 'user-1' });
    const deviceA = await createDevice(server);
    deviceA.mutate((current) => ({ ...current, programs: [baseProgram] }));
    await deviceA.engine.syncNow();
    const deviceB = await createDevice(server);
    expect(deviceB.store.getState().programs).toHaveLength(1);

    // B édite hors ligne puis reste hors ligne très longtemps.
    deviceB.mutate((current) => ({
      ...current,
      programs: current.programs.map((program) => ({
        ...program,
        name: 'Édition très ancienne',
        updatedAt: 950,
      })),
    }));

    deviceA.mutate((current) => ({ ...current, programs: [] }));
    await deviceA.engine.syncNow();
    const dayMs = 24 * 60 * 60 * 1000;
    server.advanceClock(31 * dayMs);
    await deviceA.engine.syncNow();
    expect(server.state.programs).toHaveLength(0);

    const resultB = await deviceB.engine.syncNow();
    expect(resultB).toMatchObject({ ok: true });
    expect(deviceB.engine.getSnapshot().counters.conflicts).toBeGreaterThanOrEqual(1);
    expect(deviceB.store.getState().programs).toHaveLength(0);
    expect(deviceB.engine.getSnapshot().pendingCount).toBe(0);
    expect(server.state.programs).toHaveLength(0);
  });

  it('programme actif différé : tombstone distant appliqué automatiquement à la fin de la séance', async () => {
    const server = createFakeSyncServer({ userId: 'user-1' });
    const deviceA = await createDevice(server);
    deviceA.mutate((current) => ({ ...current, programs: [baseProgram] }));
    await deviceA.engine.syncNow();
    const deviceB = await createDevice(server);
    expect(deviceB.store.getState().programs).toHaveLength(1);

    const active = activeWorkoutFor(baseProgram, 'session-1');
    deviceB.mutate((current) => ({
      ...current,
      active,
      selectedProgramId: 'prog-1',
      selectedProgramSessionId: 'session-1',
    }));

    deviceA.mutate((current) => ({ ...current, programs: [] }));
    await deviceA.engine.syncNow();
    expect(server.state.programs[0]?.deleted_at).not.toBeNull();

    await deviceB.engine.syncNow();
    expect(deviceB.store.getState().programs).toHaveLength(1);
    expect(deviceB.store.getState().active).toEqual(active);
    const deferred = await loadSyncUserState('user-1', deviceB.storage);
    expect(deferred?.deferredProgramKeys).toEqual(['prog-1']);

    // Fin de séance : le changement différé est rejoué automatiquement (sans syncNow manuel).
    deviceB.mutate((current) => ({ ...current, active: null }));
    await settle(deviceB.engine, 6);
    await tick();
    await settle(deviceB.engine, 6);

    const stateB = deviceB.store.getState();
    expect(stateB.active).toBeNull();
    expect(stateB.programs).toHaveLength(0);
    expect(stateB.selectedProgramId).toBe('full-body-maison');
    expect(stateB.selectedProgramSessionId).toBeNull();
    const after = await loadSyncUserState('user-1', deviceB.storage);
    expect(after?.deferredProgramKeys).toEqual([]);
  });

  it('programme actif différé : mise à jour distante (séance active retirée) appliquée après la séance', async () => {
    const server = createFakeSyncServer({ userId: 'user-1' });
    const deviceA = await createDevice(server);
    deviceA.mutate((current) => ({ ...current, programs: [baseProgram] }));
    await deviceA.engine.syncNow();
    const deviceB = await createDevice(server);
    expect(deviceB.store.getState().programs).toHaveLength(1);

    const active = activeWorkoutFor(baseProgram, 'session-1');
    deviceB.mutate((current) => ({
      ...current,
      active,
      selectedProgramId: 'prog-1',
      selectedProgramSessionId: 'session-1',
    }));

    // A retire la séance active et ajoute une autre séance.
    deviceA.mutate((current) => ({
      ...current,
      programs: current.programs.map((program) => ({
        ...program,
        updatedAt: 500,
        sessions: [
          {
            id: 'session-2',
            name: 'Séance B',
            exercises: [{ id: 'ex-2', exerciseId: 'pompes', sets: 3, reps: '10', rest: 60 }],
          },
        ],
      })),
    }));
    await deviceA.engine.syncNow();

    await deviceB.engine.syncNow();
    expect(deviceB.store.getState().programs[0]?.sessions[0]?.id).toBe('session-1');
    expect(deviceB.store.getState().active).toEqual(active);
    expect((await loadSyncUserState('user-1', deviceB.storage))?.deferredProgramKeys).toEqual([
      'prog-1',
    ]);

    deviceB.mutate((current) => ({ ...current, active: null }));
    await settle(deviceB.engine, 6);
    await tick();
    await settle(deviceB.engine, 6);

    const stateB = deviceB.store.getState();
    expect(stateB.programs[0]?.sessions.map((session) => session.name)).toEqual(['Séance B']);
    expect(stateB.selectedProgramId).toBe('prog-1');
    expect(stateB.selectedProgramSessionId).toBe('session-2');
    expect((await loadSyncUserState('user-1', deviceB.storage))?.deferredProgramKeys).toEqual([]);
  });

  it('collision de nom de séance entre deux appareils : renommage suffixé déterministe et convergent', async () => {
    const server = createFakeSyncServer({ userId: 'user-1' });
    const deviceA = await createDevice(server);
    deviceA.mutate((current) => ({ ...current, programs: [baseProgram] }));
    await deviceA.engine.syncNow();
    const deviceB = await createDevice(server);
    expect(deviceB.store.getState().programs).toHaveLength(1);

    server.setOffline(true);
    deviceA.mutate((current) => ({
      ...current,
      programs: current.programs.map((program) => ({
        ...program,
        sessions: [
          ...program.sessions,
          {
            id: 'session-A',
            name: 'Séance C',
            exercises: [{ id: 'ex-A', exerciseId: 'pompes', sets: 3, reps: '10', rest: 60 }],
          },
        ],
      })),
    }));
    deviceB.mutate((current) => ({
      ...current,
      programs: current.programs.map((program) => ({
        ...program,
        sessions: [
          ...program.sessions,
          {
            id: 'session-B',
            name: 'Séance C',
            exercises: [{ id: 'ex-B', exerciseId: 'fentes', sets: 3, reps: '12', rest: 60 }],
          },
        ],
      })),
    }));

    server.setOffline(false);
    expect(await deviceA.engine.syncNow()).toMatchObject({ ok: true });
    const resultB = await deviceB.engine.syncNow();
    expect(resultB).toMatchObject({ ok: true });
    expect(deviceB.engine.getSnapshot().lastCycle.conflicts).toBeGreaterThanOrEqual(1);
    await deviceA.engine.syncNow();
    await deviceB.engine.syncNow();

    const sessionsA = deviceA.store.getState().programs[0]!.sessions;
    const sessionsB = deviceB.store.getState().programs[0]!.sessions;
    expect(sessionsA.map((session) => session.name).sort()).toEqual(
      ['Séance A', 'Séance C', 'Séance C (2)'].sort()
    );
    expect(sessionsB.map((session) => session.name).sort()).toEqual(
      ['Séance A', 'Séance C', 'Séance C (2)'].sort()
    );
    expect(sessionsA.map((session) => session.id).sort()).toEqual(
      ['session-1', 'session-A', 'session-B'].sort()
    );
    expect(sessionsB.map((session) => session.id).sort()).toEqual(
      ['session-1', 'session-A', 'session-B'].sort()
    );
    const activeServerSessions = server.state.sessions.filter(
      (session) => session.deleted_at === null
    );
    expect(activeServerSessions).toHaveLength(3);
    expect(
      new Set(activeServerSessions.map((session) => session.name.trim().toLowerCase())).size
    ).toBe(3);
    expect(deviceA.engine.getSnapshot()).toMatchObject({ pendingCount: 0, error: null });
    expect(deviceB.engine.getSnapshot()).toMatchObject({ pendingCount: 0, error: null });
  });

  it('collision d’exercise_id entre deux appareils sur une même séance : fusion déterministe sans doublon', async () => {
    const server = createFakeSyncServer({ userId: 'user-1' });
    const deviceA = await createDevice(server);
    deviceA.mutate((current) => ({ ...current, programs: [baseProgram] }));
    await deviceA.engine.syncNow();
    const deviceB = await createDevice(server);
    expect(deviceB.store.getState().programs).toHaveLength(1);

    server.setOffline(true);
    deviceA.mutate((current) => ({
      ...current,
      programs: current.programs.map((program) => ({
        ...program,
        sessions: program.sessions.map((session) => ({
          ...session,
          exercises: [
            ...session.exercises,
            { id: 'ex-A', exerciseId: 'pompes', sets: 3, reps: '10', rest: 60 },
          ],
        })),
      })),
    }));
    deviceA.advanceNow(1_000);
    deviceB.advanceNow(60_000);
    deviceB.mutate((current) => ({
      ...current,
      programs: current.programs.map((program) => ({
        ...program,
        sessions: program.sessions.map((session) => ({
          ...session,
          exercises: [
            ...session.exercises,
            { id: 'ex-B', exerciseId: 'pompes', sets: 4, reps: '12', rest: 90 },
          ],
        })),
      })),
    }));

    server.setOffline(false);
    expect(await deviceA.engine.syncNow()).toMatchObject({ ok: true });
    const resultB = await deviceB.engine.syncNow();
    expect(resultB).toMatchObject({ ok: true });
    expect(deviceB.engine.getSnapshot().lastCycle.conflicts).toBeGreaterThanOrEqual(1);
    await deviceA.engine.syncNow();
    await deviceB.engine.syncNow();

    const exercisesA = deviceA.store.getState().programs[0]!.sessions[0]!.exercises;
    const exercisesB = deviceB.store.getState().programs[0]!.sessions[0]!.exercises;
    expect(exercisesA).toHaveLength(2);
    expect(exercisesB).toHaveLength(2);
    const pompesA = exercisesA.find((exercise) => exercise.exerciseId === 'pompes');
    const pompesB = exercisesB.find((exercise) => exercise.exerciseId === 'pompes');
    expect(pompesA).toMatchObject({ id: 'ex-A', sets: 4, reps: '12', rest: 90 });
    expect(pompesB).toMatchObject({ id: 'ex-A', sets: 4, reps: '12', rest: 90 });
    expect(
      server.state.exercises.filter(
        (exercise) => exercise.deleted_at === null && exercise.exercise_id === 'pompes'
      )
    ).toHaveLength(1);
    expect(deviceA.engine.getSnapshot()).toMatchObject({ pendingCount: 0, error: null });
    expect(deviceB.engine.getSnapshot()).toMatchObject({ pendingCount: 0, error: null });
  });

  it('programme actif différé : tombstone distante gagne sur une édition locale dirty après la séance', async () => {
    const server = createFakeSyncServer({ userId: 'user-1' });
    const deviceA = await createDevice(server);
    deviceA.mutate((current) => ({ ...current, programs: [baseProgram] }));
    await deviceA.engine.syncNow();
    const deviceB = await createDevice(server);
    expect(deviceB.store.getState().programs).toHaveLength(1);

    const active = activeWorkoutFor(baseProgram, 'session-1');
    deviceB.mutate((current) => ({
      ...current,
      active,
      selectedProgramId: 'prog-1',
      selectedProgramSessionId: 'session-1',
    }));
    deviceB.mutate((current) => ({
      ...current,
      programs: current.programs.map((program) => ({
        ...program,
        name: 'Édition locale pendant séance',
        updatedAt: 999,
      })),
    }));
    expect(deviceB.engine.getSnapshot().pendingCount).toBe(1);

    deviceA.mutate((current) => ({ ...current, programs: [] }));
    await deviceA.engine.syncNow();
    expect(server.state.programs[0]?.deleted_at).not.toBeNull();

    await deviceB.engine.syncNow();
    expect(deviceB.store.getState().programs).toHaveLength(1);
    expect(deviceB.store.getState().active).toEqual(active);
    expect(deviceB.engine.getSnapshot().pendingCount).toBe(1);
    expect((await loadSyncUserState('user-1', deviceB.storage))?.deferredProgramKeys).toEqual([
      'prog-1',
    ]);

    deviceB.mutate((current) => ({ ...current, active: null }));
    await settle(deviceB.engine, 8);
    await tick();
    await settle(deviceB.engine, 8);

    const stateB = deviceB.store.getState();
    expect(stateB.active).toBeNull();
    expect(stateB.programs).toHaveLength(0);
    expect(stateB.selectedProgramId).toBe('full-body-maison');
    expect(deviceB.engine.getSnapshot().pendingCount).toBe(0);
    expect(deviceB.engine.getSnapshot().counters.conflicts).toBeGreaterThanOrEqual(1);
    expect(server.state.programs).toHaveLength(1);
    expect(server.state.programs[0]?.deleted_at).not.toBeNull();
  });

  it('historique et isolation des comptes restent respectés après conflits (pas de doublon)', async () => {
    const server = createFakeSyncServer({ userId: 'user-1' });
    const deviceA = await createDevice(server);
    const logs: WorkoutLog[] = [];
    for (let index = 0; index < 3; index += 1) {
      logs.push({
        id: `s-${index}`,
        programId: 'full-body-maison',
        programName: 'Full body maison',
        session: 'A',
        sessionName: 'Séance A',
        startedAt: 1_000 + index * 100,
        finishedAt: 2_000 + index * 100,
        durationSec: 900,
        setsDone: 10,
        setsTotal: 12,
        exercisesDone: 4,
        exercisesTotal: 5,
        skipped: 1,
      });
    }
    deviceA.mutate((current) => ({ ...current, history: logs }));
    await deviceA.engine.syncNow();
    const deviceB = await createDevice(server);
    expect(deviceB.store.getState().history).toHaveLength(3);
    // Suppression distante d'un log non dirty : retiré localement, sans doublon.
    deviceA.mutate((current) => ({
      ...current,
      history: current.history.filter((log) => log.id !== 's-1'),
    }));
    await deviceA.engine.syncNow();
    await deviceB.engine.syncNow();
    expect(
      deviceB.store
        .getState()
        .history.map((log) => log.id)
        .sort()
    ).toEqual(['s-0', 's-2']);
    expect(new Set(deviceB.store.getState().history.map((log) => log.id)).size).toBe(2);
    // Isolation : les données d'un autre compte ne fuitent pas.
    expect(server.state.logs.filter((log) => log.user_id === 'user-2')).toHaveLength(0);
    expect(server.state.logs.filter((log) => log.user_id === 'user-1')).toHaveLength(3);
  });

  it('ids déterministes session-2/ex-2, même nom : création concurrente arbitrée par horodatage', async () => {
    const server = createFakeSyncServer({ userId: 'user-1' });
    const deviceA = await createDevice(server);
    deviceA.mutate((current) => ({ ...current, programs: [baseProgram] }));
    await deviceA.engine.syncNow();
    const deviceB = await createDevice(server);
    expect(deviceB.store.getState().programs).toHaveLength(1);

    deviceA.mutate((current) => ({
      ...current,
      programs: current.programs.map((program) => ({
        ...program,
        sessions: [
          ...program.sessions,
          {
            id: 'session-2',
            name: 'Séance B',
            exercises: [{ id: 'ex-2', exerciseId: 'squat', sets: 3, reps: '8', rest: 90 }],
          },
        ],
      })),
    }));
    deviceA.advanceNow(1_000);
    deviceB.advanceNow(60_000);
    deviceB.mutate((current) => ({
      ...current,
      programs: current.programs.map((program) => ({
        ...program,
        sessions: [
          ...program.sessions,
          {
            id: 'session-2',
            name: 'Séance B',
            exercises: [{ id: 'ex-2', exerciseId: 'squat', sets: 5, reps: '6', rest: 100 }],
          },
        ],
      })),
    }));

    expect(await deviceA.engine.syncNow()).toMatchObject({ ok: true });
    const resultB = await deviceB.engine.syncNow();
    expect(resultB).toMatchObject({ ok: true });
    expect(deviceB.engine.getSnapshot().lastCycle.conflicts).toBeGreaterThanOrEqual(2);
    await deviceA.engine.syncNow();
    await deviceB.engine.syncNow();

    const programA = deviceA.store.getState().programs[0]!;
    const programB = deviceB.store.getState().programs[0]!;
    expect(programA.sessions.map((session) => session.id)).toEqual(['session-1', 'session-2']);
    expect(programB.sessions.map((session) => session.id)).toEqual(['session-1', 'session-2']);
    expect(programA.sessions[1]?.exercises).toEqual([
      { id: 'ex-2', exerciseId: 'squat', sets: 5, reps: '6', rest: 100 },
    ]);
    expect(programB.sessions[1]?.exercises).toEqual([
      { id: 'ex-2', exerciseId: 'squat', sets: 5, reps: '6', rest: 100 },
    ]);
    expect(server.state.sessions.filter((session) => session.deleted_at === null)).toHaveLength(2);
    expect(server.state.exercises.filter((exercise) => exercise.deleted_at === null)).toHaveLength(
      2
    );
    expect(deviceA.engine.getSnapshot()).toMatchObject({ pendingCount: 0, error: null });
    expect(deviceB.engine.getSnapshot()).toMatchObject({ pendingCount: 0, error: null });
  });

  it('ids déterministes session-2 avec des noms différents : les deux séances sont conservées', async () => {
    const server = createFakeSyncServer({ userId: 'user-1' });
    const deviceA = await createDevice(server);
    deviceA.mutate((current) => ({ ...current, programs: [baseProgram] }));
    await deviceA.engine.syncNow();
    const deviceB = await createDevice(server);
    expect(deviceB.store.getState().programs).toHaveLength(1);

    deviceA.mutate((current) => ({
      ...current,
      programs: current.programs.map((program) => ({
        ...program,
        sessions: [
          ...program.sessions,
          {
            id: 'session-2',
            name: 'Séance B',
            exercises: [{ id: 'ex-2', exerciseId: 'squat', sets: 3, reps: '8', rest: 90 }],
          },
        ],
      })),
    }));
    deviceB.mutate((current) => ({
      ...current,
      programs: current.programs.map((program) => ({
        ...program,
        sessions: [
          ...program.sessions,
          {
            id: 'session-2',
            name: 'Séance C',
            exercises: [{ id: 'ex-2', exerciseId: 'pompes', sets: 3, reps: '10', rest: 60 }],
          },
        ],
      })),
    }));

    expect(await deviceA.engine.syncNow()).toMatchObject({ ok: true });
    const resultB = await deviceB.engine.syncNow();
    expect(resultB).toMatchObject({ ok: true });
    expect(deviceB.engine.getSnapshot().lastCycle.conflicts).toBeGreaterThanOrEqual(1);
    await deviceA.engine.syncNow();
    await deviceB.engine.syncNow();

    const namesA = deviceA.store
      .getState()
      .programs[0]!.sessions.map((session) => session.name)
      .sort();
    const namesB = deviceB.store
      .getState()
      .programs[0]!.sessions.map((session) => session.name)
      .sort();
    expect(namesA).toEqual(['Séance A', 'Séance B', 'Séance C'].sort());
    expect(namesB).toEqual(['Séance A', 'Séance B', 'Séance C'].sort());
    const serverSessions = server.state.sessions.filter((session) => session.deleted_at === null);
    expect(serverSessions).toHaveLength(3);
    expect(serverSessions.map((session) => session.client_key).sort()).toEqual(
      ['session-1', 'session-2', 'session-2~2'].sort()
    );
    expect(deviceA.engine.getSnapshot()).toMatchObject({ pendingCount: 0, error: null });
    expect(deviceB.engine.getSnapshot()).toMatchObject({ pendingCount: 0, error: null });
  });

  it('suppression locale d’un programme pendant sa séance active : un seul cycle, pas de boucle', async () => {
    const server = createFakeSyncServer({ userId: 'user-1' });
    const device = await createDevice(server);
    device.mutate((current) => ({ ...current, programs: [baseProgram] }));
    await device.engine.syncNow();
    const before = await loadSyncUserState('user-1', device.storage);
    expect(before?.deferredProgramKeys).toEqual([]);

    const active = activeWorkoutFor(baseProgram, 'session-1');
    device.mutate((current) => ({
      ...current,
      active,
      selectedProgramId: 'prog-1',
      selectedProgramSessionId: 'session-1',
    }));
    device.mutate((current) => ({ ...current, programs: [] }));
    expect(device.engine.getSnapshot().pendingCount).toBe(1);

    const result = await device.engine.syncNow();
    expect(result).toMatchObject({ ok: true });
    const afterDeferred = await loadSyncUserState('user-1', device.storage);
    expect(afterDeferred?.deferredProgramKeys).toEqual(['prog-1']);
    expect(afterDeferred?.lastPulledAt).toBe(before?.lastPulledAt);
    expect(afterDeferred?.outbox).toHaveLength(1);
    expect(device.engine.getSnapshot()).toMatchObject({
      status: 'idle',
      pendingCount: 1,
      counters: { conflicts: 0 },
    });
    expect(server.state.programs[0]?.deleted_at).toBeNull();
    const callsAfter = server.mocks.getServerTime.mock.calls.length;
    await settle(device.engine, 6);
    for (let index = 0; index < 10; index += 1) await tick();
    expect(server.mocks.getServerTime.mock.calls.length).toBe(callsAfter);
    expect(device.engine.getSnapshot().counters.conflicts).toBe(0);

    device.mutate((current) => ({ ...current, active: null }));
    await settle(device.engine, 8);
    await tick();
    await settle(device.engine, 8);
    expect(device.store.getState().programs).toHaveLength(0);
    expect(device.store.getState().active).toBeNull();
    expect(device.engine.getSnapshot()).toMatchObject({
      status: 'idle',
      pendingCount: 0,
      error: null,
      counters: { conflicts: 0 },
    });
    const after = await loadSyncUserState('user-1', device.storage);
    expect(after?.deferredProgramKeys).toEqual([]);
    expect(after?.lastPulledAt).not.toBe(before?.lastPulledAt);
    expect(server.state.programs[0]?.deleted_at).not.toBeNull();
  });

  it('résurrection après purge : édition pendant un push dont le pull échoue, puis tombstone purgé', async () => {
    const server = createFakeSyncServer({ userId: 'user-1' });
    const deviceA = await createDevice(server, { backoffMs: [600_000] });
    deviceA.mutate((current) => ({ ...current, programs: [baseProgram] }));
    await deviceA.engine.syncNow();
    const deviceB = await createDevice(server);
    expect(deviceB.store.getState().programs).toHaveLength(1);

    // A pousse « Edit 1 » mais le pull échoue : la base est effacée, le marqueur synced reste.
    server.mocks.pullPrograms.mockResolvedValueOnce({
      data: [],
      error: { status: 0, message: 'Network request failed' },
    });
    deviceA.mutate((current) => ({
      ...current,
      programs: current.programs.map((program) => ({
        ...program,
        name: 'Edit 1',
        updatedAt: 300,
      })),
    }));
    const failed = await deviceA.engine.syncNow();
    expect(failed).toMatchObject({ ok: false, errorKind: 'network' });
    const storedAfterFailure = await loadSyncUserState('user-1', deviceA.storage);
    expect(storedAfterFailure?.bases.programs['prog-1']).toBeUndefined();
    expect(storedAfterFailure?.bases.syncedPrograms['prog-1']).toBe(true);

    // A modifie encore localement (dirty) ; B supprime le programme et le serveur purge > 30 j.
    deviceA.mutate((current) => ({
      ...current,
      programs: current.programs.map((program) => ({
        ...program,
        name: 'Edit 2',
        updatedAt: 400,
      })),
    }));
    expect(deviceA.engine.getSnapshot().pendingCount).toBe(1);
    deviceB.mutate((current) => ({ ...current, programs: [] }));
    await deviceB.engine.syncNow();
    expect(server.state.programs[0]?.deleted_at).not.toBeNull();
    const dayMs = 24 * 60 * 60 * 1000;
    server.advanceClock(31 * dayMs);
    await deviceB.engine.syncNow();
    expect(server.state.programs).toHaveLength(0);

    const resultA = await deviceA.engine.syncNow();
    expect(resultA).toMatchObject({ ok: true });
    expect(server.state.programs).toHaveLength(0);
    expect(deviceA.store.getState().programs).toHaveLength(0);
    expect(deviceA.engine.getSnapshot()).toMatchObject({
      status: 'idle',
      pendingCount: 0,
      error: null,
    });
    expect(deviceA.engine.getSnapshot().counters.conflicts).toBeGreaterThanOrEqual(1);
  });

  it('limite de 10 séances : un 10e enfant concurrent est plafonné avec conflit, sans validation bloquante', async () => {
    const server = createFakeSyncServer({ userId: 'user-1' });
    const programWith9Sessions: CustomProgram = {
      id: 'prog-1',
      name: 'Mon programme',
      sessions: Array.from({ length: 9 }, (_, index) => ({
        id: `session-${index + 1}`,
        name: `Séance ${index + 1}`,
        exercises: [{ id: 'ex-1', exerciseId: 'squat', sets: 4, reps: '8', rest: 120 }],
      })),
      createdAt: 100,
      updatedAt: 200,
    };
    const deviceA = await createDevice(server);
    deviceA.mutate((current) => ({ ...current, programs: [programWith9Sessions] }));
    await deviceA.engine.syncNow();
    const deviceB = await createDevice(server);
    expect(deviceB.store.getState().programs[0]?.sessions).toHaveLength(9);

    deviceA.mutate((current) => ({
      ...current,
      programs: current.programs.map((program) => ({
        ...program,
        sessions: [
          ...program.sessions,
          {
            id: 'session-10',
            name: 'Séance B',
            exercises: [{ id: 'ex-1', exerciseId: 'squat', sets: 3, reps: '8', rest: 90 }],
          },
        ],
      })),
    }));
    deviceB.mutate((current) => ({
      ...current,
      programs: current.programs.map((program) => ({
        ...program,
        sessions: [
          ...program.sessions,
          {
            id: 'session-10',
            name: 'Séance C',
            exercises: [{ id: 'ex-1', exerciseId: 'pompes', sets: 3, reps: '10', rest: 60 }],
          },
        ],
      })),
    }));

    expect(await deviceA.engine.syncNow()).toMatchObject({ ok: true });
    const resultB = await deviceB.engine.syncNow();
    expect(resultB).toMatchObject({ ok: true });
    expect(deviceB.engine.getSnapshot()).toMatchObject({
      status: 'idle',
      pendingCount: 0,
      error: null,
    });
    expect(deviceB.engine.getSnapshot().lastCycle.conflicts).toBeGreaterThanOrEqual(1);
    const serverActiveSessions = server.state.sessions.filter(
      (session) => session.deleted_at === null
    );
    expect(serverActiveSessions).toHaveLength(10);
    const sessionsB = deviceB.store.getState().programs[0]!.sessions;
    expect(sessionsB).toHaveLength(10);
    expect(sessionsB.some((session) => session.name === 'Séance C')).toBe(false);
    await deviceA.engine.syncNow();
    expect(deviceA.store.getState().programs[0]!.sessions).toHaveLength(10);
  });

  it('limite de 15 exercices : un 15e exercice concurrent est plafonné avec conflit', async () => {
    const server = createFakeSyncServer({ userId: 'user-1' });
    const programWith14Exercises: CustomProgram = {
      id: 'prog-1',
      name: 'Mon programme',
      sessions: [
        {
          id: 'session-1',
          name: 'Séance A',
          exercises: Array.from({ length: 14 }, (_, index) => ({
            id: `ex-${index + 1}`,
            exerciseId: `e${index + 1}`,
            sets: 4,
            reps: '8',
            rest: 120,
          })),
        },
      ],
      createdAt: 100,
      updatedAt: 200,
    };
    const deviceA = await createDevice(server);
    deviceA.mutate((current) => ({ ...current, programs: [programWith14Exercises] }));
    await deviceA.engine.syncNow();
    const deviceB = await createDevice(server);
    expect(deviceB.store.getState().programs[0]?.sessions[0]?.exercises).toHaveLength(14);

    deviceA.mutate((current) => ({
      ...current,
      programs: current.programs.map((program) => ({
        ...program,
        sessions: program.sessions.map((session) => ({
          ...session,
          exercises: [
            ...session.exercises,
            { id: 'ex-15', exerciseId: 'pompes', sets: 3, reps: '10', rest: 60 },
          ],
        })),
      })),
    }));
    deviceB.mutate((current) => ({
      ...current,
      programs: current.programs.map((program) => ({
        ...program,
        sessions: program.sessions.map((session) => ({
          ...session,
          exercises: [
            ...session.exercises,
            { id: 'ex-15', exerciseId: 'fentes', sets: 3, reps: '12', rest: 60 },
          ],
        })),
      })),
    }));

    expect(await deviceA.engine.syncNow()).toMatchObject({ ok: true });
    const resultB = await deviceB.engine.syncNow();
    expect(resultB).toMatchObject({ ok: true });
    expect(deviceB.engine.getSnapshot()).toMatchObject({
      status: 'idle',
      pendingCount: 0,
      error: null,
    });
    expect(deviceB.engine.getSnapshot().lastCycle.conflicts).toBeGreaterThanOrEqual(1);
    expect(server.state.exercises.filter((exercise) => exercise.deleted_at === null)).toHaveLength(
      15
    );
    const exercisesB = deviceB.store.getState().programs[0]!.sessions[0]!.exercises;
    expect(exercisesB).toHaveLength(15);
    expect(exercisesB.some((exercise) => exercise.exerciseId === 'fentes')).toBe(false);
  });

  it('toutes les séances tombstonées à distance : tombstone programme poussé, pas de conflit infini', async () => {
    const server = createFakeSyncServer({ userId: 'user-1' });
    const deviceA = await createDevice(server);
    deviceA.mutate((current) => ({ ...current, programs: [baseProgram] }));
    await deviceA.engine.syncNow();
    const deviceB = await createDevice(server);
    expect(deviceB.store.getState().programs).toHaveLength(1);

    // Tombstone distant de la seule séance (sans toucher au programme).
    const session = server.state.sessions[0]!;
    const timestamp = new Date(server.getClockMs() + 1_000).toISOString();
    server.advanceClock(1_000);
    session.deleted_at = timestamp;
    session.updated_at = timestamp;
    session.revision += 1;
    const programRow = server.state.programs.find((item) => item.id === session.program_id)!;
    programRow.updated_at = timestamp;
    programRow.revision += 1;

    deviceB.mutate((current) => ({
      ...current,
      programs: current.programs.map((program) => ({
        ...program,
        name: 'Édition locale sur programme vidé',
        updatedAt: 500,
      })),
    }));
    const result = await deviceB.engine.syncNow();
    expect(result).toMatchObject({ ok: true });
    expect(deviceB.store.getState().programs).toHaveLength(0);
    expect(deviceB.engine.getSnapshot()).toMatchObject({
      status: 'idle',
      pendingCount: 0,
      error: null,
    });
    expect(deviceB.engine.getSnapshot().counters.conflicts).toBeGreaterThanOrEqual(1);
    expect(programRow.deleted_at).not.toBeNull();
  });

  it('23514 sur course de quota de séances : relance plafonnée, conflit compté, pas de blocage', async () => {
    const server = createFakeSyncServer({ userId: 'user-1' });
    const programWith9Sessions: CustomProgram = {
      id: 'prog-1',
      name: 'Mon programme',
      sessions: Array.from({ length: 9 }, (_, index) => ({
        id: `session-${index + 1}`,
        name: `Séance ${index + 1}`,
        exercises: [{ id: 'ex-1', exerciseId: 'squat', sets: 4, reps: '8', rest: 120 }],
      })),
      createdAt: 100,
      updatedAt: 200,
    };
    const device = await createDevice(server);
    device.mutate((current) => ({ ...current, programs: [programWith9Sessions] }));
    await device.engine.syncNow();
    device.mutate((current) => ({
      ...current,
      programs: current.programs.map((program) => ({
        ...program,
        sessions: [
          ...program.sessions,
          {
            id: 'session-10',
            name: 'Séance locale',
            exercises: [{ id: 'ex-1', exerciseId: 'squat', sets: 3, reps: '8', rest: 90 }],
          },
        ],
      })),
    }));

    server.mocks.insertProgramSession.mockImplementationOnce(async (row) => {
      // Simule une insertion concurrente entre le fetch et l'insert : 10e séance déjà prise.
      server.state.sessions.push({
        id: 'srv-race-session',
        program_id: row.program_id,
        client_key: 'session-race',
        name: 'Séance distante',
        position: 9,
        updated_at: new Date(server.getClockMs()).toISOString(),
        deleted_at: null,
        revision: 1,
      });
      return {
        data: null,
        error: { code: '23514', message: 'check constraint "max 10 séances" violated' },
      };
    });

    const result = await device.engine.syncNow();
    expect(result).toMatchObject({ ok: true });
    expect(device.engine.getSnapshot()).toMatchObject({
      status: 'idle',
      pendingCount: 0,
      error: null,
    });
    expect(device.engine.getSnapshot().lastCycle.conflicts).toBeGreaterThanOrEqual(1);
    expect(server.state.sessions.filter((session) => session.deleted_at === null)).toHaveLength(10);
    const sessions = device.store.getState().programs[0]!.sessions;
    expect(sessions).toHaveLength(10);
    expect(sessions.some((session) => session.name === 'Séance locale')).toBe(false);
    expect(sessions.some((session) => session.name === 'Séance distante')).toBe(true);
  });

  it('limite de 20 programmes : le 20e programme concurrent renvoie un conflit explicite', async () => {
    const server = createFakeSyncServer({ userId: 'user-1' });
    for (let index = 0; index < 19; index += 1) {
      server.seedProgram('user-1', {
        client_key: `prog-${index + 1}`,
        name: `Programme ${index + 1}`,
        position: index,
        sessions: [
          {
            client_key: 'session-1',
            name: 'Séance A',
            exercises: [
              { client_key: 'ex-1', exercise_id: 'squat', sets: 4, reps: '8', rest: 120 },
            ],
          },
        ],
      });
    }
    const deviceA = await createDevice(server);
    const deviceB = await createDevice(server);
    expect(deviceA.store.getState().programs).toHaveLength(19);
    expect(deviceB.store.getState().programs).toHaveLength(19);

    const newProgram = (id: string, name: string): CustomProgram => ({
      id,
      name,
      sessions: [
        {
          id: 'session-1',
          name: 'Séance A',
          exercises: [{ id: 'ex-1', exerciseId: 'squat', sets: 4, reps: '8', rest: 120 }],
        },
      ],
      createdAt: 100,
      updatedAt: 200,
    });
    deviceA.mutate((current) => ({
      ...current,
      programs: [...current.programs, newProgram('prog-A', 'Programme A')],
    }));
    deviceB.mutate((current) => ({
      ...current,
      programs: [...current.programs, newProgram('prog-B', 'Programme B')],
    }));

    expect(await deviceA.engine.syncNow()).toMatchObject({ ok: true });
    expect(
      server.state.programs.filter(
        (program) => program.user_id === 'user-1' && program.deleted_at === null
      )
    ).toHaveLength(20);

    const resultB = await deviceB.engine.syncNow();
    expect(resultB).toMatchObject({
      ok: false,
      errorKind: 'validation',
      error: SYNC_ERROR_MESSAGES.conflict,
    });
    expect(deviceB.engine.getSnapshot()).toMatchObject({
      status: 'error',
      pendingCount: 1,
      retryAt: null,
      error: {
        kind: 'validation',
        message: SYNC_ERROR_MESSAGES.conflict,
        entity: 'program',
        entityId: 'prog-B',
      },
    });
    expect(
      server.state.programs.filter(
        (program) => program.user_id === 'user-1' && program.deleted_at === null
      )
    ).toHaveLength(20);
  });

  it('épuise 4 tentatives CAS : réglages, log et programme bloqués en conflit visible', async () => {
    // Réglages
    {
      const server = createFakeSyncServer({ userId: 'user-1' });
      server.seedSettings('user-1', { theme: 'dark', sound: true });
      const device = await createDevice(server);
      server.mocks.pushUserSettings.mockResolvedValue({
        data: { updated: false, revision: null, updated_at: null },
        error: null,
      });
      device.advanceNow(60_000);
      device.mutate((current) => ({
        ...current,
        settings: { theme: 'light', sound: false },
      }));
      const result = await device.engine.syncNow();
      expect(result).toMatchObject({
        ok: false,
        errorKind: 'validation',
        error: SYNC_ERROR_MESSAGES.conflict,
      });
      expect(device.engine.getSnapshot()).toMatchObject({
        status: 'error',
        pendingCount: 1,
        retryAt: null,
        error: {
          kind: 'validation',
          message: SYNC_ERROR_MESSAGES.conflict,
          entity: 'settings',
          entityId: 'settings',
        },
      });
      expect(server.mocks.pushUserSettings).toHaveBeenCalledTimes(4);
    }
    // Log
    {
      const server = createFakeSyncServer({ userId: 'user-1' });
      const device = await createDevice(server);
      const log: WorkoutLog = {
        id: 's-log',
        programId: 'full-body-maison',
        programName: 'Full body maison',
        session: 'A',
        sessionName: 'Séance A',
        startedAt: 1_000,
        finishedAt: 2_000,
        durationSec: 900,
        setsDone: 10,
        setsTotal: 12,
        exercisesDone: 4,
        exercisesTotal: 5,
        skipped: 1,
      };
      device.mutate((current) => ({ ...current, history: [log] }));
      await device.engine.syncNow();
      server.mocks.updateWorkoutLog.mockResolvedValue({
        data: { updated: false, revision: null, updated_at: null },
        error: null,
      });
      device.mutate((current) => ({
        ...current,
        history: current.history.map((item) =>
          item.id === 's-log' ? { ...item, setsDone: 11 } : item
        ),
      }));
      const result = await device.engine.syncNow();
      expect(result).toMatchObject({
        ok: false,
        errorKind: 'validation',
        error: SYNC_ERROR_MESSAGES.conflict,
      });
      expect(device.engine.getSnapshot()).toMatchObject({
        status: 'error',
        pendingCount: 1,
        retryAt: null,
        error: {
          kind: 'validation',
          message: SYNC_ERROR_MESSAGES.conflict,
          entity: 'log',
          entityId: 's-log',
        },
      });
      expect(server.mocks.updateWorkoutLog).toHaveBeenCalledTimes(4);
    }
    // Programme
    {
      const server = createFakeSyncServer({ userId: 'user-1' });
      const device = await createDevice(server);
      device.mutate((current) => ({ ...current, programs: [baseProgram] }));
      await device.engine.syncNow();
      server.mocks.updateProgram.mockResolvedValue({
        data: { updated: false, revision: null, updated_at: null },
        error: null,
      });
      device.mutate((current) => ({
        ...current,
        programs: current.programs.map((program) => ({
          ...program,
          name: 'Conflit persistant',
          updatedAt: 300,
        })),
      }));
      const result = await device.engine.syncNow();
      expect(result).toMatchObject({
        ok: false,
        errorKind: 'validation',
        error: SYNC_ERROR_MESSAGES.conflict,
      });
      expect(device.engine.getSnapshot()).toMatchObject({
        status: 'error',
        pendingCount: 1,
        retryAt: null,
        error: {
          kind: 'validation',
          message: SYNC_ERROR_MESSAGES.conflict,
          entity: 'program',
          entityId: 'prog-1',
        },
      });
      expect(server.mocks.updateProgram).toHaveBeenCalledTimes(4);
    }
  });

  it('réglages : serveur gagne si local plus ancien ou à égalité d’horodatage', async () => {
    const offsets = [-1, 0];
    for (const offset of offsets) {
      const server = createFakeSyncServer({ userId: 'user-1' });
      server.seedSettings('user-1', { theme: 'dark', sound: true });
      const device = await createDevice(server);
      server.seedSettings('user-1', { theme: 'light', sound: true });
      const serverUpdatedMs = Date.parse(server.state.settings[0]!.updated_at);
      device.advanceNow(serverUpdatedMs - device.getNow() + offset);
      device.mutate((current) => ({
        ...current,
        settings: { theme: 'dark', sound: false },
      }));
      const result = await device.engine.syncNow();
      expect(result).toMatchObject({ ok: true });
      if (result.ok) expect(result.conflicts).toBeGreaterThanOrEqual(1);
      expect(device.store.getState().settings).toEqual({ theme: 'light', sound: true });
      expect(device.engine.getSnapshot()).toMatchObject({
        status: 'idle',
        pendingCount: 0,
        error: null,
      });
      expect(device.engine.getSnapshot().lastCycle.conflicts).toBeGreaterThanOrEqual(1);
    }
  });

  it('conflit sur un log entre deux appareils : le plus récent gagne et les deux convergent', async () => {
    const server = createFakeSyncServer({ userId: 'user-1' });
    const log: WorkoutLog = {
      id: 's-log',
      programId: 'full-body-maison',
      programName: 'Full body maison',
      session: 'A',
      sessionName: 'Séance A',
      startedAt: 1_000,
      finishedAt: 2_000,
      durationSec: 900,
      setsDone: 10,
      setsTotal: 12,
      exercisesDone: 4,
      exercisesTotal: 5,
      skipped: 1,
    };
    const deviceA = await createDevice(server);
    deviceA.mutate((current) => ({ ...current, history: [log] }));
    await deviceA.engine.syncNow();
    const deviceB = await createDevice(server);
    expect(deviceB.store.getState().history).toHaveLength(1);

    deviceA.advanceNow(1_000);
    deviceA.mutate((current) => ({
      ...current,
      history: current.history.map((item) =>
        item.id === 's-log' ? { ...item, setsDone: 9 } : item
      ),
    }));
    deviceB.advanceNow(60_000);
    deviceB.mutate((current) => ({
      ...current,
      history: current.history.map((item) =>
        item.id === 's-log' ? { ...item, setsDone: 8 } : item
      ),
    }));

    expect(await deviceA.engine.syncNow()).toMatchObject({ ok: true });
    const resultB = await deviceB.engine.syncNow();
    expect(resultB).toMatchObject({ ok: true });
    expect(deviceB.engine.getSnapshot().lastCycle.conflicts).toBeGreaterThanOrEqual(1);
    await deviceA.engine.syncNow();

    expect(deviceA.store.getState().history[0]?.setsDone).toBe(8);
    expect(deviceB.store.getState().history[0]?.setsDone).toBe(8);
    expect(server.state.logs[0]?.sets_done).toBe(8);
    expect(deviceB.engine.getSnapshot()).toMatchObject({ pendingCount: 0, error: null });
  });

  it('sans RPC d’horloge serveur : pas de purge recovery (pull incrémental conservé)', async () => {
    const server = createFakeSyncServer({ userId: 'user-1' });
    const deviceA = await createDevice(server);
    deviceA.mutate((current) => ({ ...current, programs: [baseProgram] }));
    await deviceA.engine.syncNow();
    const deviceB = await createDevice(server);
    expect(deviceB.store.getState().programs).toHaveLength(1);

    deviceA.mutate((current) => ({ ...current, programs: [] }));
    await deviceA.engine.syncNow();
    const dayMs = 24 * 60 * 60 * 1000;
    server.advanceClock(31 * dayMs);
    await deviceA.engine.syncNow();
    expect(server.state.programs).toHaveLength(0);

    const originalGetServerTime = server.mocks.getServerTime.getMockImplementation();
    server.mocks.getServerTime.mockResolvedValue({
      data: null,
      error: { code: 'PGRST202', message: 'Could not find the function soma_sync_server_time' },
    });
    const storedBefore = await loadSyncUserState('user-1', deviceB.storage);
    server.mocks.pullPrograms.mockClear();
    await deviceB.engine.syncNow();
    expect(server.mocks.pullPrograms).toHaveBeenCalledWith(
      'user-1',
      storedBefore?.lastPulledAt ?? null
    );
    expect(deviceB.store.getState().programs).toHaveLength(1);
    if (originalGetServerTime) server.mocks.getServerTime.mockImplementation(originalGetServerTime);
  });
});
