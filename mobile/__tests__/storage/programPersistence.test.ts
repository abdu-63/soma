import { PRESET_PROGRAM_ID, appStateSchema, defaultAppState, parseAppState } from '@/domain';
import type { AppState } from '@/domain';
import { STORAGE_KEY, StateRepository, StateStore, type StorageAdapter } from '@/storage';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
  },
}));

const NOW = Date.UTC(2026, 11, 25, 18, 0, 0);

function createFakeAdapter(initial: Record<string, string> = {}): {
  adapter: StorageAdapter;
  data: Map<string, string>;
} {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    data,
    adapter: {
      getItem: jest.fn(async (key: string) => data.get(key) ?? null),
      setItem: jest.fn(async (key: string, value: string) => {
        data.set(key, value);
      }),
      removeItem: jest.fn(async (key: string) => {
        data.delete(key);
      }),
    },
  };
}

function stateWithPrograms(): AppState {
  const program = {
    id: 'prog-a',
    name: 'Maison',
    sessions: [
      {
        id: 'session-1',
        name: 'Séance A',
        exercises: [{ id: 'ex-1', exerciseId: 'pompes', sets: 4, reps: '8-15', rest: 90 }],
      },
      { id: 'session-2', name: 'Séance B', exercises: [] },
    ],
    createdAt: NOW - 1000,
    updatedAt: NOW,
  };
  return {
    ...defaultAppState(),
    programs: [program],
    selectedProgramId: 'prog-a',
    selectedProgramSessionId: 'session-2',
  };
}

describe('persistance des programmes personnalisés', () => {
  it('persiste puis restaure programmes et sélection à l’identique après relance', async () => {
    const { adapter, data } = createFakeAdapter();
    const expected = stateWithPrograms();
    const first = new StateRepository(adapter);

    await first.save(expected);

    expect(parseAppState(JSON.parse(data.get(STORAGE_KEY) as string), NOW)).toEqual(expected);
    const second = new StateRepository(adapter);
    await expect(second.load()).resolves.toEqual(expected);
    expect(appStateSchema.safeParse(await second.load()).success).toBe(true);
  });

  it('charge un ancien état v2 sans programmes avec les valeurs par défaut', async () => {
    const legacyV2 = {
      schemaVersion: 2,
      selectedSession: 'B',
      active: null,
      history: [],
      settings: { theme: 'dark', sound: false },
    };
    const { adapter } = createFakeAdapter({ [STORAGE_KEY]: JSON.stringify(legacyV2) });
    const loaded = await new StateRepository(adapter).load();

    expect(loaded.selectedSession).toBe('B');
    expect(loaded.settings).toEqual({ theme: 'dark', sound: false });
    expect(loaded.programs).toEqual([]);
    expect(loaded.selectedProgramId).toBe(PRESET_PROGRAM_ID);
    expect(loaded.selectedProgramSessionId).toBeNull();
    expect(appStateSchema.safeParse(loaded).success).toBe(true);
  });

  it('persiste les mutations du StateStore via le dépôt puis les relit', async () => {
    const { adapter, data } = createFakeAdapter();
    const store = new StateStore(new StateRepository(adapter));
    await store.load();

    store.setState(stateWithPrograms());
    await store.flush();

    const reloaded = new StateStore(new StateRepository(adapter));
    await reloaded.load();
    expect(reloaded.getState()).toEqual(stateWithPrograms());
    expect(data.get(STORAGE_KEY)).toContain('"prog-a"');
  });
});
