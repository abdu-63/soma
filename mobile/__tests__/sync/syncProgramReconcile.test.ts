import type { CloudProgramAggregateRow, CloudProgramSessionRow } from '@/cloud';

import type { ProgramPayload } from '@/sync';
import {
  reconcileProgramAggregate,
  uniqueChildKey,
  uniqueSessionName,
} from '@/sync/syncProgramReconcile';
import type { SyncProgramBase } from '@/sync';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
  },
}));

const SERVER_TIME = '2026-12-26T10:00:00.000Z';
const SERVER_TIME_MS = Date.parse(SERVER_TIME);

function localSession(
  clientKey: string,
  name: string,
  exercises: {
    clientKey: string;
    exerciseId?: string;
    sets?: number;
    reps?: string;
    rest?: number;
  }[] = [],
  position = 0
) {
  return {
    clientKey,
    name,
    position,
    exercises: exercises.map((exercise, index) => ({
      clientKey: exercise.clientKey,
      exercise_id: exercise.exerciseId ?? 'squat',
      sets: exercise.sets ?? 4,
      reps: exercise.reps ?? '8',
      rest: exercise.rest ?? 120,
      position: index,
    })),
  };
}

function payload(
  sessions: ReturnType<typeof localSession>[],
  name = 'Mon programme',
  position = 0
): ProgramPayload {
  return {
    program: { user_id: 'user-1', client_key: 'prog-1', name, position },
    sessions,
    fingerprint: 'fp-local',
  };
}

function serverSession(
  id: string,
  input: {
    clientKey: string | null;
    name: string;
    position?: number;
    revision?: number;
    updatedAt?: string;
    deletedAt?: string | null;
    exercises?: {
      id: string;
      clientKey: string | null;
      exerciseId?: string;
      sets?: number;
      reps?: string;
      rest?: number;
      position?: number;
      revision?: number;
      updatedAt?: string;
      deletedAt?: string | null;
    }[];
  }
): CloudProgramSessionRow {
  return {
    id,
    client_key: input.clientKey,
    name: input.name,
    position: input.position ?? 0,
    revision: input.revision ?? 1,
    updated_at: input.updatedAt ?? SERVER_TIME,
    deleted_at: input.deletedAt ?? null,
    program_exercises: (input.exercises ?? []).map((exercise) => ({
      id: exercise.id,
      client_key: exercise.clientKey,
      exercise_id: exercise.exerciseId ?? 'squat',
      sets: exercise.sets ?? 3,
      reps: exercise.reps ?? '8',
      rest: exercise.rest ?? 90,
      position: exercise.position ?? 0,
      revision: exercise.revision ?? 1,
      updated_at: exercise.updatedAt ?? SERVER_TIME,
      deleted_at: exercise.deletedAt ?? null,
    })),
  };
}

function serverProgram(
  sessions: CloudProgramSessionRow[],
  input: { name?: string; position?: number; revision?: number; updatedAt?: string } = {}
): CloudProgramAggregateRow {
  return {
    id: 'srv-program-1',
    client_key: 'prog-1',
    name: input.name ?? 'Mon programme',
    position: input.position ?? 0,
    revision: input.revision ?? 2,
    created_at: SERVER_TIME,
    updated_at: input.updatedAt ?? SERVER_TIME,
    deleted_at: null,
    program_sessions: sessions,
  };
}

function baseFor(
  sessions: SyncProgramBase['sessions'] = {},
  exercises: SyncProgramBase['exercises'] = {}
): SyncProgramBase {
  return {
    revision: 2,
    updatedAt: SERVER_TIME,
    name: 'Mon programme',
    position: 0,
    sessions,
    exercises,
  };
}

