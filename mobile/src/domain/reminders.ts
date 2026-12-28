import { isPresetSessionFor } from './presets';
import type { CustomProgram, ReminderSettings } from './types';
import { isPresetProgramId } from './types';

/** Jours ISO : 0 = lundi … 6 = dimanche (ordre de la semaine française). */
export const REMINDER_DAY_LABELS = [
  'lundi',
  'mardi',
  'mercredi',
  'jeudi',
  'vendredi',
  'samedi',
  'dimanche',
] as const;

export const REMINDER_DAY_SHORT_LABELS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'] as const;

export const REMINDER_TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export const REMINDER_ERRORS = {
  invalidTime: 'Choisis une heure valide au format HH:MM.',
  noDays: 'Choisis au moins un jour pour activer les rappels.',
  invalidTimezone: 'Fuseau horaire invalide.',
  invalidDays: 'Jours de rappel invalides.',
  invalidProgram: 'Programme de rappel introuvable.',
  invalidSession: 'Séance de rappel introuvable.',
} as const;

export function defaultReminderSettings(): ReminderSettings {
  return {
    enabled: false,
    days: [],
    time: '18:00',
    timezone: null,
    programId: null,
    sessionId: null,
  };
}

export function isValidReminderDay(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 6;
}

export function normalizeReminderDays(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const days = new Set<number>();
  for (const item of raw) {
    if (isValidReminderDay(item)) days.add(item);
  }
  return Array.from(days).sort((a, b) => a - b);
}

export function isValidReminderTime(value: unknown): value is string {
  return typeof value === 'string' && REMINDER_TIME_PATTERN.test(value);
}

export function parseReminderTime(value: string): { hour: number; minute: number } | null {
  if (!isValidReminderTime(value)) return null;
  const [hours, minutes] = value.split(':');
  return { hour: Number(hours), minute: Number(minutes) };
}

export function formatReminderTime(hour: number, minute: number): string {
  const h = ((Math.trunc(hour) % 24) + 24) % 24;
  const m = ((Math.trunc(minute) % 60) + 60) % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** Décale une heure HH:MM (modulo 24 h) ; heure invalide → repli sur 18:00. */
export function adjustReminderTime(time: string, deltaHours: number, deltaMinutes: number): string {
  const parsed = parseReminderTime(time) ?? { hour: 18, minute: 0 };
  const total =
    (((parsed.hour * 60 + parsed.minute + deltaHours * 60 + deltaMinutes) % 1440) + 1440) % 1440;
  return formatReminderTime(Math.floor(total / 60), total % 60);
}

/** IANA timezone valide pour `Intl.DateTimeFormat` (ex. Europe/Paris). */
export function isValidTimeZone(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (trimmed.length < 1 || trimmed.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: trimmed }).format(0);
    return true;
  } catch {
    return false;
  }
}

/** Fuseau de l'appareil (IANA), repli `UTC` si indisponible. */
export function detectDeviceTimeZone(): string {
  try {
    const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return isValidTimeZone(resolved) ? resolved.trim() : 'UTC';
  } catch {
    return 'UTC';
  }
}

function isNonEmptyId(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 64;
}

/**
 * Reconcile la cible d'un rappel avec les programmes existants : un programme
 * personnalisé supprimé retombe sur la séance suivante suggérée ; une séance
 * supprimée retombe sur la séance suivante du programme.
 */
export function reconcileReminderTarget(
  reminders: ReminderSettings,
  programs: readonly CustomProgram[]
): ReminderSettings {
  if (reminders.programId === null) {
    return reminders.sessionId === null ? reminders : { ...reminders, sessionId: null };
  }
  if (isPresetProgramId(reminders.programId)) {
    if (
      reminders.sessionId === null ||
      isPresetSessionFor(reminders.programId, reminders.sessionId)
    ) {
      return reminders;
    }
    return { ...reminders, sessionId: null };
  }
  const program = programs.find((candidate) => candidate.id === reminders.programId);
  if (!program) {
    return { ...reminders, programId: null, sessionId: null };
  }
  if (
    reminders.sessionId === null ||
    program.sessions.some((session) => session.id === reminders.sessionId)
  ) {
    return reminders;
  }
  return { ...reminders, sessionId: null };
}

