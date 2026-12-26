import {
  detectDeviceTimeZone,
  isValidTimeZone,
  normalizeReminderDays,
  parseReminderTime,
} from '@/domain/reminders';
import type { ReminderSettings } from '@/domain/types';

const DAY_MS = 24 * 60 * 60 * 1000;
const formatterCache = new Map<string, Intl.DateTimeFormat>();

export interface ZonedDateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  /** Jour ISO : 0 = lundi … 6 = dimanche. */
  weekday: number;
}

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  const cached = formatterCache.get(timeZone);
  if (cached) return cached;
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    calendar: 'gregory',
    numberingSystem: 'latn',
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  formatterCache.set(timeZone, formatter);
  return formatter;
}

export function isoWeekdayFromCivilDate(year: number, month: number, day: number): number {
  const utcDay = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return (utcDay + 6) % 7;
}

/** Décompose un instant (epoch ms) dans le fuseau IANA demandé. */
export function getZonedDateParts(epochMs: number, timeZone: string): ZonedDateParts {
  const parts = formatterFor(timeZone).formatToParts(new Date(epochMs));
  let year = 1970;
  let month = 1;
  let day = 1;
  let hour = 0;
  let minute = 0;
  let second = 0;
  for (const part of parts) {
    const value = Number(part.value);
    if (!Number.isFinite(value)) continue;
    if (part.type === 'year') year = value;
    else if (part.type === 'month') month = value;
    else if (part.type === 'day') day = value;
    else if (part.type === 'hour') hour = value === 24 ? 0 : value;
    else if (part.type === 'minute') minute = value;
    else if (part.type === 'second') second = value;
  }
  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    weekday: isoWeekdayFromCivilDate(year, month, day),
  };
}

function timeZoneOffsetMs(epochMs: number, timeZone: string): number {
  const parts = getZonedDateParts(epochMs, timeZone);
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second
  );
  const truncated = Math.floor(epochMs / 1000) * 1000;
  return asUtc - truncated;
}

/**
 * Convertit une date/heure locale d'un fuseau IANA en epoch ms.
 * Renvoie `null` pour une heure locale inexistante (avancement DST, ex. 02:30
 * le jour du passage à l'heure d'été) : cette occurrence est ignorée plutôt que
 * décalée silencieusement. Pour une heure ambiguë (recul DST, heure répétée
 * deux fois), une seule occurrence est retenue de façon déterministe : selon
 * le fuseau et son décalage, l'algorithme retient la première ou la seconde
 * occurrence (ex. Europe/Paris retient la seconde, America/New_York la
 * première) — jamais de doublon.
 */
export function zonedDateTimeToEpochMs(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string
): number | null {
  if (!isValidTimeZone(timeZone)) return null;
  const guess = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  const firstOffset = timeZoneOffsetMs(guess, timeZone);
  let candidate = guess - firstOffset;
  const secondOffset = timeZoneOffsetMs(candidate, timeZone);
  if (secondOffset !== firstOffset) candidate = guess - secondOffset;
  const check = getZonedDateParts(candidate, timeZone);
  if (
    check.year !== year ||
    check.month !== month ||
    check.day !== day ||
    check.hour !== hour ||
    check.minute !== minute
  ) {
    return null;
  }
  return candidate;
}

/** Fuseau effectif d'un rappel : fuseau fixé s'il est valide, sinon appareil. */
export function resolveReminderTimezone(
  reminders: Pick<ReminderSettings, 'timezone'>,
  deviceTimeZone: string = detectDeviceTimeZone()
): string {
  if (reminders.timezone !== null && isValidTimeZone(reminders.timezone)) {
    return reminders.timezone.trim();
  }
  if (isValidTimeZone(deviceTimeZone)) return deviceTimeZone.trim();
  return detectDeviceTimeZone();
}

export interface UpcomingOccurrencesOptions {
  /** Instant de référence (epoch ms) : seules les occurrences strictement futures sont renvoyées. */
  from: number;
  /** Nombre maximum d'occurrences. */
  count: number;
  /** Force le fuseau effectif (tests / calcul) au lieu de résoudre depuis les réglages. */
  timeZone?: string;
  /** Fuseau de l'appareil utilisé quand `reminders.timezone` est null. */
  deviceTimeZone?: string;
  /** Fenêtre de recherche maximale en jours (garde-fou). */
  maxDays?: number;
}

/**
 * Calcule les prochaines occurrences locales d'un rappel hebdomadaire
 * (jours ISO 0 = lundi … 6 = dimanche) à l'heure `HH:MM` dans le fuseau résolu.
 * Gère les changements de semaine, de fuseau et l'heure d'été (l'heure murale
 * reste constante, l'epoch UTC s'ajuste). Aucun jour / rappel désactivé → [].
 */
export function nextReminderOccurrences(
  reminders: Pick<ReminderSettings, 'enabled' | 'days' | 'time' | 'timezone'>,
  options: UpcomingOccurrencesOptions
): number[] {
  if (!reminders.enabled) return [];
  const count = Math.floor(options.count);
  if (!Number.isFinite(count) || count <= 0) return [];
  const days = normalizeReminderDays(reminders.days);
  if (days.length === 0) return [];
  const parsedTime = parseReminderTime(reminders.time);
  if (!parsedTime) return [];
  const timeZone =
    options.timeZone !== undefined && isValidTimeZone(options.timeZone)
      ? options.timeZone.trim()
      : resolveReminderTimezone(reminders, options.deviceTimeZone);
  if (!Number.isFinite(options.from)) return [];
  const daysSet = new Set(days);
  const startParts = getZonedDateParts(options.from, timeZone);
  const startCivil = Date.UTC(startParts.year, startParts.month - 1, startParts.day);
  const maxDays = Math.max(14, Math.floor(options.maxDays ?? Math.max(370, count * 7 + 14)));
  const occurrences: number[] = [];
  for (let offset = 0; offset <= maxDays && occurrences.length < count; offset += 1) {
    const civil = new Date(startCivil + offset * DAY_MS);
    const year = civil.getUTCFullYear();
    const month = civil.getUTCMonth() + 1;
    const day = civil.getUTCDate();
    const weekday = (civil.getUTCDay() + 6) % 7;
    if (!daysSet.has(weekday)) continue;
    const epoch = zonedDateTimeToEpochMs(
      year,
      month,
      day,
      parsedTime.hour,
      parsedTime.minute,
      timeZone
    );
    if (epoch === null) continue;
    if (epoch > options.from) occurrences.push(epoch);
  }
  return occurrences;
}

/** Prochaine occurrence unique (ou null si désactivé / aucun jour valide). */
export function nextReminderOccurrence(
  reminders: Pick<ReminderSettings, 'enabled' | 'days' | 'time' | 'timezone'>,
  options: Omit<UpcomingOccurrencesOptions, 'count'>
): number | null {
  const [first] = nextReminderOccurrences(reminders, { ...options, count: 1 });
  return first ?? null;
}
