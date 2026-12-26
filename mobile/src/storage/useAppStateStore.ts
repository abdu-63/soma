import { useSyncExternalStore } from 'react';

import type { AppState } from '../domain/types';
import type { StateStore } from './store';

export function useAppStateStore(store: StateStore): AppState {
  return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}
