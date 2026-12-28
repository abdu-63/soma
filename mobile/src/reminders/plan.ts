import {
  PRESET_PROGRAM_ID,
  findResolvedProgram,
  isPresetProgramId,
  isPresetSessionFor,
  resolveWorkoutSession,
  suggestNextSession,
} from '@/domain';
import type { AppState, ReminderSettings, SessionId, WorkoutLog, WorkoutTarget } from '@/domain';

import { nextReminderOccurrences, resolveReminderTimezone } from './occurrences';

/** 8 semaines maximum de rappels planifiés (≤ 56 notifications, limite iOS 64). */
export const REMINDER_HORIZON_WEEKS = 8;
export const REMINDER_MAX_SCHEDULED = REMINDER_HORIZON_WEEKS * 7;

export const REMINDER_NOTIFICATION_KIND = 'soma-reminder';

export interface ReminderNotificationData {
  kind: typeof REMINDER_NOTIFICATION_KIND;
  /** Deep link `soma://player?programId=…&session=…`. */
  url: string;
  programId: string;
  sessionId: string;
  [key: string]: string;
}

export interface ReminderNotificationRequest {
  identifier: string;
  date: number;
  content: {
    title: string;
    body: string;
    data: ReminderNotificationData;
  };
}

export interface ReminderPlan {
  items: ReminderNotificationRequest[];
  signature: string;
  timeZone: string;
  target: WorkoutTarget | null;
}

function latestLog(
  history: readonly WorkoutLog[],
  predicate: (log: WorkoutLog) => boolean = () => true
): WorkoutLog | null {
  let latest: WorkoutLog | null = null;
  for (const log of history) {
    if (!predicate(log)) continue;
    if (latest === null || log.finishedAt > latest.finishedAt) latest = log;
  }
  return latest;
}

function targetInProgram(
  state: Pick<AppState, 'history' | 'programs'>,
  programId: string,
  requestedSessionId: string | null
): WorkoutTarget | null {
  const program = findResolvedProgram(programId, state.programs);
  if (!program || program.sessions.length === 0) return null;
  if (requestedSessionId !== null) {
    return program.sessions.some((session) => session.id === requestedSessionId)
      ? { programId: program.id, sessionId: requestedSessionId }
      : null;
  }
  const latest = latestLog(state.history, (log) => log.programId === program.id);
  if (latest) {
    const suggestion = suggestNextSession(latest, state.programs);
    if (
      suggestion.programId === program.id &&
      program.sessions.some((session) => session.id === suggestion.sessionId)
    ) {
      return { programId: program.id, sessionId: suggestion.sessionId };
    }
  }
  const first = program.sessions[0];
  return first ? { programId: program.id, sessionId: first.id } : null;
}

/**
 * Cible proposée par défaut : cycle A → B → C → D → A selon l'historique pour le programme
 * prédéfini, séance suivante cyclique pour un programme personnalisé. Un
 * programme/séance explicitement choisi est prioritaire ; s'il a disparu, on
 * retombe sur la suggestion d'accueil.
 */
export function resolveReminderTarget(
  state: Pick<AppState, 'history' | 'programs'>,
  reminders: Pick<ReminderSettings, 'programId' | 'sessionId'>
): WorkoutTarget | null {
  if (reminders.programId !== null) {
    const explicit = targetInProgram(state, reminders.programId, reminders.sessionId);
    if (explicit) return explicit;
  }
  const latest = latestLog(state.history);
  if (latest) {
    const suggestion = suggestNextSession(latest, state.programs);
    const next = targetInProgram(state, suggestion.programId, suggestion.sessionId);
    if (next) return next;
  }
  return targetInProgram(state, PRESET_PROGRAM_ID, null);
}

export function reminderTitleForSession(
  programId: string,
  sessionId: string,
  sessionName: string
): string {
  if (isPresetProgramId(programId)) {
    const label = sessionName.trim() || `Séance ${sessionId}`;
    return `C'est l'heure de ta séance ${label}`;
  }
  const trimmed = sessionName.trim();
  const lowerFirst = trimmed.length > 0 ? trimmed.charAt(0).toLowerCase() + trimmed.slice(1) : '';
  if (/^séance\b/i.test(trimmed)) return `C'est l'heure de ta ${lowerFirst}`;
  return `C'est l'heure de ta séance ${trimmed}`;
}

export function reminderBodyForSession(
  programName: string,
  exerciseCount: number,
  estimateMinutes: number
): string {
  const details =
    exerciseCount > 0
      ? `${exerciseCount} exercice${exerciseCount > 1 ? 's' : ''} · ~${estimateMinutes} min`
      : 'séance à compléter';
  return `« ${programName} » t'attend : ${details}. Ouvre Soma pour t'entraîner.`;
}

export function buildReminderDeepLink(programId: string, sessionId: string): string {
  return `soma://player?programId=${encodeURIComponent(programId)}&session=${encodeURIComponent(
    sessionId
  )}`;
}

