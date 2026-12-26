/* eslint-env jest */
import {
  ReminderCalendarAccessError,
  type ReminderCalendarEventInput,
  type ReminderCalendarGateway,
  type ReminderCalendarPermissionState,
  type ReminderCalendarTarget,
} from '@/reminders';

export interface FakeCalendarEventRecord {
  calendarId: string;
  event: ReminderCalendarEventInput;
  external: boolean;
}

export interface FakeReminderCalendarGatewayOptions {
  permission?: ReminderCalendarPermissionState;
  requestResult?: ReminderCalendarPermissionState;
  calendarId?: string;
  calendarKind?: ReminderCalendarTarget['kind'];
}

export function createFakeReminderCalendarGateway(
  options: FakeReminderCalendarGatewayOptions = {}
) {
  let permission: ReminderCalendarPermissionState = options.permission ?? {
    status: 'granted',
    canAskAgain: true,
  };
  let requestResult: ReminderCalendarPermissionState = options.requestResult ?? {
    status: 'granted',
    canAskAgain: true,
  };
  let forbidDeletes = false;
  let calendarExists = true;
  let eventCounter = 0;
  const events = new Map<string, FakeCalendarEventRecord>();
  const callOrder: string[] = [];

  const getPermissions = jest.fn(async () => permission);
  const requestPermissions = jest.fn(async () => {
    callOrder.push('requestPermissions');
    permission = requestResult;
    return permission;
  });
  const ensureCalendar = jest.fn(async (preferredCalendarId: string | null) => {
    callOrder.push(`ensureCalendar:${preferredCalendarId ?? 'none'}`);
    const target: ReminderCalendarTarget = {
      calendarId: preferredCalendarId ?? options.calendarId ?? 'soma-calendar-id',
      kind: options.calendarKind ?? 'dedicated',
    };
    return target;
  });
  const calendarExistsMock = jest.fn(async (_calendarId: string) => calendarExists);
  const createEvent = jest.fn(async (calendarId: string, input: ReminderCalendarEventInput) => {
    eventCounter += 1;
    const id = `soma-calendar-event-${eventCounter}`;
    events.set(id, { calendarId, event: input, external: false });
    callOrder.push(`create:${id}`);
    return id;
  });
  const deleteEvent = jest.fn(async (eventId: string) => {
    callOrder.push(`delete:${eventId}`);
    if (forbidDeletes) throw new ReminderCalendarAccessError('accès écriture seule');
    const existing = events.get(eventId);
    if (!existing) return;
    events.delete(eventId);
  });

  const gateway: ReminderCalendarGateway = {
    getPermissions,
    requestPermissions,
    ensureCalendar,
    calendarExists: calendarExistsMock,
    createEvent,
    deleteEvent,
  };

  return {
    gateway,
    events,
    callOrder,
    mocks: {
      getPermissions,
      requestPermissions,
      ensureCalendar,
      calendarExists: calendarExistsMock,
      createEvent,
      deleteEvent,
    },
    setPermission(next: ReminderCalendarPermissionState) {
      permission = next;
    },
    setRequestResult(next: ReminderCalendarPermissionState) {
      requestResult = next;
    },
    setForbidDeletes(next: boolean) {
      forbidDeletes = next;
    },
    setCalendarExists(next: boolean) {
      calendarExists = next;
    },
    addExternalEvent(eventId: string, calendarId = 'other-calendar') {
      events.set(eventId, {
        calendarId,
        event: {
          title: 'Événement tiers',
          startDate: 1,
          endDate: 2,
          timeZone: 'UTC',
          notes: '',
          url: '',
        },
        external: true,
      });
    },
    createdEvents() {
      return Array.from(events.values()).filter((entry) => !entry.external);
    },
  };
}
