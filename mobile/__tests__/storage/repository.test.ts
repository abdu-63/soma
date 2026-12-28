import {
  PRESET_PROGRAM_ID,
  PRESET_PROGRAM_NAME,
  PROGRAM,
  SCHEMA_VERSION,
  defaultAppState,
  parseAppState,
} from '../../src/domain';
import type { AppState, LegacySessionId, SessionId } from '../../src/domain/types';
import { STORAGE_KEY, StateRepository } from '../../src/storage';
import type { StorageAdapter } from '../../src/storage';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(),
    setItem: jest.fn(),
    removeItem: jest.fn(),
  },
}));

const NOW = Date.now();

function doneArrays(session: SessionId): boolean[][] {
  return PROGRAM[session as LegacySessionId].exercises.map((exercise) =>
    Array<boolean>(exercise.sets).fill(false)
  );
}

function makeLog(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 's1700000000000',
    session: 'A',
    startedAt: NOW - 3_600_000,
    finishedAt: NOW - 600_000,
    durationSec: 3000,
    setsDone: 28,
    setsTotal: 32,
    exercisesDone: 9,
    exercisesTotal: 10,
    skipped: 1,
    ...overrides,
  };
}

function makeLegacyState(now: number): Record<string, unknown> {
  const doneB = doneArrays('B');
  doneB[0] = doneB[0].map(() => true);
  doneB[1][0] = true;
  return {
    v: 1,
    selectedSession: 'A',
    active: {
      session: 'B',
      startedAt: now - 15 * 60_000,
      currentIndex: 2,
      done: doneB,
      skipped: PROGRAM.B.exercises.map(() => false),
      rest: { endsAt: now + 45_000, totalMs: 90_000, origin: 1, advanceTo: 2 },
      hold: null,
    },
    history: [
      makeLog({ id: 's2', session: 'B', finishedAt: now - 86_400_000 }),
      makeLog({ id: 's1', session: 'A', finishedAt: now - 172_800_000 }),
    ],
    theme: 'dark',
    soundOn: false,
    unknownLegacyField: { keep: 'ignored' },
  };
}

function makeV2State(): AppState {
  const doneA = doneArrays('A');
  doneA[0] = doneA[0].map(() => true);
  return {
    schemaVersion: SCHEMA_VERSION,
    selectedSession: 'A',
    active: {
      programId: PRESET_PROGRAM_ID,
      programName: PRESET_PROGRAM_NAME,
      session: 'A',
      sessionName: 'Push A',
      exercises: PROGRAM.A.exercises,
      startedAt: NOW - 10 * 60_000,
      currentIndex: 1,
      done: doneA,
      skipped: PROGRAM.A.exercises.map(() => false),
      rest: null,
      hold: null,
    },
    history: [
      {
        id: 's-v2',
        programId: PRESET_PROGRAM_ID,
        programName: PRESET_PROGRAM_NAME,
        session: 'B',
        sessionName: 'Pull A',
        startedAt: NOW - 7_200_000,
        finishedAt: NOW - 4_000_000,
        durationSec: 3200,
        setsDone: 30,
        setsTotal: 32,
        exercisesDone: 10,
        exercisesTotal: 10,
        skipped: 0,
      },
    ],
    settings: { theme: 'light', sound: false },
    programs: [],
    selectedProgramId: PRESET_PROGRAM_ID,
    selectedProgramSessionId: null,
    reminders: {
      enabled: false,
      days: [],
      time: '18:00',
      timezone: null,
      programId: null,
      sessionId: null,
    },
  };
}

interface FakeAdapter {
  adapter: StorageAdapter;
  data: Map<string, string>;
}

function createFakeAdapter(initial: Record<string, string> = {}): FakeAdapter {
  const data = new Map<string, string>(Object.entries(initial));
  const adapter: StorageAdapter = {
    getItem: jest.fn(async (key: string) => (data.has(key) ? (data.get(key) as string) : null)),
    setItem: jest.fn(async (key: string, value: string) => {
      data.set(key, value);
    }),
    removeItem: jest.fn(async (key: string) => {
      data.delete(key);
    }),
  };
  return { adapter, data };
}

