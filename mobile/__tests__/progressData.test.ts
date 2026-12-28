import { PRESET_PROGRAM_ID, PRESET_PROGRAM_NAME } from '@/domain';
import type { WorkoutLog } from '@/domain';
import {
  WEEK_GOAL,
  addDays,
  formatDayLabel,
  globalStats,
  latestHistory,
  sameDay,
  startOfDay,
  startOfWeek,
  weekMessage,
  weekStats,
  weeklyDoneCount,
} from '@/screens/progressData';

function at(year: number, monthIndex: number, day: number, hour = 12, minute = 0): number {
  return new Date(year, monthIndex, day, hour, minute, 0, 0).getTime();
}

function makeLog(id: string, finishedAt: number, overrides: Partial<WorkoutLog> = {}): WorkoutLog {
  return {
    id,
    programId: PRESET_PROGRAM_ID,
    programName: PRESET_PROGRAM_NAME,
    session: 'A',
    sessionName: 'Séance A',
    startedAt: finishedAt - 1_800_000,
    finishedAt,
    durationSec: 1_800,
    setsDone: 30,
    setsTotal: 32,
    exercisesDone: 9,
    exercisesTotal: 10,
    skipped: 1,
    ...overrides,
  };
}

describe('progressData', () => {
  it('bascule la semaine du dimanche vers le lundi précédent', () => {
    const sunday = startOfWeek(at(2026, 11, 27, 18));
    const monday = startOfWeek(at(2026, 11, 21, 0, 1));

    expect(sunday).toEqual(startOfDay(at(2026, 11, 21)));
    expect(sunday.getDay()).toBe(1);
    expect(monday.getTime()).toBe(sunday.getTime());
    expect(addDays(sunday, 7).getTime()).toBe(startOfDay(at(2026, 11, 28)).getTime());
  });

  it('compte la semaine active et exclut la veille et le lendemain de semaine', () => {
    const now = at(2026, 11, 27, 12); // dimanche 27 décembre 2026
    const logs = [
      makeLog('dimanche-veille', at(2026, 11, 20, 23, 59)),
      makeLog('lundi', at(2026, 11, 21, 8)),
      makeLog('mercredi-a', at(2026, 11, 23, 9)),
      makeLog('mercredi-b', at(2026, 11, 23, 18)),
      makeLog('dimanche', at(2026, 11, 27, 10)),
      makeLog('lundi-lendemain', at(2026, 11, 28, 0, 1)),
    ];

    expect(weeklyDoneCount(logs, now)).toBe(4);

    const week = weekStats(logs, now);
    expect(week.weekDone).toBe(4);
    expect(week.days).toHaveLength(7);
    expect(week.days[0]).toMatchObject({
      dayOfMonth: 21,
      isDone: true,
      isToday: false,
      isFuture: false,
      sessionsCount: 1,
      accessibilityState: ', séance enregistrée',
    });
    expect(week.days[2]).toMatchObject({
      dayOfMonth: 23,
      isDone: true,
      sessionsCount: 2,
      accessibilityState: ', 2 séances enregistrées',
    });
    expect(week.days[6]).toMatchObject({
      dayOfMonth: 27,
      isDone: true,
      isToday: true,
      isFuture: false,
      sessionsCount: 1,
    });
    expect(week.days[0].date.getTime()).toBe(startOfDay(at(2026, 11, 21)).getTime());
    expect(week.days[0].date.getTime()).not.toBe(at(2026, 11, 20));
    expect(week.days[6].date.getTime()).toBeLessThan(at(2026, 11, 28));
  });

  it('marque les jours passés sans séance comme repos et les suivants comme à venir', () => {
    const week = weekStats([], at(2026, 11, 25, 9)); // mercredi
    expect(week.weekDone).toBe(0);
    expect(week.days[0].accessibilityState).toBe(', repos');
    expect(week.days[2].accessibilityState).toBe(', repos');
    expect(week.days[4]).toMatchObject({
      dayOfMonth: 25,
      isToday: true,
      isFuture: false,
    });
    expect(week.days[5].accessibilityState).toBe(', à venir');
    expect(week.days[6].accessibilityState).toBe(', à venir');
  });

  it('trie les 8 dernières séances de la plus récente à la plus ancienne', () => {
    const logs = Array.from({ length: 10 }, (_, index) =>
      makeLog(`log-${index}`, at(2026, 11, 10 + index).valueOf())
    );
    const shuffled = [
      logs[3],
      logs[0],
      logs[9],
      logs[5],
      logs[1],
      logs[8],
      logs[2],
      logs[7],
      logs[4],
      logs[6],
    ];

    const latest = latestHistory(shuffled);
    expect(latest).toHaveLength(8);
    expect(latest.map((log) => log.id)).toEqual([
      'log-9',
      'log-8',
      'log-7',
      'log-6',
      'log-5',
      'log-4',
      'log-3',
      'log-2',
    ]);
    expect(latest[0].finishedAt).toBeGreaterThanOrEqual(latest[1].finishedAt);
  });

  it('formate les libellés de jour entre aujourd’hui, hier et les dates passées', () => {
    const now = at(2026, 11, 25, 12);
    expect(formatDayLabel(at(2026, 11, 25, 0, 5), now)).toBe('Aujourd’hui');
    expect(formatDayLabel(at(2026, 11, 24, 23, 55), now)).toBe('Hier');
    const older = formatDayLabel(at(2026, 11, 20, 10), now);
    expect(older).not.toBe('Aujourd’hui');
    expect(older).not.toBe('Hier');
    expect(older.charAt(0)).toBe(older.charAt(0).toUpperCase());
  });

  it('produit les cinq branches de weekMessage', () => {
    expect(weekMessage(WEEK_GOAL, true)).toEqual([
      { text: 'Semaine bouclée.', strong: true },
      { text: ' Beau rythme : garde une journée de repos avant la prochaine séance.' },
    ]);
    expect(weekMessage(3, true)).toEqual([
      { text: 'Plus qu’une séance', strong: true },
      { text: ' pour boucler tes 4 séances de la semaine.' },
    ]);
    expect(weekMessage(2, true)).toEqual([
      { text: 'Bien lancé.', strong: true },
      { text: ' Encore 2 séances pour atteindre ton objectif de 4 séances.' },
    ]);
    expect(weekMessage(1, true)).toEqual([
      { text: 'Bien lancé.', strong: true },
      { text: ' Encore 3 séances pour atteindre ton objectif hebdo.' },
    ]);
    expect(weekMessage(0, true)).toEqual([
      { text: 'Nouvelle semaine.', strong: true },
      { text: ' 4 séances suffisent pour tenir le rythme.' },
    ]);
    expect(weekMessage(0, false)).toEqual([
      { text: 'On commence ?', strong: true },
      { text: ' 4 séances par semaine suffisent pour lancer la machine.' },
    ]);
  });

  it('agrège les statistiques globales sans indicateur de régularité', () => {
    const stats = globalStats([
      makeLog('a', at(2026, 11, 21), { setsDone: 30, durationSec: 2_400 }),
      makeLog('b', at(2026, 11, 23), { setsDone: 32, durationSec: 1_200 }),
    ]);
    expect(stats).toEqual({
      totalSessions: 2,
      totalSets: 62,
      totalDurationSec: 3_600,
    });
    expect(sameDay(startOfDay(at(2026, 11, 23)), startOfDay(at(2026, 11, 23, 23, 59)))).toBe(true);
  });
});
