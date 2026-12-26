import type { AppState } from '@/domain';
import { asyncStorageAdapter, type StorageAdapter } from '@/storage/adapter';

import { expoReminderGateway, type ReminderNotificationGateway } from './notifications';
import { buildReminderPlan } from './plan';
import { setReminderReplanStatus } from './status';
import { emptyReminderScheduleRecord, loadReminderSchedule, saveReminderSchedule } from './storage';

export type ReminderReplanResult =
  | {
      ok: true;
      scheduled: number;
      cancelled: number;
      skipped: boolean;
      signature: string;
      timeZone: string;
    }
  | {
      ok: false;
      reason: 'permission' | 'scheduling';
      error: string;
      cancelled: number;
    };

export interface ReplanRemindersOptions {
  state: Pick<AppState, 'history' | 'programs' | 'reminders'>;
  now?: number;
  storage?: StorageAdapter;
  gateway?: ReminderNotificationGateway;
  deviceTimeZone?: string;
}

let replanQueue: Promise<void> = Promise.resolve();

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Erreur inconnue';
}

async function safeCancel(
  identifiers: readonly string[],
  gateway: ReminderNotificationGateway
): Promise<string[]> {
  const cancelled: string[] = [];
  for (const identifier of identifiers) {
    try {
      await gateway.cancel(identifier);
      cancelled.push(identifier);
    } catch {
      // Identifiant déjà absent / annulation best-effort.
    }
  }
  return cancelled;
}

async function cancelAllSomaNotifications(
  storedIds: readonly string[],
  gateway: ReminderNotificationGateway
): Promise<string[]> {
  const scheduled = await gateway.listScheduledSomaIdentifiers();
  const ids = Array.from(new Set([...storedIds, ...scheduled]));
  return safeCancel(ids, gateway);
}

async function runReplan(options: ReplanRemindersOptions): Promise<ReminderReplanResult> {
  const gateway = options.gateway ?? expoReminderGateway;
  const storage = options.storage ?? asyncStorageAdapter;
  const now = options.now ?? Date.now();
  gateway.configureHandler();
  await gateway.ensureAndroidChannel();

  const current = await loadReminderSchedule(storage);
  const plan = buildReminderPlan(options.state, now, {
    deviceTimeZone: options.deviceTimeZone,
  });

  if (plan.items.length === 0) {
    const cancelled = await cancelAllSomaNotifications(current.ids, gateway);
    await saveReminderSchedule(
      {
        version: 1,
        ids: [],
        signature: plan.signature,
        timeZone: plan.timeZone,
        updatedAt: now,
      },
      storage
    );
    setReminderReplanStatus('disabled', null);
    return {
      ok: true,
      scheduled: 0,
      cancelled: cancelled.length,
      skipped: false,
      signature: plan.signature,
      timeZone: plan.timeZone,
    };
  }

  const permission = await gateway.getPermissions();
  if (permission.status !== 'granted') {
    const cancelled = await cancelAllSomaNotifications(current.ids, gateway);
    await saveReminderSchedule(
      {
        ...emptyReminderScheduleRecord(),
        timeZone: plan.timeZone,
        updatedAt: now,
      },
      storage
    );
    const message = 'Les notifications ne sont pas autorisées sur cet appareil.';
    setReminderReplanStatus('permission', message);
    return {
      ok: false,
      reason: 'permission',
      error: message,
      cancelled: cancelled.length,
    };
  }

  if (
    current.signature === plan.signature &&
    current.timeZone === plan.timeZone &&
    current.ids.length === plan.items.length &&
    current.ids.length > 0
  ) {
    const scheduledIds = await gateway.listScheduledSomaIdentifiers();
    const scheduledSet = new Set(scheduledIds);
    if (current.ids.every((id) => scheduledSet.has(id))) {
      setReminderReplanStatus('scheduled', null);
      return {
        ok: true,
        scheduled: 0,
        cancelled: 0,
        skipped: true,
        signature: plan.signature,
        timeZone: plan.timeZone,
      };
    }
  }

  const cancelled = await cancelAllSomaNotifications(current.ids, gateway);
  const newIds: string[] = [];
  try {
    for (const item of plan.items) {
      const identifier = await gateway.schedule({
        identifier: item.identifier,
        date: item.date,
        content: item.content,
      });
      newIds.push(identifier);
    }
  } catch (error) {
    await safeCancel(newIds, gateway);
    await saveReminderSchedule(
      {
        ...emptyReminderScheduleRecord(),
        timeZone: plan.timeZone,
        updatedAt: now,
      },
      storage
    );
    const message = errorMessage(error);
    setReminderReplanStatus('scheduling', message);
    return {
      ok: false,
      reason: 'scheduling',
      error: message,
      cancelled: cancelled.length,
    };
  }

  await saveReminderSchedule(
    {
      version: 1,
      ids: newIds,
      signature: plan.signature,
      timeZone: plan.timeZone,
      updatedAt: now,
    },
    storage
  );
  setReminderReplanStatus('scheduled', null);
  return {
    ok: true,
    scheduled: newIds.length,
    cancelled: cancelled.length,
    skipped: false,
    signature: plan.signature,
    timeZone: plan.timeZone,
  };
}

/**
 * Replanifie les notifications locales de façon atomique et sérialisée :
 * annule toujours les anciens identifiants (stockés + orphelins `soma-reminder-*`)
 * avant de planifier les prochaines occurrences. Désactivé / aucun jour /
 * permission refusée → tout est annulé proprement, aucune notification ne reste.
 */
export function replanReminders(options: ReplanRemindersOptions): Promise<ReminderReplanResult> {
  const runTask = async (): Promise<ReminderReplanResult> => {
    try {
      return await runReplan(options);
    } catch (error) {
      const message = errorMessage(error);
      setReminderReplanStatus('scheduling', message);
      return { ok: false, reason: 'scheduling', error: message, cancelled: 0 };
    }
  };
  const run = replanQueue.then(runTask, runTask);
  replanQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

/** Attend la fin des replanifications en cours (tests, fermeture). */
export function waitForReminderReplans(): Promise<void> {
  return replanQueue;
}