describe('StateRepository — lecture', () => {
  it('migre un état legacy fullbody.v1 réaliste (historique, séance en cours, réglages)', async () => {
    const legacy = makeLegacyState(NOW);
    const { adapter } = createFakeAdapter({ [STORAGE_KEY]: JSON.stringify(legacy) });
    const repository = new StateRepository(adapter);

    const state = await repository.load();

    expect(STORAGE_KEY).toBe('fullbody.v1');
    expect(adapter.getItem).toHaveBeenCalledWith('fullbody.v1');
    expect(state.schemaVersion).toBe(SCHEMA_VERSION);
    expect(state.selectedSession).toBe('B');
    expect(state.settings).toEqual({ theme: 'dark', sound: false });
    expect(state.history.map((log) => log.id)).toEqual(['s2', 's1']);
    expect(state.active).toEqual({
      ...(legacy.active as Record<string, unknown>),
      programId: PRESET_PROGRAM_ID,
      programName: PRESET_PROGRAM_NAME,
      sessionName: 'Pull A',
      exercises: PROGRAM.B.exercises,
      rest: { endsAt: NOW + 45_000, totalMs: 90_000, origin: 1, advanceTo: 2 },
      hold: null,
    });
    expect(repository.usingMemoryFallback).toBe(false);
  });

  it('lit un état v2 courant tel quel', async () => {
    const current = makeV2State();
    const { adapter } = createFakeAdapter({ [STORAGE_KEY]: JSON.stringify(current) });
    const repository = new StateRepository(adapter);

    await expect(repository.load()).resolves.toEqual(current);
  });

  it('retombe sur l’état par défaut si la clé est absente ou vide', async () => {
    const empty = createFakeAdapter();
    await expect(new StateRepository(empty.adapter).load()).resolves.toEqual(defaultAppState());

    const blank = createFakeAdapter({ [STORAGE_KEY]: '   ' });
    await expect(new StateRepository(blank.adapter).load()).resolves.toEqual(defaultAppState());
  });

  it('retombe sur l’état par défaut sans plantage si le JSON est corrompu ou invalide', async () => {
    for (const corrupted of ['{', 'null', '[]', '"texte"', '{"schemaVersion":99}', '{}']) {
      const { adapter } = createFakeAdapter({ [STORAGE_KEY]: corrupted });
      const repository = new StateRepository(adapter);
      await expect(repository.load()).resolves.toEqual(defaultAppState());
      expect(repository.usingMemoryFallback).toBe(false);
    }
  });

  it('passe en mode mémoire si la lecture du stockage échoue', async () => {
    const { adapter } = createFakeAdapter();
    adapter.getItem = jest.fn(async () => {
      throw new Error('stockage indisponible');
    });
    const repository = new StateRepository(adapter);

    await expect(repository.load()).resolves.toEqual(defaultAppState());
    expect(repository.usingMemoryFallback).toBe(true);

    const next = makeV2State();
    await expect(repository.save(next)).resolves.toBeUndefined();
    await expect(repository.load()).resolves.toEqual(next);
    expect(adapter.setItem).not.toHaveBeenCalled();
  });

  it('ne laisse pas une lecture concurrente à un save écraser l’état plus récent', async () => {
    const oldState: AppState = {
      ...defaultAppState(),
      settings: { theme: 'dark', sound: false },
    };
    const newState = makeV2State();
    const stored = new Map<string, string>([[STORAGE_KEY, JSON.stringify(oldState)]]);
    let resolveRead: (value: string | null) => void = () => {};
    let signalReadStarted: () => void = () => {};
    const readStarted = new Promise<void>((resolve) => {
      signalReadStarted = resolve;
    });
    let readPending = true;
    const adapter: StorageAdapter = {
      getItem: jest.fn(() => {
        if (readPending) {
          readPending = false;
          return new Promise<string | null>((resolve) => {
            signalReadStarted();
            resolveRead = resolve;
          });
        }
        return Promise.resolve(stored.get(STORAGE_KEY) ?? null);
      }),
      setItem: jest.fn(async (key: string, value: string) => {
        stored.set(key, value);
      }),
      removeItem: jest.fn(async () => {}),
    };
    const repository = new StateRepository(adapter);

    const loading = repository.load();
    await readStarted;
    const saving = repository.save(newState);
    resolveRead(JSON.stringify(oldState));

    await expect(loading).resolves.toEqual(newState);
    await saving;
    expect(stored.get(STORAGE_KEY)).toBe(JSON.stringify(newState));
    await expect(repository.load()).resolves.toEqual(newState);
    expect(repository.usingMemoryFallback).toBe(false);
  });
});

