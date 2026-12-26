import * as Notifications from 'expo-notifications';
import { Linking, Platform } from 'react-native';

import {
  REMINDER_ANDROID_CHANNEL_DESCRIPTION,
  REMINDER_ANDROID_CHANNEL_ID,
  REMINDER_ANDROID_CHANNEL_NAME,
  expoReminderGateway,
  getReminderPermission,
  openNotificationSettings,
  requestReminderPermission,
} from '@/reminders';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
  },
}));

function permissionResponse(
  overrides: Record<string, unknown>
): Notifications.NotificationPermissionsStatus {
  return {
    status: 'undetermined',
    granted: false,
    canAskAgain: true,
    expires: 'never',
    ...overrides,
  } as unknown as Notifications.NotificationPermissionsStatus;
}

async function withPlatform<T>(os: string, run: () => Promise<T>): Promise<T> {
  const original = Platform.OS;
  Object.defineProperty(Platform, 'OS', { value: os, configurable: true });
  try {
    return await run();
  } finally {
    Object.defineProperty(Platform, 'OS', { value: original, configurable: true });
  }
}

describe('passerelle expo-notifications (P3.2)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('configure le handler d’affichage une seule fois', async () => {
    expoReminderGateway.configureHandler();
    expoReminderGateway.configureHandler();
    expect(Notifications.setNotificationHandler).toHaveBeenCalledTimes(1);
    const handler = jest.mocked(Notifications.setNotificationHandler).mock.calls[0]?.[0];
    expect(handler).toBeDefined();
    const behavior = await handler?.handleNotification({} as Notifications.Notification);
    expect(behavior).toEqual({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    });
  });

  it('crée le canal Android dédié uniquement sur Android', async () => {
    await withPlatform('ios', () => expoReminderGateway.ensureAndroidChannel());
    expect(Notifications.setNotificationChannelAsync).not.toHaveBeenCalled();

    await withPlatform('android', () => expoReminderGateway.ensureAndroidChannel());
    expect(Notifications.setNotificationChannelAsync).toHaveBeenCalledWith(
      REMINDER_ANDROID_CHANNEL_ID,
      {
        name: REMINDER_ANDROID_CHANNEL_NAME,
        description: REMINDER_ANDROID_CHANNEL_DESCRIPTION,
        importance: 5,
      }
    );
  });

  it('lit et demande la permission avec les options iOS adaptées', async () => {
    jest
      .mocked(Notifications.getPermissionsAsync)
      .mockResolvedValueOnce(permissionResponse({ status: 'granted', granted: true }))
      .mockResolvedValueOnce(permissionResponse({ status: 'denied', canAskAgain: false }))
      .mockResolvedValueOnce(
        permissionResponse({ status: 'undetermined', ios: { status: 3 } as never })
      );
    await expect(getReminderPermission()).resolves.toEqual({
      status: 'granted',
      canAskAgain: true,
    });
    await expect(getReminderPermission()).resolves.toEqual({
      status: 'denied',
      canAskAgain: false,
    });
    await expect(getReminderPermission()).resolves.toEqual({
      status: 'granted',
      canAskAgain: true,
    });

    jest
      .mocked(Notifications.requestPermissionsAsync)
      .mockResolvedValue(permissionResponse({ status: 'granted', granted: true }));
    await expect(requestReminderPermission()).resolves.toEqual({
      status: 'granted',
      canAskAgain: true,
    });
    expect(Notifications.requestPermissionsAsync).toHaveBeenCalledWith({
      ios: { allowAlert: true, allowBadge: false, allowSound: true },
    });

    jest
      .mocked(Notifications.getPermissionsAsync)
      .mockRejectedValueOnce(new Error('module absent'));
    await expect(getReminderPermission()).resolves.toEqual({
      status: 'undetermined',
      canAskAgain: true,
    });
  });

  it('planifie une notification datée avec contenu, data et canal Android', async () => {
    jest.mocked(Notifications.scheduleNotificationAsync).mockResolvedValueOnce('scheduled-id');
    const input = {
      identifier: 'soma-reminder-1',
      date: 1_800_000_000_000,
      content: {
        title: "C'est l'heure de ta séance A",
        body: 'Corps',
        data: {
          kind: 'soma-reminder' as const,
          url: 'soma://player?programId=full-body-maison&session=A',
          programId: 'full-body-maison',
          sessionId: 'A',
        },
      },
    };
    await withPlatform('android', async () => {
      await expect(expoReminderGateway.schedule(input)).resolves.toBe('scheduled-id');
    });
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledWith({
      identifier: 'soma-reminder-1',
      content: {
        title: "C'est l'heure de ta séance A",
        body: 'Corps',
        data: input.content.data,
        sound: 'default',
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: input.date,
        channelId: REMINDER_ANDROID_CHANNEL_ID,
      },
    });

    await withPlatform('ios', async () => {
      await expoReminderGateway.schedule(input);
    });
    const iosCall = jest.mocked(Notifications.scheduleNotificationAsync).mock.calls[1]?.[0];
    expect(iosCall?.trigger).toEqual({
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: input.date,
    });
  });

  it('liste uniquement les notifications Soma et annule par identifiant', async () => {
    jest.mocked(Notifications.getAllScheduledNotificationsAsync).mockResolvedValueOnce([
      {
        identifier: 'soma-reminder-123',
        content: { title: 't', body: 'b', data: {} },
        trigger: null,
      },
      {
        identifier: 'autre',
        content: { title: 't', body: 'b', data: { kind: 'soma-reminder' } },
        trigger: null,
      },
      {
        identifier: 'tiers',
        content: { title: 't', body: 'b', data: { kind: 'autre' } },
        trigger: null,
      },
    ] as unknown as Notifications.NotificationRequest[]);
    await expect(expoReminderGateway.listScheduledSomaIdentifiers()).resolves.toEqual([
      'soma-reminder-123',
      'autre',
    ]);
    await expoReminderGateway.cancel('soma-reminder-123');
    expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith(
      'soma-reminder-123'
    );

    jest
      .mocked(Notifications.getAllScheduledNotificationsAsync)
      .mockRejectedValueOnce(new Error('indisponible'));
    await expect(expoReminderGateway.listScheduledSomaIdentifiers()).resolves.toEqual([]);
  });

  it('ouvre les réglages système sans lever d’erreur', () => {
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    openNotificationSettings();
    expect(openSettings).toHaveBeenCalledTimes(1);
    openSettings.mockRejectedValueOnce(new Error('refusé'));
    expect(() => openNotificationSettings()).not.toThrow();
  });
});
