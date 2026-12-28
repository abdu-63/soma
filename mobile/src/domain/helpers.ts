import { isPresetSessionFor, nextPresetSessionIdFor, presetSessionIds } from './presets';
import type {
  ActiveWorkout,
  Exercise,
  LegacySessionId,
  Program,
  ProgramSession,
  SessionId,
  WorkoutLog,
} from './types';
import { PRESET_PROGRAM_ID } from './types';

export const MAX_HISTORY = 100;
export const MAX_HOLD_MS = 4 * 60 * 60 * 1000;

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

export function fmtClock(ms: number): string {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  return `${pad2(Math.floor(sec / 60))}:${pad2(sec % 60)}`;
}

export function fmtDuration(sec: number): string {
  const min = Math.max(1, Math.round(sec / 60));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${pad2(m)}` : `${h} h`;
}

export function fmtHold(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  return `${pad2(Math.floor(sec / 60))}:${pad2(sec % 60)}`;
}

export function timedTargetSec(ex: Pick<Exercise, 'reps'> | null | undefined): number {
  const match = /^(\d+)(?:\s*-\s*(\d+))?\s*s(?:\s+par\s+(?:bras|jambe|côté))?$/.exec(
    ex && ex.reps ? ex.reps.trim() : ''
  );
  if (!match) return 0;
  return Number(match[2] ?? match[1]);
}

export function totalSetsOf(session: Pick<ProgramSession, 'exercises'>): number {
  return session.exercises.reduce((n, ex) => n + ex.sets, 0);
}

export function countDone(active: Pick<ActiveWorkout, 'done'>): number {
  return active.done.reduce((n, arr) => n + arr.filter(Boolean).length, 0);
}

export function exerciseFinished(
  active: Pick<ActiveWorkout, 'done' | 'skipped'>,
  index: number
): boolean {
  const arr = active.done[index];
  return Boolean(active.skipped[index]) || (Array.isArray(arr) && arr.every(Boolean));
}

function sessionExercises(
  active: Pick<ActiveWorkout, 'session' | 'exercises'>,
  program?: Program
): readonly Exercise[] {
  if (program && isPresetSessionFor(PRESET_PROGRAM_ID, active.session)) {
    return program[active.session as LegacySessionId]?.exercises ?? [];
  }
  return active.exercises;
}

export function sessionFinished(
  active: Pick<ActiveWorkout, 'session' | 'exercises' | 'done' | 'skipped'>,
  program?: Program
): boolean {
  const exercises = sessionExercises(active, program);
  return exercises.every((_, index) => exerciseFinished(active, index));
}

export function nextSuggestedFromHistory(
  history:
    | readonly (Pick<WorkoutLog, 'session' | 'finishedAt'> & { programId?: string })[]
    | null
    | undefined,
  programId: string = PRESET_PROGRAM_ID
): SessionId {
  const ids = presetSessionIds(programId);
  const fallback = ids[0] ?? ('A' as SessionId);
  if (!history || !history.length) return fallback;
  const presetLogs = history.filter(
    (log) =>
      (log.programId ?? PRESET_PROGRAM_ID) === programId &&
      isPresetSessionFor(programId, log.session)
  );
  if (!presetLogs.length) return fallback;
  const latest = presetLogs.reduce((a, b) => (b.finishedAt > a.finishedAt ? b : a), presetLogs[0]);
  return nextPresetSessionIdFor(programId, latest.session);
}

export function nextExerciseIndex(
  active: Pick<ActiveWorkout, 'session' | 'exercises' | 'done' | 'skipped'>,
  from: number,
  program?: Program
): number {
  const exercises = sessionExercises(active, program);
  const n = exercises.length;
  if (n === 0) return from;
  for (let step = 1; step <= n; step += 1) {
    const i = (((from + step) % n) + n) % n;
    if (!active.skipped[i] && active.done[i]?.some((done) => !done)) return i;
  }
  return from;
}

export function holdElapsedMs(
  active: Pick<ActiveWorkout, 'hold'> | null | undefined,
  now: number = Date.now()
): number {
  const hold = active && active.hold;
  if (!hold) return 0;
  const base = Math.max(0, Number(hold.elapsedMs) || 0);
  const live =
    hold.running && Number.isFinite(hold.startedAt) ? Math.max(0, now - hold.startedAt) : 0;
  return Math.min(base + live, MAX_HOLD_MS);
}