export function parseReminderDeepLink(url: string): WorkoutTarget | null {
  const match = /^soma:\/\/player\?(.*)$/.exec(url.trim());
  if (!match) return null;
  const params = new Map<string, string>();
  for (const entry of match[1].split('&')) {
    if (!entry) continue;
    const separator = entry.indexOf('=');
    const rawKey = separator >= 0 ? entry.slice(0, separator) : entry;
    const rawValue = separator >= 0 ? entry.slice(separator + 1) : '';
    try {
      params.set(decodeURIComponent(rawKey), decodeURIComponent(rawValue));
    } catch {
      return null;
    }
  }
  const sessionId = params.get('session');
  if (!sessionId) return null;
  const programId = params.get('programId') || PRESET_PROGRAM_ID;
  return { programId, sessionId };
}

export function hashString(value: string): string {
  let first = 0x811c9dc5;
  let second = 0x9e3779b9;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    first ^= code;
    first = Math.imul(first, 0x01000193);
    second ^= code;
    second = Math.imul(second, 0x85ebca6b);
  }
  return `${(first >>> 0).toString(16).padStart(8, '0')}${(second >>> 0)
    .toString(16)
    .padStart(8, '0')}`;
}

export interface BuildReminderPlanOptions {
  count?: number;
  deviceTimeZone?: string;
}

/**
 * Construit le plan de notifications locales à partir de l'état local :
 * cible résolue (programme/séance + contenu français), prochaines occurrences
 * dans le fuseau choisi et signature stable pour éviter les replanifications
 * inutiles.
 */
export function buildReminderPlan(
  state: Pick<AppState, 'history' | 'programs' | 'reminders'>,
  now: number,
  options: BuildReminderPlanOptions = {}
): ReminderPlan {
  const reminders = state.reminders;
  const timeZone = resolveReminderTimezone(reminders, options.deviceTimeZone);
  if (!reminders.enabled) {
    return { items: [], signature: 'disabled', timeZone, target: null };
  }
  const target = resolveReminderTarget(state, reminders);
  if (!target) {
    return { items: [], signature: 'no-target', timeZone, target: null };
  }
  const resolved = resolveWorkoutSession(target.programId, target.sessionId, state.programs);
  if (!resolved) {
    return { items: [], signature: 'no-target', timeZone, target: null };
  }
  const daysCount = Math.max(1, new Set(reminders.days).size);
  const defaultCount = Math.min(REMINDER_MAX_SCHEDULED, REMINDER_HORIZON_WEEKS * daysCount);
  const count = Math.max(1, Math.min(options.count ?? defaultCount, 64));
  const occurrences = nextReminderOccurrences(reminders, {
    from: now,
    count,
    deviceTimeZone: options.deviceTimeZone,
  });
  if (occurrences.length === 0) {
    return { items: [], signature: `empty:${timeZone}`, timeZone, target };
  }
  const title = reminderTitleForSession(
    resolved.programId,
    resolved.sessionId,
    resolved.sessionName
  );
  const body = reminderBodyForSession(
    resolved.programName,
    resolved.exercises.length,
    resolved.estimateMinutes
  );
  const url = buildReminderDeepLink(resolved.programId, resolved.sessionId);
  const items: ReminderNotificationRequest[] = occurrences.map((date) => ({
    identifier: `soma-reminder-${date}`,
    date,
    content: {
      title,
      body,
      data: {
        kind: REMINDER_NOTIFICATION_KIND,
        url,
        programId: resolved.programId,
        sessionId: resolved.sessionId,
      },
    },
  }));
  const signature = hashString(
    JSON.stringify({
      timeZone,
      title,
      body,
      url,
      dates: occurrences,
      programId: resolved.programId,
      sessionId: resolved.sessionId,
    })
  );
  return { items, signature, timeZone, target };
}

/** Applique la cible d'un rappel à la sélection (sans démarrer de séance active). */
export function applyReminderSelection(state: AppState, target: WorkoutTarget): AppState {
  if (state.active) return state;
  const resolved = resolveWorkoutSession(target.programId, target.sessionId, state.programs);
  if (!resolved) return state;
  if (resolved.kind === 'preset') {
    if (
      state.selectedProgramId === resolved.programId &&
      state.selectedProgramSessionId === null &&
      state.selectedSession === resolved.sessionId
    ) {
      return state;
    }
    const sessionId: SessionId = isPresetSessionFor(resolved.programId, resolved.sessionId)
      ? resolved.sessionId
      : 'A';
    return {
      ...state,
      selectedProgramId: resolved.programId,
      selectedProgramSessionId: null,
      selectedSession: sessionId,
    };
  }
  if (
    state.selectedProgramId === resolved.programId &&
    state.selectedProgramSessionId === resolved.sessionId
  ) {
    return state;
  }
  return {
    ...state,
    selectedProgramId: resolved.programId,
    selectedProgramSessionId: resolved.sessionId,
  };
}

/** Extrait la cible d'un tap de notification (champs `data` ou deep link `url`). */
export function parseReminderNotificationData(data: unknown): WorkoutTarget | null {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return null;
  const record = data as Record<string, unknown>;
  const programId = typeof record.programId === 'string' ? record.programId : null;
  const sessionId = typeof record.sessionId === 'string' ? record.sessionId : null;
  if (sessionId) {
    return { programId: programId || PRESET_PROGRAM_ID, sessionId };
  }
  if (typeof record.url === 'string') return parseReminderDeepLink(record.url);
  return null;
}
