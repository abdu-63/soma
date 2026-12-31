import { CATALOG, findCatalogExercise } from './catalog';
import type { Exercise, ProgramSession, PplSessionId } from './types';
import { PPL_SESSION_ID_VALUES } from './types';

type ExerciseOverride = Partial<Pick<Exercise, 'sets' | 'reps' | 'rest' | 'tip'>>;

function exercise(id: string, override?: ExerciseOverride): Exercise {
  const base = findCatalogExercise(id, CATALOG);
  if (!base) throw new Error(`Exercice PPL introuvable dans le catalogue : ${id}`);
  return { ...base, ...override };
}

function estimateMinutesOf(exercises: readonly Exercise[]): number {
  if (exercises.length === 0) return 0;
  const totalSec = exercises.reduce(
    (total, item) => total + item.sets * 30 + Math.max(0, item.sets - 1) * item.rest + item.rest,
    0
  );
  return Math.max(1, Math.round(totalSec / 60));
}

function session(
  id: PplSessionId,
  title: string,
  subtitle: string,
  exercises: Exercise[]
): ProgramSession {
  return { id, title, subtitle, estimate: estimateMinutesOf(exercises), exercises };
}

const PUSH_A_EXERCISES: Exercise[] = [
  exercise('bench-press'),
  exercise('incline-db-press'),
  exercise('developpe-epaules-halteres', { reps: '8-12', rest: 90 }),
  exercise('lateral-raise', { reps: '12-15' }),
  exercise('cable-fly'),
  exercise('tricep-pushdown'),
];

const PULL_A_EXERCISES: Exercise[] = [
  exercise('lat-pulldown'),
  exercise('machine-high-row'),
  exercise('seated-cable-row'),
  exercise('face-pull'),
  exercise('ez-bar-curl'),
  exercise('hammer-curl', { reps: '10-15 par bras' }),
  exercise('hanging-knee-raise', { reps: '8-12' }),
];

const LEGS_A_EXERCISES: Exercise[] = [
  exercise('barbell-squat'),
  exercise('leg-press'),
  exercise('romanian-deadlift'),
  exercise('leg-curl'),
  exercise('machine-calf-raise'),
  exercise('machine-seated-crunch'),
];

const PUSH_B_EXERCISES: Exercise[] = [
  exercise('incline-bench-press'),
  exercise('db-bench-press'),
  exercise('machine-shoulder-press'),
  exercise('cable-lateral-raise'),
  exercise('cable-fly', { reps: '10-12' }),
  exercise('close-grip-bench-press'),
];

const PULL_B_EXERCISES: Exercise[] = [
  exercise('close-grip-lat-pulldown'),
  exercise('single-arm-db-row'),
  exercise('chest-supported-db-row'),
  exercise('straight-arm-pulldown'),
  exercise('machine-reverse-fly'),
  exercise('incline-db-curl'),
  exercise('cable-curl'),
];

const LEGS_B_EXERCISES: Exercise[] = [
  exercise('machine-reverse-hyperextension'),
  exercise('hack-squat'),
  exercise('machine-seated-hip-abduction'),
  exercise('leg-extension'),
  exercise('seated-leg-curl'),
  exercise('seated-calf-raise'),
  exercise('machine-seated-crunch', { reps: '15-20' }),
];

const SESSIONS: Record<PplSessionId, ProgramSession> = {
  'push-a': session('push-a', 'Push A', 'Pectoraux · épaules · triceps', PUSH_A_EXERCISES),
  'pull-a': session('pull-a', 'Pull A', 'Dos · biceps · arrière d’épaules', PULL_A_EXERCISES),
  'legs-a': session(
    'legs-a',
    'Legs A',
    'Quadriceps · fessiers · ischio-jambiers',
    LEGS_A_EXERCISES
  ),
  'push-b': session(
    'push-b',
    'Push B',
    '2e rotation · volume pecs, épaules, triceps',
    PUSH_B_EXERCISES
  ),
  'pull-b': session(
    'pull-b',
    'Pull B',
    '2e rotation · volume dos, biceps, posture',
    PULL_B_EXERCISES
  ),
  'legs-b': session(
    'legs-b',
    'Legs B',
    '2e rotation · chaîne postérieure et quadriceps',
    LEGS_B_EXERCISES
  ),
};

export const PPL_PROGRAM_SESSIONS: readonly ProgramSession[] = PPL_SESSION_ID_VALUES.map(
  (id) => SESSIONS[id]
);
