import { defaultAppState } from '../domain/state';
import type { AppState } from '../domain/types';
import { stateRepository } from './repository';
import type { StateRepository } from './repository';

export type AppStateListener = (state: AppState) => void;

/**
 * Petit magasin observable sans dépendance framework : chaque mutation
 * (`setState`) notifie les abonnés et persiste immédiatement via le dépôt.
 * Compatible avec `useSyncExternalStore` (hook fourni à côté).
 */
export class StateStore {
  private state: AppState = defaultAppState();
  private readonly listeners = new Set<AppStateListener>();
  private readonly repository: StateRepository;

  constructor(repository: StateRepository = stateRepository) {
    this.repository = repository;
  }

  getState = (): AppState => this.state;

  subscribe = (listener: AppStateListener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  async load(): Promise<AppState> {
    this.state = await this.repository.load();
    this.emit();
    return this.state;
  }

  /**
   * Remet le magasin dans son état par défaut puis vide le dépôt. Le reset
   * local est immédiat pour qu'une mutation lancée juste après `clear()` ne
   * soit pas écrasée par l'attente de la suppression native.
   */
  async clear(): Promise<void> {
    this.state = defaultAppState();
    this.emit();
    await this.repository.clear();
  }

  setState(next: AppState | ((current: AppState) => AppState)): void {
    this.state = typeof next === 'function' ? next(this.state) : next;
    this.emit();
    void this.repository.save(this.state);
  }

  flush(): Promise<void> {
    return this.repository.flush();
  }

  private emit(): void {
    this.listeners.forEach((listener) => listener(this.state));
  }
}

export const stateStore = new StateStore();
