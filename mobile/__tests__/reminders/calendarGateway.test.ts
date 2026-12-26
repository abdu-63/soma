import * as Calendar from 'expo-calendar';
import { Linking, Platform } from 'react-native';

import {
  ReminderCalendarAccessError,
  SOMA_CALENDAR_COLOR,
  SOMA_CALENDAR_TITLE,
  expoReminderCalendarGateway,
  openReminderCalendarSettings,
} from '@/reminders';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
  },
}));

function permissionResponse(overrides: Record<string, unknown>): Calendar.PermissionResponse {
  return {
    status: 'undetermined',
    granted: false,
    canAskAgain: true,
    expires: 'never',
    ...overrides,
  } as unknown as Calendar.PermissionResponse;
}

async function withPlatform<T>(os: string, run: () => Promise<T> | T): Promise<T> {
  const original = Platform.OS;
  Object.defineProperty(Platform, 'OS', { value: os, configurable: true });
  try {
    return await run();
  } finally {
    Object.defineProperty(Platform, 'OS', { value: original, configurable: true });
  }
}

const getCalendarPermissionsMock = jest.mocked(Calendar.getCalendarPermissions);
const requestCalendarPermissionsMock = jest.mocked(Calendar.requestCalendarPermissions);
const getDefaultCalendarSyncMock = jest.mocked(Calendar.getDefaultCalendarSync);
const getCalendarsMock = jest.mocked(Calendar.getCalendars);
const createCalendarMock = jest.mocked(Calendar.createCalendar);
const expoCalendarGetMock = jest.mocked(Calendar.ExpoCalendar.get);
const expoCalendarEventGetMock = jest.mocked(Calendar.ExpoCalendarEvent.get);

