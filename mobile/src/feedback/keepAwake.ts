import { activateKeepAwakeAsync, deactivateKeepAwake, isAvailableAsync } from 'expo-keep-awake';
import { useSyncExternalStore } from 'react';

/**
 * Écran allumé (équivalent natif de Screen Wake Lock).
 *
 * Tant que l'application est au premier plan, le maintien est demandé ;
 * il est relâché en arrière-plan puis redemandé au retour au premier plan
 * (et au toucher, par sécurité). `expo-keep-awake` s'appuie sur
 * `UIApplication.isIdleTimerDisabled` sur iOS et `FLAG_KEEP_SCREEN_ON`
 * sur Android : le verrouillage manuel et le mode faible consommation
 * restent prioritaires.
 */

export type ScreenAwakeStatus =
  | 'checking'
  | 'activating'
  | 'active'
  | 'paused'
  | 'waiting'
  | 'unavailable'
  | 'dev-build'
  | 'error';

export const SCREEN_AWAKE_TAG = 'soma-screen-awake';

type Availability = 'unknown' | 'available' | 'unavailable' | 'dev-build';

const STATUS_LABELS: Readonly<Record<ScreenAwakeStatus, string>> = {
  checking: 'Vérification…',
  activating: 'Activation…',
  active: 'Actif tant que l’app est ouverte',
  paused: 'En pause · l’app est en arrière-plan',
  waiting: 'En attente d’un toucher',
  unavailable: 'Indisponible sur cet appareil',
  'dev-build': 'Nécessite un dev build',
  error: 'Refusé · touche l’écran pour réessayer',
};

let availability: Availability = 'unknown';
let availabilityPromise: Promise<void> | null = null;
let foreground = true;
let globalRequested = false;
let playerRequested = false;
let nativeActive = false;
let activating = false;
let lastError = false;
let queue: Promise<void> = Promise.resolve();

const listeners = new Set<() => void>();

function computeStatus(): ScreenAwakeStatus {
  if (availability === 'unknown') return 'checking';
  if (availability === 'unavailable') return 'unavailable';
  if (availability === 'dev-build') return 'dev-build';
  if (!foreground) return 'paused';
  if (activating) return 'activating';
  if (nativeActive) return 'active';
  if (lastError) return 'error';
  return globalRequested || playerRequested ? 'activating' : 'waiting';
}

function emit(): void {
  for (const listener of listeners) listener();
}

function ensureAvailability(): Promise<void> {
  if (availabilityPromise) return availabilityPromise;
  availabilityPromise = Promise.resolve()
    .then(() => isAvailableAsync())
    .then((available) => {
      availability = available ? 'available' : 'unavailable';
    })
    .catch(() => {
      availability = 'dev-build';
    })
    .finally(emit);
  return availabilityPromise;
}

/** Lance la vérification de disponibilité (idempotente). */
export function ensureScreenAwakeAvailability(): Promise<void> {
  return ensureAvailability();
}

async function reconcile(): Promise<void> {
  if (availability !== 'available') {
    emit();
    return;
  }
  const want = foreground && (globalRequested || playerRequested);
  if (want && !nativeActive) {
    activating = true;
    lastError = false;
    emit();
    try {
      await activateKeepAwakeAsync(SCREEN_AWAKE_TAG);
      nativeActive = true;
    } catch {
      nativeActive = false;
      lastError = true;
    }
    activating = false;
    emit();
    return;
  }
  if (!want && nativeActive) {
    try {
      await deactivateKeepAwake(SCREEN_AWAKE_TAG);
    } catch {
      // Libération best-effort : l'app continue normalement.
    }
    nativeActive = false;
    emit();
    return;
  }
  emit();
}

function scheduleSync(): void {
  const ready = ensureAvailability();
  queue = queue
    .then(() => ready)
    .then(reconcile)
    .catch(() => {});
}

export function getScreenAwakeStatus(): ScreenAwakeStatus {
  return computeStatus();
}

export function screenAwakeStatusLabel(status: ScreenAwakeStatus): string {
  return STATUS_LABELS[status];
}

export function subscribeScreenAwake(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Demande le maintien côté application (premier plan / arrière-plan). */
export function setAppForeground(visible: boolean): void {
  if (foreground === visible) return;
  foreground = visible;
  emit();
  scheduleSync();
}

/** Active le maintien global « tant que l'app est ouverte et visible ». */
export function setGlobalKeepAwake(active: boolean): void {
  if (globalRequested === active) return;
  globalRequested = active;
  scheduleSync();
}

/** Demande ponctuelle du lecteur (compatibilité avec `playerFeedback`). */
export function setPlayerKeepAwake(active: boolean): void {
  if (playerRequested === active) return;
  playerRequested = active;
  scheduleSync();
}

/** Relance une activation (retour au premier plan ou toucher). */
export function retryScreenAwake(): void {
  if (availability === 'available' && foreground && nativeActive) return;
  lastError = false;
  emit();
  scheduleSync();
}

export function useScreenAwakeStatus(): ScreenAwakeStatus {
  return useSyncExternalStore(subscribeScreenAwake, getScreenAwakeStatus, getScreenAwakeStatus);
}

/** Réinitialise l'état du service (tests). */
export function resetScreenAwake(): void {
  availability = 'unknown';
  availabilityPromise = null;
  foreground = true;
  globalRequested = false;
  playerRequested = false;
  nativeActive = false;
  activating = false;
  lastError = false;
  queue = Promise.resolve();
  emit();
}
