import * as Calendar from 'expo-calendar';
import { Linking, Platform } from 'react-native';

/** Calendrier dédié créé sur Android pour ne jamais écrire dans un calendrier tiers. */
export const SOMA_CALENDAR_TITLE = 'Soma';
export const SOMA_CALENDAR_COLOR = '#FF8259';

export type ReminderCalendarPermissionStatus =
  'granted' | 'denied' | 'undetermined' | 'unavailable';

export interface ReminderCalendarPermissionState {
  status: ReminderCalendarPermissionStatus;
  canAskAgain: boolean;
}

export interface ReminderCalendarEventInput {
  title: string;
  /** Début de l'événement (epoch ms). */
  startDate: number;
  /** Fin de l'événement (epoch ms). */
  endDate: number;
  /** Fuseau IANA de la séance. */
  timeZone: string;
  notes: string;
  /** Deep link `soma://player?…`. */
  url: string;
}

export interface ReminderCalendarTarget {
  calendarId: string;
  /**
   * `dedicated` = calendrier « Soma » créé et possédé par l'app (Android),
   * `default` = calendrier par défaut / calendrier virtuel iOS (écriture seule).
   */
  kind: 'default' | 'dedicated';
}

export interface ReminderCalendarGateway {
  getPermissions(): Promise<ReminderCalendarPermissionState>;
  requestPermissions(): Promise<ReminderCalendarPermissionState>;
  /** Résout le calendrier cible (réutilise l'ID stocké, sinon calendrier Soma / défaut). */
  ensureCalendar(preferredCalendarId: string | null): Promise<ReminderCalendarTarget>;
  /** Vérifie que le calendrier cible existe encore (supprimé manuellement → replanifier). */
  calendarExists(calendarId: string): Promise<boolean>;
  /** Crée un événement et renvoie son identifiant système. */
  createEvent(calendarId: string, event: ReminderCalendarEventInput): Promise<string>;
  /**
   * Supprime uniquement un événement créé par Soma. Un identifiant inconnu
   * (déjà supprimé à la main) est ignoré ; un refus de permission lève
   * `ReminderCalendarAccessError`.
   */
  deleteEvent(eventId: string): Promise<void>;
}

/** Erreur de permission lors d'une suppression (ex. écriture seule iOS 17+). */
export class ReminderCalendarAccessError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ReminderCalendarAccessError';
  }
}

export function isReminderCalendarUnavailableError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  const code = errorCode(error);
  const text = `${code} ${message}`;
  return /not available in Expo Go|ExpoGoCalendarNextStub|Calendar@next|Cannot find native module|native module.*(?:not found|absent)|expo-calendar.*(?:unavailable|indisponible)/i.test(
    text
  );
}

function mapPermission(response: Calendar.PermissionResponse): ReminderCalendarPermissionState {
  const granted = response.granted || response.status === 'granted';
  const status: ReminderCalendarPermissionStatus = granted
    ? 'granted'
    : response.status === 'denied'
      ? 'denied'
      : 'undetermined';
  return { status, canAskAgain: response.canAskAgain !== false };
}

function errorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string') return code;
  }
  return '';
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  return 'Erreur calendrier inconnue';
}

export function isCalendarNotFoundError(error: unknown): boolean {
  const text = `${errorCode(error)} ${errorMessage(error)}`;
  return /NOT_FOUND|could not be found|cannot be found|was not found|not\s*found|no longer exists|does not exist|doesn't exist|introuvable|absent|Cannot convert undefined or null|Cannot read propert.*null|null is not an object/i.test(
    text
  );
}

function isCalendarPermissionError(error: unknown): boolean {
  const text = `${errorCode(error)} ${errorMessage(error)}`;
  return /PERMISSION|permission|not granted|denied|refus|missing access|access denied/i.test(text);
}

/**
 * Implémentation réelle `expo-calendar` (API objet SDK 58, dev build requis :
 * le module n'est pas embarqué dans Expo Go en SDK 58 ; son stub lève
 * « Calendar@next functionality is not available in Expo Go »).
 *
 * - iOS : demande l'accès **écriture seule** (`writeOnly: true`, clé
 *   `NSCalendarsWriteOnlyAccessUsageDescription`). EventKit expose alors son
 *   calendrier virtuel (`getDefaultCalendarSync`), utilisable pour créer des
 *   événements sans lire le calendrier de l'utilisateur. `expo-calendar` 58
 *   réserve `getEventById` / `delete` à l'accès complet : la suppression échoue
 *   avec `ReminderCalendarAccessError` et l'UI propose la récupération manuelle.
 * - Android : permission READ/WRITE_CALENDAR, calendrier dédié « Soma » créé
 *   (ou réutilisé) pour ne jamais toucher aux calendriers tiers.
 */