describe('StateRepository — écriture', () => {
  it('persiste puis restaure à l’identique après relance (nouveau dépôt)', async () => {
    const { adapter, data } = createFakeAdapter();
    const first = new StateRepository(adapter);
    const state = makeV2State();

    await first.save(state);

    expect(data.get(STORAGE_KEY)).toBe(JSON.stringify(state));
    expect(parseAppState(JSON.parse(data.get(STORAGE_KEY) as string))).toEqual(state);

    const second = new StateRepository(adapter);
    await expect(second.load()).resolves.toEqual(state);
  });

  it('sérialise les écritures concurrentes : dernière valeur gagnante, jamais en parallèle', async () => {
    const stored = new Map<string, string>();
    const resolvers: (() => void)[] = [];
    let inFlight = 0;
    let maxInFlight = 0;
    const adapter: StorageAdapter = {
      getItem: jest.fn(async () => null),
      setItem: jest.fn(async (key: string, value: string) => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise<void>((resolve) => {
          resolvers.push(resolve);
        });
        inFlight -= 1;
        stored.set(key, value);
      }),
      removeItem: jest.fn(async () => {}),
    };
    const flush = async () => {
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
    };
    const repository = new StateRepository(adapter);
    const states = [1, 2, 3].map((version) => ({
      ...defaultAppState(),
      selectedSession: version % 2 === 0 ? ('B' as const) : ('A' as const),
      settings: { theme: 'auto' as const, sound: version !== 2 },
      history: [
        {
          id: `v${version}`,
          programId: PRESET_PROGRAM_ID,
          programName: PRESET_PROGRAM_NAME,
          session: 'A' as const,
          sessionName: 'Push A',
          startedAt: NOW - 1000,
          finishedAt: NOW,
          durationSec: 10,
          setsDone: 1,
          setsTotal: 1,
          exercisesDone: 1,
          exercisesTotal: 1,
          skipped: 0,
        },
      ],
    }));

    const writes = states.map((state) => repository.save(state));

    await flush();
    expect(adapter.setItem).toHaveBeenCalledTimes(1);
    resolvers.shift()?.();
    await flush();
    expect(adapter.setItem).toHaveBeenCalledTimes(2);
    resolvers.shift()?.();
    await flush();
    expect(adapter.setItem).toHaveBeenCalledTimes(3);
    resolvers.shift()?.();

    await Promise.all(writes);
    expect(maxInFlight).toBe(1);
    expect(stored.get(STORAGE_KEY)).toBe(JSON.stringify(states[2]));
    expect(parseAppState(JSON.parse(stored.get(STORAGE_KEY) as string))).toEqual(states[2]);
  });

  it('passe en mode mémoire si l’écriture échoue, sans exception et en gardant la dernière valeur', async () => {
    const { adapter, data } = createFakeAdapter();
    adapter.setItem = jest.fn(async () => {
      throw new Error('disque plein');
    });
    const repository = new StateRepository(adapter);
    const first = { ...defaultAppState(), settings: { theme: 'dark' as const, sound: false } };
    const second = makeV2State();

    await expect(repository.save(first)).resolves.toBeUndefined();
    expect(repository.usingMemoryFallback).toBe(true);

    await expect(repository.save(second)).resolves.toBeUndefined();
    expect(adapter.setItem).toHaveBeenCalledTimes(1);
    expect(data.has(STORAGE_KEY)).toBe(false);

    await expect(repository.load()).resolves.toEqual(second);
    expect(adapter.getItem).not.toHaveBeenCalled();

    await expect(repository.clear()).resolves.toBeUndefined();
    expect(adapter.removeItem).not.toHaveBeenCalled();
    await expect(repository.load()).resolves.toEqual(defaultAppState());
  });

  it('une écriture en échec n’empêche pas les écritures suivantes de se terminer', async () => {
    const { adapter } = createFakeAdapter();
    adapter.setItem = jest.fn(async () => {
      throw new Error('erreur ponctuelle');
    });
    const repository = new StateRepository(adapter);
    const first = defaultAppState();
    const second = makeV2State();

    const results = await Promise.all([repository.save(first), repository.save(second)]);

    expect(results).toEqual([undefined, undefined]);
    expect(repository.usingMemoryFallback).toBe(true);
    await expect(repository.load()).resolves.toEqual(second);
  });
});

