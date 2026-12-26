import { STORAGE_KEY, parseStoredAppState } from '../domain';
import type { AppState } from '../domain/types';
import { asyncStorageAdapter } from './adapter';
import type { StorageAdapter } from './adapter';

/**
 * Réexport unique de la clé canonique définie par le domaine (`fullbody.v1`,
 * alignée sur la PWA). Le champ `schemaVersion` du domaine distingue les
 * formats legacy et courant, la clé reste donc stable entre versions.
 */
export { STORAGE_KEY };

/**
 * Dépôt de l'état applicatif : lecture validée/migrée par le domaine, écritures
 * sérialisées dans l'ordre des appels, et repli mémoire complet si le stockage
 * natif est indisponible (aucune exception ne remonte à l'appelant).
 */
export class StateRepository {
  private readonly storage: StorageAdapter;
  private readonly storageKey: string;
  private memoryRaw: string | null = null;
  private memoryFallback = false;
  private revision = 0;
  private operationQueue: Promise<void> = Promise.resolve();

  constructor(storage: StorageAdapter = asyncStorageAdapter, storageKey: string = STORAGE_KEY) {
    this.storage = storage;
    this.storageKey = storageKey;
  }

  /** Vrai dès qu'une lecture ou écriture native a échoué et basculé en mémoire. */
  get usingMemoryFallback(): boolean {
    return this.memoryFallback;
  }

  load(): Promise<AppState> {
    const startRevision = this.revision;
    return this.enqueue(async () => {
      if (!this.memoryFallback) {
        try {
          const raw = await this.storage.getItem(this.storageKey);
          if (this.revision === startRevision) {
            this.memoryRaw = typeof raw === 'string' ? raw : null;
          }
        } catch {
          this.memoryFallback = true;
        }
      }
      return parseStoredAppState(this.memoryRaw);
    });
  }

  save(state: AppState): Promise<void> {
    const serialized = JSON.stringify(state);
    this.revision += 1;
    this.memoryRaw = serialized;
    return this.enqueue(async () => {
      if (this.memoryFallback) return;
      try {
        await this.storage.setItem(this.storageKey, serialized);
      } catch {
        this.memoryFallback = true;
      }
    });
  }

  clear(): Promise<void> {
    this.revision += 1;
    this.memoryRaw = null;
    return this.enqueue(async () => {
      if (this.memoryFallback) return;
      try {
        await this.storage.removeItem(this.storageKey);
      } catch {
        this.memoryFallback = true;
      }
    });
  }

  /** Attend la fin des lectures/écritures en cours (tests, fermeture). */
  flush(): Promise<void> {
    return this.operationQueue;
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.operationQueue.then(task, task);
    this.operationQueue = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }
}

export const stateRepository = new StateRepository();