export const expoReminderCalendarGateway: ReminderCalendarGateway = {
  async getPermissions() {
    try {
      const response =
        Platform.OS === 'ios'
          ? await Calendar.getCalendarPermissions(true)
          : await Calendar.getCalendarPermissions();
      return mapPermission(response);
    } catch (error) {
      if (isReminderCalendarUnavailableError(error)) {
        return { status: 'unavailable', canAskAgain: false };
      }
      return { status: 'undetermined', canAskAgain: true };
    }
  },

  async requestPermissions() {
    try {
      const response =
        Platform.OS === 'ios'
          ? await Calendar.requestCalendarPermissions(true)
          : await Calendar.requestCalendarPermissions();
      return mapPermission(response);
    } catch (error) {
      if (isReminderCalendarUnavailableError(error)) {
        return { status: 'unavailable', canAskAgain: false };
      }
      return { status: 'denied', canAskAgain: false };
    }
  },

  async ensureCalendar(preferredCalendarId) {
    if (Platform.OS === 'ios') {
      const calendar = Calendar.getDefaultCalendarSync();
      return { calendarId: calendar.id, kind: 'default' };
    }
    const calendars = await Calendar.getCalendars(Calendar.EntityTypes.EVENT);
    const writable = calendars.filter((calendar) => calendar.allowsModifications);
    if (preferredCalendarId !== null) {
      const preferred = writable.find((calendar) => calendar.id === preferredCalendarId);
      if (preferred) {
        return {
          calendarId: preferred.id,
          kind: preferred.title === SOMA_CALENDAR_TITLE ? 'dedicated' : 'default',
        };
      }
    }
    const existing = writable.find((calendar) => calendar.title === SOMA_CALENDAR_TITLE);
    if (existing) {
      return { calendarId: existing.id, kind: 'dedicated' };
    }
    const created = await Calendar.createCalendar({
      title: SOMA_CALENDAR_TITLE,
      name: SOMA_CALENDAR_TITLE,
      color: SOMA_CALENDAR_COLOR,
      entityType: Calendar.EntityTypes.EVENT,
      ownerAccount: SOMA_CALENDAR_TITLE,
      accessLevel: Calendar.CalendarAccessLevel.OWNER,
      source: {
        type: Calendar.SourceType.LOCAL,
        name: SOMA_CALENDAR_TITLE,
        isLocalAccount: true,
      },
    });
    return { calendarId: created.id, kind: 'dedicated' };
  },

  async calendarExists(calendarId) {
    if (Platform.OS === 'ios') {
      const calendar = Calendar.getDefaultCalendarSync();
      return calendar.id === calendarId;
    }
    const calendars = await Calendar.getCalendars(Calendar.EntityTypes.EVENT);
    return calendars.some((calendar) => calendar.id === calendarId && calendar.allowsModifications);
  },

  async createEvent(calendarId, input) {
    const calendar = await Calendar.ExpoCalendar.get(calendarId);
    if (!calendar) throw new Error('Calendrier introuvable');
    const event = await calendar.createEvent({
      title: input.title,
      startDate: new Date(input.startDate),
      endDate: new Date(input.endDate),
      timeZone: input.timeZone,
      notes: input.notes,
      alarms: [],
      ...(Platform.OS === 'ios' ? { url: input.url } : null),
    });
    return event.id;
  },

  async deleteEvent(eventId) {
    try {
      const event = await Calendar.ExpoCalendarEvent.get(eventId);
      if (!event) return;
      await event.delete();
    } catch (error) {
      if (isCalendarNotFoundError(error)) return;
      if (isCalendarPermissionError(error)) {
        throw new ReminderCalendarAccessError(errorMessage(error));
      }
      throw error;
    }
  },
};

/** Ouvre les réglages système de l'application (permission calendrier refusée). */
export function openReminderCalendarSettings(): void {
  try {
    void Linking.openSettings().catch(() => undefined);
  } catch {
    // Réglages système indisponibles dans cet environnement.
  }
}