/**
 * Normalisation rétrocompatible d'un état stocké/synchronisé : champs absents
 * ou invalides → valeurs par défaut sûres, sans jamais activer de rappel sans
 * jour valide ni cibler un programme absent.
 */
export function normalizeReminderSettings(
  raw: unknown,
  programs?: readonly CustomProgram[]
): ReminderSettings {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return defaultReminderSettings();
  }
  const source = raw as Record<string, unknown>;
  const days = normalizeReminderDays(source.days);
  const time = isValidReminderTime(source.time) ? source.time : '18:00';
  const timezone = isValidTimeZone(source.timezone) ? source.timezone.trim() : null;
  const programId = isNonEmptyId(source.programId) ? source.programId.trim() : null;
  let sessionId = isNonEmptyId(source.sessionId) ? source.sessionId.trim() : null;
  if (programId === null) sessionId = null;
  else if (isPresetProgramId(programId) && !isPresetSessionFor(programId, sessionId)) {
    sessionId = null;
  }
  const candidate: ReminderSettings = {
    enabled: source.enabled === true && days.length > 0,
    days,
    time,
    timezone,
    programId,
    sessionId,
  };
  return programs === undefined ? candidate : reconcileReminderTarget(candidate, programs);
}

export type ReminderValidationResult =
  { ok: true; reminders: ReminderSettings } | { ok: false; error: string };

/** Valide et normalise les réglages de rappel avant mutation ou activation. */
export function validateReminderSettings(
  input: ReminderSettings,
  programs?: readonly CustomProgram[]
): ReminderValidationResult {
  if (!Array.isArray(input.days)) return { ok: false, error: REMINDER_ERRORS.invalidDays };
  const seen = new Set<number>();
  for (const day of input.days) {
    if (!isValidReminderDay(day)) return { ok: false, error: REMINDER_ERRORS.invalidDays };
    seen.add(day);
  }
  const days = Array.from(seen).sort((a, b) => a - b);
  if (!isValidReminderTime(input.time)) return { ok: false, error: REMINDER_ERRORS.invalidTime };
  if (input.timezone !== null && !isValidTimeZone(input.timezone)) {
    return { ok: false, error: REMINDER_ERRORS.invalidTimezone };
  }
  if (input.enabled && days.length === 0) return { ok: false, error: REMINDER_ERRORS.noDays };
  if (input.programId !== null && !isNonEmptyId(input.programId)) {
    return { ok: false, error: REMINDER_ERRORS.invalidProgram };
  }
  if (input.sessionId !== null && !isNonEmptyId(input.sessionId)) {
    return { ok: false, error: REMINDER_ERRORS.invalidSession };
  }
  const programId = input.programId === null ? null : input.programId.trim();
  let sessionId = input.sessionId === null ? null : input.sessionId.trim();
  if (programId === null) {
    sessionId = null;
  } else if (isPresetProgramId(programId)) {
    if (sessionId !== null && !isPresetSessionFor(programId, sessionId)) {
      return { ok: false, error: REMINDER_ERRORS.invalidSession };
    }
  } else if (programs) {
    const program = programs.find((candidate) => candidate.id === programId);
    if (!program) return { ok: false, error: REMINDER_ERRORS.invalidProgram };
    if (sessionId !== null && !program.sessions.some((session) => session.id === sessionId)) {
      return { ok: false, error: REMINDER_ERRORS.invalidSession };
    }
  }
  return {
    ok: true,
    reminders: {
      enabled: input.enabled,
      days,
      time: input.time,
      timezone: input.timezone === null ? null : input.timezone.trim(),
      programId,
      sessionId,
    },
  };
}

/** Résumé lisible pour les Réglages et les tests (« Rappels : lundi … à 18:30 »). */
export function describeReminderSchedule(reminders: ReminderSettings): string {
  if (!reminders.enabled) return 'Rappels désactivés';
  const days = normalizeReminderDays(reminders.days);
  if (days.length === 0) return 'Aucun jour sélectionné';
  const labels = days.map((day) => REMINDER_DAY_LABELS[day]);
  const time = isValidReminderTime(reminders.time) ? reminders.time : '18:00';
  return `Rappels : ${labels.join(', ')} à ${time}`;
}
