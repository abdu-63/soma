import { defaultAppState } from '../../src/domain';
import type { AppState } from '../../src/domain/types';
import { STORAGE_KEY, StateRepository, StateStore } from '../../src/storage';
import type { StorageAdapter } from '../../src/storage';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(),
    setItem: jest.fn(),
    removeItem: jest.fn(),
  },
}));

function createFakeAdapter(): { adapter: StorageAdapter; data: Map<string, string> } {
  const data = new Map<string, string>();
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

function nextState(): AppState {
  return {
    ...defaultAppState(),
    selectedSession: 'B',
    settings: { theme: 'dark', sound: false },
  };
}

describe('StateStore', () => {
  it('charge l’état, notifie les abonnés et persiste chaque mutation', async () => {
    const { adapter, data } = createFakeAdapter();
    const store = new StateStore(new StateRepository(adapter));
    const next = nextState();
    data.set(STORAGE_KEY, JSON.stringify(next));

    await expect(store.load()).resolves.toEqual(next);
    expect(store.getState()).toEqual(next);

    const seen: AppState[] = [];
    const unsubscribe = store.subscribe((state) => seen.push(state));
    const updated: AppState = { ...next, settings: { theme: 'light', sound: true } };
    store.setState(updated);
    expect(store.getState()).toEqual(updated);
    store.setState((current) => ({ ...current, selectedSession: 'A' }));
    expect(store.getState().selectedSession).toBe('A');

    await store.flush();
    expect(seen).toHaveLength(2);
    expect(seen[1]).toEqual(store.getState());
    expect(data.get(STORAGE_KEY)).toBe(JSON.stringify(store.getState()));

    unsubscribe();
    store.setState(updated);
    expect(seen).toHaveLength(2);
    await store.flush();
  });

  it('clear vide le dépôt, remet l’état par défaut et notifie les abonnés', async () => {
    const { adapter, data } = createFakeAdapter();
    const store = new StateStore(new StateRepository(adapter));
    data.set(STORAGE_KEY, JSON.stringify(nextState()));
    await store.load();
    const seen: AppState[] = [];
    store.subscribe((state) => seen.push(state));

    await store.clear();

    expect(store.getState()).toEqual(defaultAppState());
    expect(seen).toEqual([defaultAppState()]);
    expect(data.has(STORAGE_KEY)).toBe(false);
    expect(adapter.removeItem).toHaveBeenCalledWith(STORAGE_KEY);
    await expect(store.load()).resolves.toEqual(defaultAppState());
  });

  it('une écriture en file avant clear ne ressuscite pas l’état effacé', async () => {
    const stored = new Map<string, string>();
    const resolvers: (() => void)[] = [];
    let signalSetStarted: () => void = () => {};
    const setStarted = new Promise<void>((resolve) => {
      signalSetStarted = resolve;
    });
    const adapter: StorageAdapter = {
      getItem: jest.fn(async (key: string) => stored.get(key) ?? null),
      setItem: jest.fn(async (key: string, value: string) => {
        signalSetStarted();
        await new Promise<void>((resolve) => {
          resolvers.push(resolve);
        });
        stored.set(key, value);
      }),
      removeItem: jest.fn(async (key: string) => {
        stored.delete(key);
      }),
    };
    const store = new StateStore(new StateRepository(adapter));

    store.setState(nextState());
    const clearing = store.clear();
    expect(store.getState()).toEqual(defaultAppState());

    await setStarted;
    resolvers.shift()?.();
    await clearing;
    await store.flush();

    expect(stored.has(STORAGE_KEY)).toBe(false);
    expect(store.getState()).toEqual(defaultAppState());
    await expect(store.load()).resolves.toEqual(defaultAppState());
  });
});
