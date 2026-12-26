import * as Notifications from 'expo-notifications';
import type { AndroidImportance } from 'expo-notifications';
import { Linking, Platform } from 'react-native';

import type { ReminderNotificationData } from './plan';

/** Canal Android dédié aux rappels de séance (doit correspondre à app.json). */
export const REMINDER_ANDROID_CHANNEL_ID = 'soma-reminders';
export const REMINDER_ANDROID_CHANNEL_NAME = 'Rappels de séance';
export const REMINDER_ANDROID_CHANNEL_DESCRIPTION =
  'Rappels hebdomadaires pour lancer tes séances Soma';
/** `AndroidImportance.DEFAULT` (valeur 5) sans import runtime de l'enum. */
export const REMINDER_ANDROID_CHANNEL_IMPORTANCE = 5 as AndroidImportance;
const IOS_AUTHORIZATION_PROVISIONAL = 3;
const IOS_AUTHORIZATION_EPHEMERAL = 4;

export type ReminderPermissionStatus = 'granted' | 'denied' | 'undetermined';

export interface ReminderPermissionState {
  status: ReminderPermissionStatus;
  canAskAgain: boolean;
}

export interface ScheduleReminderInput {
  identifier: string;
  date: number;
  content: {
    title: string;
    body: string;
    data: ReminderNotificationData;
  };
}

export interface ReminderNotificationGateway {
  configureHandler(): void;
  ensureAndroidChannel(): Promise<void>;
  getPermissions(): Promise<ReminderPermissionState>;
  requestPermissions(): Promise<ReminderPermissionState>;
  schedule(input: ScheduleReminderInput): Promise<string>;
  cancel(identifier: string): Promise<void>;
  listScheduledSomaIdentifiers(): Promise<string[]>;
  addResponseListener(listener: (response: Notifications.NotificationResponse) => void): () => void;
  getLastResponse(): Notifications.NotificationResponse | null;
  clearLastResponse(): void;
}

function mapPermission(
  permission: Notifications.NotificationPermissionsStatus
): ReminderPermissionState {
  const iosStatus = permission.ios?.status;
  const provisional =
    iosStatus === IOS_AUTHORIZATION_PROVISIONAL || iosStatus === IOS_AUTHORIZATION_EPHEMERAL;
  const granted = permission.granted || provisional || permission.status === 'granted';
  const status: ReminderPermissionStatus = granted
    ? 'granted'
    : permission.status === 'denied'
      ? 'denied'
      : 'undetermined';
  return { status, canAskAgain: permission.canAskAgain !== false };
}

let handlerConfigured = false;

function isSomaReminderData(data: unknown): boolean {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return false;
  return (data as Record<string, unknown>).kind === 'soma-reminder';
}

function isSomaReminderRequest(request: Notifications.NotificationRequest): boolean {
  if (request.identifier.startsWith('soma-reminder-')) return true;
  return isSomaReminderData(request.content.data);
}

/**
 * Implémentation réelle du service de notifications locales (aucun push
 * distant) : handler d'affichage au premier plan, canal Android dédié,
 * permissions, planification date par date et annulation par identifiant.
 */
export const expoReminderGateway: ReminderNotificationGateway = {
  configureHandler() {
    if (handlerConfigured) return;
    handlerConfigured = true;
    try {
      Notifications.setNotificationHandler({
        handleNotification: async () => ({
          shouldShowBanner: true,
          shouldShowList: true,
          shouldPlaySound: true,
          shouldSetBadge: false,
        }),
      });
    } catch {
      // Handler indisponible (environnement de test ou module absent) : sans effet.
    }
  },

  async ensureAndroidChannel() {
    if (Platform.OS !== 'android') return;
    try {
      await Notifications.setNotificationChannelAsync(REMINDER_ANDROID_CHANNEL_ID, {
        name: REMINDER_ANDROID_CHANNEL_NAME,
        description: REMINDER_ANDROID_CHANNEL_DESCRIPTION,
        importance: REMINDER_ANDROID_CHANNEL_IMPORTANCE,
      });
    } catch {
      // Canal impossible à créer : la notification utilisera le canal par défaut.
    }
  },

  async getPermissions() {
    try {
      return mapPermission(await Notifications.getPermissionsAsync());
    } catch {
      return { status: 'undetermined', canAskAgain: true };
    }
  },

  async requestPermissions() {
    try {
      const result = await Notifications.requestPermissionsAsync({
        ios: { allowAlert: true, allowBadge: false, allowSound: true },
      });
      return mapPermission(result);
    } catch {
      return { status: 'denied', canAskAgain: false };
    }
  },

  async schedule(input) {
    const trigger: Notifications.DateTriggerInput = {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: input.date,
      ...(Platform.OS === 'android' ? { channelId: REMINDER_ANDROID_CHANNEL_ID } : null),
    };
    return Notifications.scheduleNotificationAsync({
      identifier: input.identifier,
      content: {
        title: input.content.title,
        body: input.content.body,
        data: input.content.data,
        sound: 'default',
      },
      trigger,
    });
  },

  async cancel(identifier) {
    await Notifications.cancelScheduledNotificationAsync(identifier);
  },

  async listScheduledSomaIdentifiers() {
    try {
      const scheduled = await Notifications.getAllScheduledNotificationsAsync();
      return scheduled.filter(isSomaReminderRequest).map((request) => request.identifier);
    } catch {
      return [];
    }
  },

  addResponseListener(listener) {
    try {
      const subscription = Notifications.addNotificationResponseReceivedListener(listener);
      return () => {
        try {
          subscription.remove();
        } catch {
          // Déjà retiré.
        }
      };
    } catch {
      return () => undefined;
    }
  },

  getLastResponse() {
    try {
      return typeof Notifications.getLastNotificationResponse === 'function'
        ? Notifications.getLastNotificationResponse()
        : null;
    } catch {
      return null;
    }
  },

  clearLastResponse() {
    try {
      if (typeof Notifications.clearLastNotificationResponse === 'function') {
        Notifications.clearLastNotificationResponse();
      }
    } catch {
      // Sans effet.
    }
  },
};

export async function getReminderPermission(
  gateway: ReminderNotificationGateway = expoReminderGateway
): Promise<ReminderPermissionState> {
  return gateway.getPermissions();
}

export async function requestReminderPermission(
  gateway: ReminderNotificationGateway = expoReminderGateway
): Promise<ReminderPermissionState> {
  return gateway.requestPermissions();
}

/** Ouvre les réglages système de l'application (permission refusée). */
export function openNotificationSettings(): void {
  try {
    void Linking.openSettings().catch(() => undefined);
  } catch {
    // Réglages système indisponibles dans cet environnement.
  }
}
