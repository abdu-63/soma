import {
  MAX_HOLD_MS,
  countDone,
  exerciseFinished,
  fmtClock,
  fmtDuration,
  fmtHold,
  holdElapsedMs,
  nextExerciseIndex,
  nextSuggestedFromHistory,
  sessionFinished,
  timedTargetSec,
  totalSetsOf,
} from '../../src/domain/helpers';
import { PROGRAM } from '../../src/domain/program';
import { PRESET_PROGRAM_ID, PRESET_PROGRAM_NAME } from '../../src/domain/types';
import type { ActiveWorkout, Program, ProgramSession } from '../../src/domain/types';

function activeFor(session: 'A' | 'B'): ActiveWorkout {
  const programSession = PROGRAM[session];
  return {
    programId: PRESET_PROGRAM_ID,
    programName: PRESET_PROGRAM_NAME,
    session,
    sessionName: programSession.title,
    exercises: programSession.exercises,
    startedAt: 1000,
    currentIndex: 0,
    done: programSession.exercises.map((exercise) => Array<boolean>(exercise.sets).fill(false)),
    skipped: programSession.exercises.map(() => false),
    rest: null,
    hold: null,
  };
}

describe('helpers de séance', () => {
  it('totalSetsOf additionne les séries de la séance', () => {
    expect(totalSetsOf(PROGRAM.A)).toBe(22);
    expect(totalSetsOf(PROGRAM.B)).toBe(23);
    expect(totalSetsOf(PROGRAM.C)).toBe(22);
    expect(totalSetsOf(PROGRAM.D)).toBe(19);
    expect(totalSetsOf({ exercises: [] })).toBe(0);
  });

  it('countDone compte les séries validées', () => {
    const active = activeFor('A');
    expect(countDone(active)).toBe(0);
    active.done[0][0] = true;
    active.done[0][2] = true;
    active.done[2][1] = true;
    expect(countDone(active)).toBe(3);
    expect(countDone({ done: [] })).toBe(0);
  });

  it('exerciseFinished gère séries, exercice passé et index hors bornes', () => {
    const active = activeFor('A');
    expect(exerciseFinished(active, 0)).toBe(false);
    active.done[0].fill(true);
    expect(exerciseFinished(active, 0)).toBe(true);
    expect(exerciseFinished(active, 1)).toBe(false);
    active.skipped[1] = true;
    expect(exerciseFinished(active, 1)).toBe(true);
    expect(exerciseFinished(active, 99)).toBe(false);
  });

  it('sessionFinished vérifie tous les exercices du programme', () => {
    const active = activeFor('B');
    expect(sessionFinished(active)).toBe(false);
    active.skipped.fill(true);
    expect(sessionFinished(active)).toBe(true);

    active.skipped.fill(false);
    active.done.forEach((sets) => sets.fill(true));
    expect(sessionFinished(active)).toBe(true);
  });

  it('gère un programme personnalisé vide ou partiel', () => {
    const emptySession: ProgramSession = {
      id: 'A',
      title: 'Vide',
      estimate: 0,
      exercises: [],
    };
    const oneSeriesProgram: Program = {
      A: emptySession,
      B: {
        id: 'B',
        title: 'Deux séries',
        estimate: 5,
        exercises: [{ ...PROGRAM.B.exercises[0], sets: 2 }],
      },
      C: { ...emptySession, id: 'C' },
      D: { ...emptySession, id: 'D' },
    };
    const activeB: ActiveWorkout = {
      ...activeFor('B'),
      done: [[false, false]],
      skipped: [false],
    };
    const emptyActive: ActiveWorkout = {
      ...activeFor('A'),
      done: [],
      skipped: [],
    };
    expect(totalSetsOf(emptySession)).toBe(0);
    expect(sessionFinished(emptyActive, oneSeriesProgram)).toBe(true);
    expect(nextExerciseIndex(emptyActive, 0, oneSeriesProgram)).toBe(0);
    expect(sessionFinished(activeB, oneSeriesProgram)).toBe(false);
    expect(sessionFinished({ ...activeB, done: [[true, true]] }, oneSeriesProgram)).toBe(true);
    expect(sessionFinished({ ...activeB, skipped: [true] }, oneSeriesProgram)).toBe(true);
  });

  it('nextExerciseIndex saute les exercices finis ou passés et boucle', () => {
    const active = activeFor('A');
    active.done[0].fill(true);
    expect(nextExerciseIndex(active, 0)).toBe(1);
    active.done[1].fill(true);
    expect(nextExerciseIndex(active, 0)).toBe(2);
    active.skipped[1] = true;
    expect(nextExerciseIndex(active, 0)).toBe(2);
    active.skipped[0] = true;
    expect(nextExerciseIndex(active, 0)).toBe(2);
    active.done.forEach((sets) => sets.fill(true));
    expect(nextExerciseIndex(active, 0)).toBe(0);
  });

  it('nextSuggestedFromHistory suit le cycle A → B → C → D → A depuis la séance la plus récente', () => {
    expect(nextSuggestedFromHistory(null)).toBe('A');
    expect(nextSuggestedFromHistory(undefined)).toBe('A');
    expect(nextSuggestedFromHistory([])).toBe('A');
    expect(nextSuggestedFromHistory([{ session: 'A', finishedAt: 100 }])).toBe('B');
    expect(nextSuggestedFromHistory([{ session: 'B', finishedAt: 100 }])).toBe('C');
    expect(nextSuggestedFromHistory([{ session: 'C', finishedAt: 100 }])).toBe('D');
    expect(nextSuggestedFromHistory([{ session: 'D', finishedAt: 100 }])).toBe('A');
    expect(
      nextSuggestedFromHistory([
        { session: 'A', finishedAt: 100 },
        { session: 'B', finishedAt: 300 },
        { session: 'A', finishedAt: 200 },
      ])
    ).toBe('C');
    expect(
      nextSuggestedFromHistory([
        { session: 'B', finishedAt: 100 },
        { session: 'A', finishedAt: 200 },
      ])
    ).toBe('B');
  });
});

