import { pad2 } from '@/domain';
import type { WorkoutLog } from '@/domain';

export const WEEK_GOAL = 4;
export const DAY_LETTERS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'] as const;
export const DAY_NAMES = [
  'lundi',
  'mardi',
  'mercredi',
  'jeudi',
  'vendredi',
  'samedi',
  'dimanche',
] as const;

const dtfDay = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});
const dtfTime = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });

export interface TextPart {
  text: string;
  strong?: boolean;
}

export interface WeekDayStats {
  date: Date;
  letter: string;
  name: string;
  dayOfMonth: number;
  isDone: boolean;
  isToday: boolean;
  isFuture: boolean;
  sessionsCount: number;
  accessibilityState: string;
}

export interface WeekStats {
  weekDone: number;
  days: WeekDayStats[];
}

export interface GlobalStats {
  totalSessions: number;
  totalSets: number;
  totalDurationSec: number;
}

export interface DurationStat {
  value: string;
  unit: string;
}

export function startOfDay(ts: number): Date {
  const date = new Date(ts);
  date.setHours(0, 0, 0, 0);
  return date;
}

export function startOfWeek(ts: number): Date {
  const date = startOfDay(ts);
  const offset = (date.getDay() + 6) % 7;
  date.setDate(date.getDate() - offset);
  return date;
}

export function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

export function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function weeklyDoneCount(history: readonly WorkoutLog[], now: number = Date.now()): number {
  const weekStart = startOfWeek(now).getTime();
  const weekEnd = addDays(new Date(weekStart), 7).getTime();
  return history.filter((log) => log.finishedAt >= weekStart && log.finishedAt < weekEnd).length;
}

export function weekStats(history: readonly WorkoutLog[], now: number = Date.now()): WeekStats {
  const today = startOfDay(now);
  const weekStart = startOfWeek(now);
  const weekEnd = addDays(weekStart, 7);
  const weekLogs = history.filter(
    (log) => log.finishedAt >= weekStart.getTime() && log.finishedAt < weekEnd.getTime()
  );

  const days = Array.from({ length: 7 }, (_, index) => {
    const date = addDays(weekStart, index);
    const sessionsCount = history.filter((log) => sameDay(new Date(log.finishedAt), date)).length;
    const isDone = sessionsCount > 0;
    const isToday = sameDay(date, today);
    const isFuture = date.getTime() > today.getTime();
    const stateTxt = isDone
      ? `, ${sessionsCount > 1 ? `${sessionsCount} séances` : 'séance'} enregistrée${sessionsCount > 1 ? 's' : ''}`
      : isFuture
        ? ', à venir'
        : ', repos';
    return {
      date,
      letter: DAY_LETTERS[index],
      name: DAY_NAMES[index],
      dayOfMonth: date.getDate(),
      isDone,
      isToday,
      isFuture,
      sessionsCount,
      accessibilityState: stateTxt,
    };
  });

  return {
    weekDone: weekLogs.length,
    days,
  };
}

export function weekMessage(weekDone: number, hasHistory: boolean): TextPart[] {
  if (weekDone >= WEEK_GOAL) {
    return [
      { text: 'Semaine bouclée.', strong: true },
      {
        text: ' Beau rythme : garde une journée de repos avant la prochaine séance.',
      },
    ];
  }
  if (weekDone === WEEK_GOAL - 1) {
    return [
      { text: 'Plus qu’une séance', strong: true },
      { text: ` pour boucler tes ${WEEK_GOAL} séances de la semaine.` },
    ];
  }
  if (weekDone === 2) {
    return [
      { text: 'Bien lancé.', strong: true },
      { text: ` Encore 2 séances pour atteindre ton objectif de ${WEEK_GOAL} séances.` },
    ];
  }
  if (weekDone === 1) {
    return [
      { text: 'Bien lancé.', strong: true },
      { text: ` Encore ${WEEK_GOAL - 1} séances pour atteindre ton objectif hebdo.` },
    ];
  }
  return hasHistory
    ? [
        { text: 'Nouvelle semaine.', strong: true },
        { text: ` ${WEEK_GOAL} séances suffisent pour tenir le rythme.` },
      ]
    : [
        { text: 'On commence ?', strong: true },
        { text: ` ${WEEK_GOAL} séances par semaine suffisent pour lancer la machine.` },
      ];
}

export function globalStats(history: readonly WorkoutLog[]): GlobalStats {
  const totalSessions = history.length;
  const totalSets = history.reduce((total, log) => total + (Number(log.setsDone) || 0), 0);
  const totalDurationSec = history.reduce(
    (total, log) => total + (Number(log.durationSec) || 0),
    0
  );
  return { totalSessions, totalSets, totalDurationSec };
}

export function formatDurationStat(totalDurationSec: number, totalSessions: number): DurationStat {
  if (totalSessions === 0) {
    return { value: '0', unit: 'min' };
  }
  const totalMinutes = Math.max(0, Math.round(totalDurationSec / 60));
  if (totalMinutes < 60) {
    return { value: String(totalMinutes), unit: 'min' };
  }
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return {
    value: String(hours),
    unit: `h ${pad2(minutes)}`,
  };
}

export function latestHistory(history: readonly WorkoutLog[], limit = 8): WorkoutLog[] {
  return [...history].sort((a, b) => b.finishedAt - a.finishedAt).slice(0, limit);
}

export function formatDayLabel(ts: number, now: number = Date.now()): string {
  const date = startOfDay(ts);
  const today = startOfDay(now);
  const yesterday = addDays(today, -1);
  if (date.getTime() >= today.getTime()) return 'Aujourd’hui';
  if (date.getTime() >= yesterday.getTime()) return 'Hier';
  const formatted = dtfDay.format(date).replace(',', '');
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

export function formatTimeLabel(ts: number): string {
  return dtfTime.format(new Date(ts));
}

export function historyMeta(log: WorkoutLog): string {
  const skipped = Number(log.skipped) || 0;
  const skippedLabel = skipped
    ? ` · ${skipped} exercice${skipped > 1 ? 's' : ''} passé${skipped > 1 ? 's' : ''}`
    : '';
  return `${formatTimeLabel(log.finishedAt)} · ${log.setsDone}/${log.setsTotal} séries${skippedLabel}`;
}

export const PROGRESS_TIPS: readonly (readonly TextPart[])[] = [
  [
    { text: 'Échauffement de ' },
    { text: '5 min', strong: true },
    { text: ' avant chaque séance.' },
  ],
  [
    { text: 'Repos de ' },
    { text: '60 à 90 s', strong: true },
    { text: ', et de 2 à 3 min sur les tractions.' },
  ],
  [
    { text: 'Garde ' },
    { text: '1 à 2 reps en réserve', strong: true },
    { text: ' à chaque série.' },
  ],
  [
    { text: 'Tractions : quand ' },
    { text: '6 × 1', strong: true },
    {
      text: ' est facile, passe à 6 × 2 puis 5 × 3. Teste ton maximum toutes les 2 semaines au début de Pull A.',
    },
  ],
];
