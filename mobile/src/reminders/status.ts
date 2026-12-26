import { useSyncExternalStore } from 'react';

export type ReminderReplanStatusState =
  'unknown' | 'scheduled' | 'disabled' | 'permission' | 'scheduling';

export interface ReminderReplanStatus {
  state: ReminderReplanStatusState;
  error: string | null;
  updatedAt: number | null;
}

const INITIAL_STATUS: ReminderReplanStatus = {
  state: 'unknown',
  error: null,
  updatedAt: null,
};

let status: ReminderReplanStatus = INITIAL_STATUS;
const listeners = new Set<() => void>();

function emit(): void {
  listeners.forEach((listener) => listener());
}

/** Dernier résultat de replanification (permission/scheduling/ok/désactivé). */
export function getReminderReplanStatus(): ReminderReplanStatus {
  return status;
}

export function subscribeReminderReplanStatus(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setReminderReplanStatus(
  state: ReminderReplanStatusState,
  error: string | null = null
): void {
  if (status.state === state && status.error === error && status.updatedAt !== null) return;
  status = { state, error, updatedAt: Date.now() };
  emit();
}

/** Réinitialise le statut (tests / démarrage propre). */
export function resetReminderReplanStatus(): void {
  status = INITIAL_STATUS;
  emit();
}

export function useReminderReplanStatus(): ReminderReplanStatus {
  return useSyncExternalStore(
    subscribeReminderReplanStatus,
    getReminderReplanStatus,
    getReminderReplanStatus
  );
}
