/* eslint-env jest */
import type { NotificationResponse } from 'expo-notifications';

import type {
  ReminderNotificationGateway,
  ReminderPermissionState,
  ScheduleReminderInput,
} from '@/reminders';

export interface FakeReminderGatewayOptions {
  permission?: ReminderPermissionState;
  requestResult?: ReminderPermissionState;
}

export function createFakeReminderGateway(options: FakeReminderGatewayOptions = {}) {
  let permission: ReminderPermissionState = options.permission ?? {
    status: 'granted',
    canAskAgain: true,
  };
  let requestResult: ReminderPermissionState = options.requestResult ?? permission;
  const scheduled = new Map<string, ScheduleReminderInput>();
  const callOrder: string[] = [];
  let responseListener: ((response: NotificationResponse) => void) | null = null;
  let lastResponse: NotificationResponse | null = null;

  const configureHandler = jest.fn();
  const ensureAndroidChannel = jest.fn(async () => {
    callOrder.push('channel');
  });
  const getPermissions = jest.fn(async () => permission);
  const requestPermissions = jest.fn(async () => {
    permission = requestResult;
    return permission;
  });
  const schedule = jest.fn(async (input: ScheduleReminderInput) => {
    callOrder.push(`schedule:${input.identifier}`);
    scheduled.set(input.identifier, input);
    return input.identifier;
  });
  const cancel = jest.fn(async (identifier: string) => {
    callOrder.push(`cancel:${identifier}`);
    scheduled.delete(identifier);
  });
  const listScheduledSomaIdentifiers = jest.fn(async () => Array.from(scheduled.keys()));
  const addResponseListener = jest.fn((listener: (response: NotificationResponse) => void) => {
    responseListener = listener;
    return () => {
      if (responseListener === listener) responseListener = null;
    };
  });
  const getLastResponse = jest.fn(() => lastResponse);
  const clearLastResponse = jest.fn(() => {
    lastResponse = null;
  });

  const gateway: ReminderNotificationGateway = {
    configureHandler,
    ensureAndroidChannel,
    getPermissions,
    requestPermissions,
    schedule,
    cancel,
    listScheduledSomaIdentifiers,
    addResponseListener,
    getLastResponse,
    clearLastResponse,
  };

  return {
    gateway,
    scheduled,
    callOrder,
    mocks: {
      configureHandler,
      ensureAndroidChannel,
      getPermissions,
      requestPermissions,
      schedule,
      cancel,
      listScheduledSomaIdentifiers,
      addResponseListener,
      getLastResponse,
      clearLastResponse,
    },
    setPermission(next: ReminderPermissionState) {
      permission = next;
    },
    setRequestResult(next: ReminderPermissionState) {
      requestResult = next;
    },
    setLastResponse(next: NotificationResponse | null) {
      lastResponse = next;
    },
    triggerResponse(data: Record<string, unknown>) {
      const response = {
        actionIdentifier: 'expo.modules.notifications.actions.DEFAULT',
        notification: {
          date: 0,
          request: {
            identifier: 'soma-reminder-test',
            content: { title: 't', body: 'b', data },
            trigger: null,
          },
        },
      } as unknown as NotificationResponse;
      responseListener?.(response);
      return response;
    },
  };
}