describe('uniqueSessionName / uniqueChildKey', () => {
  it('suffixe (2), (3)… de façon déterministe au-delà de 999 et tronque à 60 caractères', () => {
    expect(uniqueSessionName('Séance A', new Set())).toBe('Séance A');
    expect(uniqueSessionName('Séance A', new Set(['séance a']))).toBe('Séance A (2)');
    expect(uniqueSessionName('Séance A', new Set(['séance a', 'séance a (2)']))).toBe(
      'Séance A (3)'
    );
    const used = new Set<string>(['séance']);
    for (let index = 2; index <= 999; index += 1) used.add(`séance (${index})`);
    expect(uniqueSessionName('Séance', used)).toBe('Séance (1000)');

    const longName = 'A'.repeat(60);
    const renamed = uniqueSessionName(longName, new Set([longName.toLowerCase()]));
    expect(renamed.length).toBeLessThanOrEqual(60);
    expect(renamed.endsWith(' (2)')).toBe(true);
    expect(renamed.slice(-4)).toBe(' (2)');
  });

  it('dérive une clé enfant unique bornée à 64 caractères', () => {
    expect(uniqueChildKey('session-2', new Set(['session-1']))).toBe('session-2');
    expect(uniqueChildKey('session-2', new Set(['session-2']))).toBe('session-2~2');
    expect(uniqueChildKey('session-2', new Set(['session-2', 'session-2~2']))).toBe('session-2~3');
    const longKey = 'k'.repeat(64);
    const derived = uniqueChildKey(longKey, new Set([longKey]));
    expect(derived.length).toBeLessThanOrEqual(64);
    expect(derived.endsWith('~2')).toBe(true);
  });
});

