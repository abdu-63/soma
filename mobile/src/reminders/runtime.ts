import { AppState as RNAppState } from 'react-native';
import type { NotificationResponse } from 'expo-notifications';

import { resolveWorkoutSession, type AppState, type WorkoutTarget } from '@/domain';
import { stateStore as defaultStateStore, type StateStore } from '@/storage';
import { asyncStorageAdapter, type StorageAdapter } from '@/storage/adapter';

import { expoReminderGateway, type ReminderNotificationGateway } from './notifications';
import { applyReminderSelection, parseReminderNotificationData } from './plan';
import { replanReminders } from './service';
import { setReminderReplanStatus } from './status';

export interface ReminderRuntimeOptions {
  store?: StateStore;
  storage?: StorageAdapter;
  gateway?: ReminderNotificationGateway;
  now?: () => number;
  deviceTimeZone?: () => string;
  /** Appelé quand l'utilisateur touche une notification de rappel. */
  onOpenSession?: (target: WorkoutTarget) => void;
}

export interface ReminderRuntime {
  /** Replanifie immédiatement (retour au premier plan, fuseau/DST, démarrage). */
  refresh(): Promise<void>;
  /** Attend la fin des replanifications en cours. */
  flush(): Promise<void>;
  dispose(): void;
}

function inputKey(state: AppState): string {
  const latestByProgram: Record<string, [number, string]> = {};
  for (const log of state.history) {
    const previous = latestByProgram[log.programId];
    if (!previous || log.finishedAt > previous[0]) {
      latestByProgram[log.programId] = [log.finishedAt, log.session];
    }
  }
  return JSON.stringify({
    reminders: state.reminders,
    latest: latestByProgram,
    programs: state.programs.map((program) => [
      program.id,
      program.name,
      program.sessions.map((session) => [
        session.id,
        session.name,
        session.exercises.map((exercise) => [
          exercise.id,
          exercise.exerciseId,
          exercise.sets,
          exercise.reps,
          exercise.rest,
        ]),
      ]),
    ]),
  });
}

/**
 * Cycle de vie des rappels dans l'app (P3.2) :
 * - configure le handler d'affichage et le canal Android ;
 * - planifie au démarrage et à chaque changement des réglages/programmes/historique ;
 * - replanifie au retour au premier plan (fuseau, heure d'été, fenêtre glissante) ;
 * - gère le tap sur une notification (sélection de la séance proposée puis
 *   ouverture de l'app) ;
 * - tout est local (aucune requête réseau / aucun push distant).
 */
export function startReminderRuntime(options: ReminderRuntimeOptions = {}): ReminderRuntime {
  const store = options.store ?? defaultStateStore;
  const storage = options.storage ?? asyncStorageAdapter;
  const gateway = options.gateway ?? expoReminderGateway;
  const now = options.now ?? Date.now;
  const deviceTimeZone = options.deviceTimeZone;

  let disposed = false;
  let pending: Promise<void> = Promise.resolve();
  let lastKey = inputKey(store.getState());

  const queueReplan = (force: boolean): Promise<void> => {
    if (disposed) return pending;
    const state = store.getState();
    if (!force) {
      const key = inputKey(state);
      if (key === lastKey) return pending;
      lastKey = key;
    } else {
      lastKey = inputKey(state);
    }
    pending = pending.then(async () => {
      if (disposed) return;
      try {
        await replanReminders({
          state: store.getState(),
          storage,
          gateway,
          now: now(),
          deviceTimeZone: deviceTimeZone ? deviceTimeZone() : undefined,
        });
      } catch (error) {
        // Ne jamais faire planter l'app, mais mémoriser l'échec pour l'UI.
        setReminderReplanStatus(
          'scheduling',
          error instanceof Error ? error.message : 'Erreur inconnue'
        );
      }
    });
    return pending;
  };

  try {
    gateway.configureHandler();
    void gateway.ensureAndroidChannel().catch(() => undefined);
  } catch {
    // Module de notifications indisponible : l'app reste utilisable.
  }

  const unsubscribeStore = store.subscribe(() => {
    void queueReplan(false);
  });

  let appStateSubscription: ReturnType<typeof RNAppState.addEventListener> | null = null;
  try {
    appStateSubscription = RNAppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') void queueReplan(true);
    });
  } catch {
    appStateSubscription = null;
  }

  const handleResponse = (response: NotificationResponse): void => {
    if (disposed) return;
    const target = parseReminderNotificationData(
      response.notification?.request?.content?.data ?? null
    );
    if (!target) return;
    const current = store.getState();
    // Pendant une séance active, on ne change ni la sélection ni de navigation.
    if (current.active !== null) return;
    if (!resolveWorkoutSession(target.programId, target.sessionId, current.programs)) return;
    const next = applyReminderSelection(current, target);
    if (next !== current) store.setState(next);
    options.onOpenSession?.(target);
  };

  let unsubscribeResponse: () => void = () => undefined;
  try {
    unsubscribeResponse = gateway.addResponseListener(handleResponse);
    const last = gateway.getLastResponse();
    if (last) {
      handleResponse(last);
      gateway.clearLastResponse();
    }
  } catch {
    unsubscribeResponse = () => undefined;
  }

  void queueReplan(true);

  return {
    refresh(): Promise<void> {
      return queueReplan(true);
    },
    flush(): Promise<void> {
      return pending;
    },
    dispose(): void {
      disposed = true;
      unsubscribeStore();
      appStateSubscription?.remove();
      appStateSubscription = null;
      unsubscribeResponse();
    },
  };
}