describe('StateRepository — clear', () => {
  it('supprime la clé et retombe sur l’état par défaut', async () => {
    const { adapter, data } = createFakeAdapter({
      [STORAGE_KEY]: JSON.stringify(makeV2State()),
    });
    const repository = new StateRepository(adapter);

    await repository.clear();

    expect(adapter.removeItem).toHaveBeenCalledWith('fullbody.v1');
    expect(data.has(STORAGE_KEY)).toBe(false);
    await expect(repository.load()).resolves.toEqual(defaultAppState());
  });

  it('attend les écritures en cours avant de supprimer pour ne pas ressusciter l’état', async () => {
    const stored = new Map<string, string>();
    const resolvers: (() => void)[] = [];
    const adapter: StorageAdapter = {
      getItem: jest.fn(async () => null),
      setItem: jest.fn(async (key: string, value: string) => {
        await new Promise<void>((resolve) => {
          resolvers.push(resolve);
        });
        stored.set(key, value);
      }),
      removeItem: jest.fn(async (key: string) => {
        stored.delete(key);
      }),
    };
    const flush = async () => {
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
    };
    const repository = new StateRepository(adapter);

    const save = repository.save(makeV2State());
    const clear = repository.clear();
    await flush();
    expect(adapter.setItem).toHaveBeenCalledTimes(1);
    expect(adapter.removeItem).not.toHaveBeenCalled();

    resolvers.shift()?.();
    await Promise.all([save, clear]);

    expect(adapter.removeItem).toHaveBeenCalledTimes(1);
    expect(stored.has(STORAGE_KEY)).toBe(false);
    await expect(repository.load()).resolves.toEqual(defaultAppState());
  });

  it('clear puis save : la suppression précède l’écriture et le dernier état gagne', async () => {
    const calls: string[] = [];
    const stored = new Map<string, string>([[STORAGE_KEY, JSON.stringify(makeV2State())]]);
    const adapter: StorageAdapter = {
      getItem: jest.fn(async (key: string) => stored.get(key) ?? null),
      setItem: jest.fn(async (key: string, value: string) => {
        calls.push('set');
        stored.set(key, value);
      }),
      removeItem: jest.fn(async (key: string) => {
        calls.push('remove');
        stored.delete(key);
      }),
    };
    const repository = new StateRepository(adapter);
    const next: AppState = {
      ...defaultAppState(),
      settings: { theme: 'light', sound: false },
    };

    const clearing = repository.clear();
    const saving = repository.save(next);
    await Promise.all([clearing, saving]);

    expect(calls).toEqual(['remove', 'set']);
    expect(stored.get(STORAGE_KEY)).toBe(JSON.stringify(next));
    await expect(repository.load()).resolves.toEqual(next);
  });
});