describe('reconcileProgramAggregate — cas limites purs', () => {
  it('toutes les séances locales tombstonées → tombstone programme (deleteProgram) + conflit', () => {
    const plan = reconcileProgramAggregate({
      local: payload([localSession('session-1', 'Séance A')]),
      localMutationAt: SERVER_TIME_MS + 1_000,
      server: serverProgram([
        serverSession('srv-s1', {
          clientKey: 'session-1',
          name: 'Séance A',
          deletedAt: SERVER_TIME,
          revision: 2,
        }),
      ]),
      base: baseFor({
        'srv-s1': {
          revision: 1,
          updatedAt: SERVER_TIME,
          name: 'Séance A',
          position: 0,
        },
      }),
      activeSessionKey: null,
    });
    expect(plan.deleteProgram).toBe(true);
    expect(plan.canonical.sessions).toEqual([]);
    expect(plan.sessionInserts).toEqual([]);
    expect(plan.conflicts).toBeGreaterThanOrEqual(1);
    expect(plan.deferred).toBe(false);
  });

  it('programme vide avec séance active tombstonée : différé', () => {
    const plan = reconcileProgramAggregate({
      local: payload([localSession('session-1', 'Séance A')]),
      localMutationAt: SERVER_TIME_MS + 1_000,
      server: serverProgram([
        serverSession('srv-s1', {
          clientKey: 'session-1',
          name: 'Séance A',
          deletedAt: SERVER_TIME,
          revision: 2,
        }),
      ]),
      base: baseFor(),
      activeSessionKey: 'session-1',
    });
    expect(plan.deleteProgram).toBe(true);
    expect(plan.deferred).toBe(true);
  });

  it('adoption P1.3 : enfants sans client_key alignés sur le local sans conflit', () => {
    const plan = reconcileProgramAggregate({
      local: payload([
        localSession('session-1', 'Séance A', [
          { clientKey: 'ex-1', exerciseId: 'squat', sets: 4 },
        ]),
      ]),
      localMutationAt: SERVER_TIME_MS - 10_000,
      server: serverProgram([
        serverSession('srv-s1', {
          clientKey: null,
          name: 'Séance A',
          exercises: [
            {
              id: 'srv-e1',
              clientKey: null,
              exerciseId: 'squat',
              sets: 3,
            },
          ],
        }),
      ]),
      base: undefined,
      activeSessionKey: null,
    });
    expect(plan.deleteProgram).toBe(false);
    expect(plan.conflicts).toBe(0);
    expect(plan.sessionUpdates).toContainEqual({
      id: 'srv-s1',
      expectedRevision: 1,
      patch: { client_key: 'session-1' },
    });
    expect(plan.exerciseUpdates).toContainEqual({
      sessionId: 'srv-s1',
      id: 'srv-e1',
      expectedRevision: 1,
      patch: {
        client_key: 'ex-1',
        sets: 4,
        rest: 120,
      },
    });
  });

  it('créations concurrentes avec ids déterministes (session-2/ex-2), même nom : horodatage + conflit', () => {
    const local = payload([
      localSession('session-1', 'Séance A', [], 0),
      localSession(
        'session-2',
        'Séance B',
        [{ clientKey: 'ex-2', exerciseId: 'squat', sets: 5, reps: '6', rest: 100 }],
        1
      ),
    ]);
    const server = serverProgram([
      serverSession('srv-s1', { clientKey: 'session-1', name: 'Séance A' }),
      serverSession('srv-s2', {
        clientKey: 'session-2',
        name: 'Séance B',
        position: 1,
        revision: 1,
        updatedAt: SERVER_TIME,
        exercises: [
          {
            id: 'srv-e2',
            clientKey: 'ex-2',
            exerciseId: 'squat',
            sets: 3,
            reps: '8',
            rest: 90,
          },
        ],
      }),
    ]);
    const base = baseFor(
      {
        'srv-s1': { revision: 1, updatedAt: SERVER_TIME, name: 'Séance A', position: 0 },
      },
      {}
    );

    const localNewer = reconcileProgramAggregate({
      local,
      localMutationAt: SERVER_TIME_MS + 5_000,
      server,
      base,
      activeSessionKey: null,
    });
    expect(localNewer.conflicts).toBeGreaterThanOrEqual(2);
    expect(localNewer.canonical.sessions).toHaveLength(2);
    const sessionNewer = localNewer.canonical.sessions.find((s) => s.clientKey === 'session-2');
    expect(sessionNewer?.exercises[0]).toMatchObject({ sets: 5, reps: '6', rest: 100 });
    expect(localNewer.sessionUpdates).toEqual([]);
    expect(localNewer.exerciseUpdates).toHaveLength(1);

    const tie = reconcileProgramAggregate({
      local,
      localMutationAt: SERVER_TIME_MS,
      server,
      base,
      activeSessionKey: null,
    });
    const sessionTie = tie.canonical.sessions.find((s) => s.clientKey === 'session-2');
    expect(sessionTie?.exercises[0]).toMatchObject({ sets: 3, reps: '8', rest: 90 });
    expect(tie.exerciseUpdates).toEqual([]);
  });

  it('créations concurrentes session-2 avec des noms différents : les deux séances sont conservées', () => {
    const plan = reconcileProgramAggregate({
      local: payload(
        [
          localSession('session-1', 'Séance A', [], 0),
          localSession('session-2', 'Séance B', [{ clientKey: 'ex-2' }], 1),
        ],
        'Mon programme'
      ),
      localMutationAt: SERVER_TIME_MS + 5_000,
      server: serverProgram([
        serverSession('srv-s1', { clientKey: 'session-1', name: 'Séance A' }),
        serverSession('srv-s2', {
          clientKey: 'session-2',
          name: 'Séance C',
          position: 1,
          revision: 1,
          exercises: [{ id: 'srv-e2', clientKey: 'ex-2', exerciseId: 'pompes' }],
        }),
      ]),
      base: baseFor({
        'srv-s1': { revision: 1, updatedAt: SERVER_TIME, name: 'Séance A', position: 0 },
      }),
      activeSessionKey: null,
    });
    expect(plan.conflicts).toBeGreaterThanOrEqual(1);
    expect(plan.deleteProgram).toBe(false);
    expect(plan.sessionInserts).toHaveLength(1);
    expect(plan.sessionInserts[0]?.clientKey).toBe('session-2~2');
    expect(plan.sessionInserts[0]?.name).toBe('Séance B');
    const keys = plan.canonical.sessions.map((session) => session.clientKey);
    expect(keys.sort()).toEqual(['session-1', 'session-2', 'session-2~2']);
    expect(plan.canonical.sessions.map((session) => session.name).sort()).toEqual(
      ['Séance A', 'Séance B', 'Séance C'].sort()
    );
  });

  it('créations concurrentes ex-2 avec des exercices différents : les deux lignes sont conservées', () => {
    const plan = reconcileProgramAggregate({
      local: payload([
        localSession('session-1', 'Séance A', [
          { clientKey: 'ex-1', exerciseId: 'squat', sets: 4 },
          { clientKey: 'ex-2', exerciseId: 'pompes', sets: 3, reps: '10', rest: 60 },
        ]),
      ]),
      localMutationAt: SERVER_TIME_MS + 5_000,
      server: serverProgram([
        serverSession('srv-s1', {
          clientKey: 'session-1',
          name: 'Séance A',
          revision: 1,
          exercises: [
            { id: 'srv-e1', clientKey: 'ex-1', exerciseId: 'squat', sets: 4, rest: 120 },
            { id: 'srv-e2', clientKey: 'ex-2', exerciseId: 'fentes', sets: 3, rest: 90 },
          ],
        }),
      ]),
      base: baseFor(
        { 'srv-s1': { revision: 1, updatedAt: SERVER_TIME, name: 'Séance A', position: 0 } },
        {
          'srv-e1': {
            revision: 1,
            updatedAt: SERVER_TIME,
            fingerprint: 'unused',
          },
        }
      ),
      activeSessionKey: null,
    });
    expect(plan.conflicts).toBeGreaterThanOrEqual(1);
    expect(
      plan.canonical.sessions[0]?.exercises.map((exercise) => exercise.exercise_id).sort()
    ).toEqual(['fentes', 'pompes', 'squat'].sort());
    expect(plan.exerciseInserts).toHaveLength(1);
    expect(plan.exerciseInserts[0]?.exercise).toMatchObject({
      client_key: 'ex-2~2',
      exercise_id: 'pompes',
    });
  });

  it('plafonne à 10 séances et 15 exercices en cas de dépassement concurrent (conflit compté)', () => {
    const baseSessions: SyncProgramBase['sessions'] = {};
    const serverSessions: CloudProgramSessionRow[] = [];
    for (let index = 1; index <= 9; index += 1) {
      const key = `session-${index}`;
      const id = `srv-s${index}`;
      baseSessions[id] = {
        revision: 1,
        updatedAt: SERVER_TIME,
        name: `Séance ${index}`,
        position: index - 1,
      };
      serverSessions.push(
        serverSession(id, {
          clientKey: key,
          name: `Séance ${index}`,
          position: index - 1,
        })
      );
    }
    // Le 10e distant (créé concurremment) occupe le quota.
    serverSessions.push(
      serverSession('srv-s10', {
        clientKey: 'session-10',
        name: 'Séance 10',
        position: 9,
      })
    );
    const localSessions = [];
    for (let index = 1; index <= 9; index += 1) {
      localSessions.push(localSession(`session-${index}`, `Séance ${index}`, [], index - 1));
    }
    localSessions.push(localSession('session-local', 'Séance locale', [], 9));

    const plan = reconcileProgramAggregate({
      local: payload(localSessions),
      localMutationAt: SERVER_TIME_MS + 5_000,
      server: serverProgram(serverSessions),
      base: baseFor(baseSessions),
      activeSessionKey: null,
    });
    expect(plan.deleteProgram).toBe(false);
    expect(plan.canonical.sessions).toHaveLength(10);
    expect(plan.canonical.sessions.some((session) => session.clientKey === 'session-local')).toBe(
      false
    );
    expect(plan.sessionInserts).toEqual([]);
    expect(plan.sessionUpdates.every((update) => !update.patch.client_key)).toBe(true);
    expect(plan.conflicts).toBeGreaterThanOrEqual(1);
  });
});