describe('passerelle expo-calendar (P3.3)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('lit et demande la permission en écriture seule sur iOS (accès complet ignoré)', async () => {
    getCalendarPermissionsMock.mockResolvedValueOnce(
      permissionResponse({ status: 'granted', granted: true })
    );
    await expect(
      withPlatform('ios', () => expoReminderCalendarGateway.getPermissions())
    ).resolves.toEqual({ status: 'granted', canAskAgain: true });
    expect(getCalendarPermissionsMock).toHaveBeenCalledWith(true);

    requestCalendarPermissionsMock.mockResolvedValueOnce(
      permissionResponse({ status: 'denied', canAskAgain: false })
    );
    await expect(
      withPlatform('ios', () => expoReminderCalendarGateway.requestPermissions())
    ).resolves.toEqual({ status: 'denied', canAskAgain: false });
    expect(requestCalendarPermissionsMock).toHaveBeenCalledWith(true);

    getCalendarPermissionsMock.mockRejectedValueOnce(new Error('module absent'));
    await expect(
      withPlatform('ios', () => expoReminderCalendarGateway.getPermissions())
    ).resolves.toEqual({ status: 'undetermined', canAskAgain: true });

    requestCalendarPermissionsMock.mockRejectedValueOnce(new Error('refusé'));
    await expect(
      withPlatform('ios', () => expoReminderCalendarGateway.requestPermissions())
    ).resolves.toEqual({ status: 'denied', canAskAgain: false });
  });

  it('signale le module indisponible dans Expo Go (stub Calendar@next) sans le confondre avec un refus', async () => {
    const unavailable = new Error('Calendar@next functionality is not available in Expo Go');
    getCalendarPermissionsMock.mockRejectedValueOnce(unavailable);
    await expect(
      withPlatform('ios', () => expoReminderCalendarGateway.getPermissions())
    ).resolves.toEqual({ status: 'unavailable', canAskAgain: false });
    requestCalendarPermissionsMock.mockRejectedValueOnce(unavailable);
    await expect(
      withPlatform('ios', () => expoReminderCalendarGateway.requestPermissions())
    ).resolves.toEqual({ status: 'unavailable', canAskAgain: false });
    getCalendarsMock.mockRejectedValueOnce(unavailable);
    await expect(
      withPlatform('android', () => expoReminderCalendarGateway.ensureCalendar(null))
    ).rejects.toThrow('not available in Expo Go');
  });

  it('lit et demande READ/WRITE_CALENDAR sur Android sans option writeOnly', async () => {
    getCalendarPermissionsMock.mockResolvedValueOnce(
      permissionResponse({ status: 'granted', granted: true })
    );
    await expect(
      withPlatform('android', () => expoReminderCalendarGateway.getPermissions())
    ).resolves.toEqual({ status: 'granted', canAskAgain: true });
    expect(getCalendarPermissionsMock).toHaveBeenCalledWith();

    requestCalendarPermissionsMock.mockResolvedValueOnce(
      permissionResponse({ status: 'undetermined', granted: false, canAskAgain: true })
    );
    await expect(
      withPlatform('android', () => expoReminderCalendarGateway.requestPermissions())
    ).resolves.toEqual({ status: 'undetermined', canAskAgain: true });
    expect(requestCalendarPermissionsMock).toHaveBeenCalledWith();
  });

  it('utilise le calendrier virtuel par défaut sur iOS (écriture seule)', async () => {
    getDefaultCalendarSyncMock.mockReturnValueOnce({ id: 'virtual-calendar' } as never);
    const target = await withPlatform('ios', () =>
      expoReminderCalendarGateway.ensureCalendar(null)
    );
    expect(target).toEqual({ calendarId: 'virtual-calendar', kind: 'default' });
    expect(getCalendarsMock).not.toHaveBeenCalled();
    expect(createCalendarMock).not.toHaveBeenCalled();
  });

  it('réutilise ou crée un calendrier dédié « Soma » sur Android', async () => {
    getCalendarsMock.mockResolvedValueOnce([
      { id: 'cal-pref', title: 'Perso', allowsModifications: true } as never,
      { id: 'cal-readonly', title: SOMA_CALENDAR_TITLE, allowsModifications: false } as never,
    ]);
    await expect(
      withPlatform('android', () => expoReminderCalendarGateway.ensureCalendar('cal-pref'))
    ).resolves.toEqual({ calendarId: 'cal-pref', kind: 'default' });
    expect(createCalendarMock).not.toHaveBeenCalled();

    getCalendarsMock.mockResolvedValueOnce([
      { id: 'cal-soma', title: SOMA_CALENDAR_TITLE, allowsModifications: true } as never,
    ]);
    await expect(
      withPlatform('android', () => expoReminderCalendarGateway.ensureCalendar('absent'))
    ).resolves.toEqual({ calendarId: 'cal-soma', kind: 'dedicated' });
    expect(createCalendarMock).not.toHaveBeenCalled();

    getCalendarsMock.mockResolvedValueOnce([]);
    createCalendarMock.mockResolvedValueOnce({ id: 'cal-cree' } as never);
    await expect(
      withPlatform('android', () => expoReminderCalendarGateway.ensureCalendar(null))
    ).resolves.toEqual({ calendarId: 'cal-cree', kind: 'dedicated' });
    expect(createCalendarMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: SOMA_CALENDAR_TITLE,
        color: SOMA_CALENDAR_COLOR,
        entityType: Calendar.EntityTypes.EVENT,
        source: expect.objectContaining({ isLocalAccount: true }),
      })
    );
  });

  it('vérifie l’existence du calendrier cible (iOS virtuel / Android)', async () => {
    getDefaultCalendarSyncMock.mockReturnValueOnce({ id: 'virtual-calendar' } as never);
    await expect(
      withPlatform('ios', () => expoReminderCalendarGateway.calendarExists('virtual-calendar'))
    ).resolves.toBe(true);
    getDefaultCalendarSyncMock.mockReturnValueOnce({ id: 'autre-calendar' } as never);
    await expect(
      withPlatform('ios', () => expoReminderCalendarGateway.calendarExists('virtual-calendar'))
    ).resolves.toBe(false);

    getCalendarsMock.mockResolvedValueOnce([
      { id: 'cal-soma', title: SOMA_CALENDAR_TITLE, allowsModifications: true } as never,
      { id: 'cal-read', title: 'Perso', allowsModifications: false } as never,
    ]);
    await expect(
      withPlatform('android', () => expoReminderCalendarGateway.calendarExists('cal-soma'))
    ).resolves.toBe(true);
    await expect(
      withPlatform('android', () => expoReminderCalendarGateway.calendarExists('cal-read'))
    ).resolves.toBe(false);
  });

  it('crée un événement désérialisé avec URL iOS uniquement', async () => {
    const input = {
      title: 'Soma — Séance A',
      startDate: Date.UTC(2027, 0, 4, 17, 30),
      endDate: Date.UTC(2027, 0, 4, 18, 15),
      timeZone: 'Europe/Paris',
      notes: 'Notes',
      url: 'soma://player?programId=full-body-maison&session=A',
    };
    const createEvent = jest.fn(async () => ({ id: 'evt-ios' }));
    expoCalendarGetMock.mockResolvedValueOnce({
      id: 'cal-1',
      createEvent,
    } as never);
    await expect(
      withPlatform('ios', () => expoReminderCalendarGateway.createEvent('cal-1', input))
    ).resolves.toBe('evt-ios');
    expect(expoCalendarGetMock).toHaveBeenCalledWith('cal-1');
    expect(createEvent).toHaveBeenCalledWith({
      title: input.title,
      startDate: new Date(input.startDate),
      endDate: new Date(input.endDate),
      timeZone: input.timeZone,
      notes: input.notes,
      alarms: [],
      url: input.url,
    });

    const createAndroidEvent = jest.fn(async (_details: unknown) => ({ id: 'evt-android' }));
    expoCalendarGetMock.mockResolvedValueOnce({
      id: 'cal-2',
      createEvent: createAndroidEvent,
    } as never);
    await expect(
      withPlatform('android', () => expoReminderCalendarGateway.createEvent('cal-2', input))
    ).resolves.toBe('evt-android');
    const androidDetails = createAndroidEvent.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(androidDetails).not.toHaveProperty('url');
    expect(androidDetails.startDate).toEqual(new Date(input.startDate));
  });

  it('supprime par identifiant, classe les vrais messages introuvable et signale une permission insuffisante', async () => {
    const remove = jest.fn(async () => undefined);
    expoCalendarEventGetMock.mockResolvedValueOnce({ id: 'evt-1', delete: remove } as never);
    await expect(expoReminderCalendarGateway.deleteEvent('evt-1')).resolves.toBeUndefined();
    expect(expoCalendarEventGetMock).toHaveBeenCalledWith('evt-1');
    expect(remove).toHaveBeenCalledTimes(1);

    for (const notFound of [
      'Event not found',
      'Event could not be found',
      'Event was not found',
      'Event does not exist',
      'Cannot convert undefined or null to object',
      'Cannot read properties of null',
    ]) {
      expoCalendarEventGetMock.mockRejectedValueOnce(new Error(notFound));
      await expect(expoReminderCalendarGateway.deleteEvent('inconnu')).resolves.toBeUndefined();
    }

    // Le wrapper Android peut aussi renvoyer null sans lever.
    expoCalendarEventGetMock.mockResolvedValueOnce(null as never);
    await expect(expoReminderCalendarGateway.deleteEvent('null-id')).resolves.toBeUndefined();

    expoCalendarEventGetMock.mockRejectedValueOnce(new Error('Missing permissions: CALENDAR'));
    await expect(expoReminderCalendarGateway.deleteEvent('evt-2')).rejects.toBeInstanceOf(
      ReminderCalendarAccessError
    );

    expoCalendarEventGetMock.mockRejectedValueOnce(new Error('base corrompue'));
    await expect(expoReminderCalendarGateway.deleteEvent('evt-3')).rejects.toThrow(
      'base corrompue'
    );
  });

  it('ouvre les réglages système de l’application sans lever d’erreur', () => {
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    openReminderCalendarSettings();
    expect(openSettings).toHaveBeenCalledTimes(1);
    openSettings.mockRejectedValueOnce(new Error('refusé'));
    expect(() => openReminderCalendarSettings()).not.toThrow();
  });
});