describe('helpers de temps', () => {
  it('fmtClock arrondit à la seconde supérieure et borne à zéro', () => {
    expect(fmtClock(0)).toBe('00:00');
    expect(fmtClock(-5000)).toBe('00:00');
    expect(fmtClock(1)).toBe('00:01');
    expect(fmtClock(59_001)).toBe('01:00');
    expect(fmtClock(61_000)).toBe('01:01');
    expect(fmtClock(6_000_000)).toBe('100:00');
  });

  it('fmtDuration arrondit en minutes puis heures', () => {
    expect(fmtDuration(0)).toBe('1 min');
    expect(fmtDuration(29)).toBe('1 min');
    expect(fmtDuration(30)).toBe('1 min');
    expect(fmtDuration(60)).toBe('1 min');
    expect(fmtDuration(90)).toBe('2 min');
    expect(fmtDuration(3540)).toBe('59 min');
    expect(fmtDuration(3570)).toBe('1 h');
    expect(fmtDuration(3660)).toBe('1 h 01');
    expect(fmtDuration(7200)).toBe('2 h');
  });

  it('fmtHold tronque à la seconde inférieure', () => {
    expect(fmtHold(0)).toBe('00:00');
    expect(fmtHold(-1000)).toBe('00:00');
    expect(fmtHold(1999)).toBe('00:01');
    expect(fmtHold(60_000)).toBe('01:00');
    expect(fmtHold(61_999)).toBe('01:01');
  });

  it('timedTargetSec ne reconnaît que les objectifs en secondes', () => {
    expect(timedTargetSec({ reps: '40 s' })).toBe(40);
    expect(timedTargetSec({ reps: '90 s' })).toBe(90);
    expect(timedTargetSec({ reps: '0 s' })).toBe(0);
    expect(timedTargetSec({ reps: '8-15' })).toBe(0);
    expect(timedTargetSec({ reps: 'max' })).toBe(0);
    expect(timedTargetSec({ reps: '12-15 par jambe' })).toBe(0);
    expect(timedTargetSec({ reps: ' 40 s' })).toBe(40);
    expect(timedTargetSec({ reps: '20-30 s' })).toBe(30);
    expect(timedTargetSec({ reps: '30 s par côté' })).toBe(30);
    expect(timedTargetSec({ reps: 'max - 2' })).toBe(0);
    expect(timedTargetSec(null)).toBe(0);
    expect(timedTargetSec(undefined)).toBe(0);
  });

  it('holdElapsedMs calcule le temps en cours, en pause et plafonne à 4 h', () => {
    const base: ActiveWorkout = {
      ...activeFor('A'),
      currentIndex: 5,
      hold: { elapsedMs: 12_000, running: true, startedAt: 100_000 },
    };
    expect(holdElapsedMs({ hold: base.hold }, 105_000)).toBe(17_000);
    expect(
      holdElapsedMs({ hold: { elapsedMs: 12_000, running: false, startedAt: 0 } }, 105_000)
    ).toBe(12_000);
    expect(holdElapsedMs({ hold: null }, 105_000)).toBe(0);
    expect(holdElapsedMs(null, 105_000)).toBe(0);
    expect(
      holdElapsedMs({ hold: { elapsedMs: MAX_HOLD_MS, running: true, startedAt: 1 } }, 1_000_000)
    ).toBe(MAX_HOLD_MS);
    expect(
      holdElapsedMs({ hold: { elapsedMs: 5_000, running: true, startedAt: 100_000 } }, 50_000)
    ).toBe(5_000);
  });
});
