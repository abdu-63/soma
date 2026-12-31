import { LEGACY_EXERCISES } from './legacyProgram';
import type { Exercise, LegacySessionId, Program, ProgramSession } from './types';

const LEGACY_BY_ID = new Map(LEGACY_EXERCISES.map((exercise) => [exercise.id, exercise]));

const EXERCISES = {
  'push-up': {
    id: 'push-up',
    name: 'Pompes',
    muscles: 'Pectoraux (portion moyenne) · triceps · deltoïde antérieur',
    muscleGroups: ['pectoraux', 'triceps', 'epaules'],
    equipment: 'bodyweight',
    level: 'intermediaire',
    sets: 4,
    reps: '8-15',
    rest: 90,
    tip: 'Corps gainé, coudes à 45°.',
    img: 'assets/pompes.webp',
    alt: 'Pompes au poids du corps, vue de profil',
  },
  'pompes-inclinees': {
    id: 'pompes-inclinees',
    name: 'Pompes inclinées',
    muscles: 'Pectoraux (faisceau inférieur) · triceps · deltoïde antérieur',
    muscleGroups: ['pectoraux', 'triceps', 'epaules'],
    equipment: 'chair',
    level: 'debutant',
    sets: 3,
    reps: '10-15',
    rest: 60,
    tip: 'Mains sur une chaise ou un rebord, corps gainé et aligné. Descends la poitrine vers le rebord, coudes à 45°, puis pousse pour remonter sans creuser les reins.',
    img: 'assets/pompes-inclinees.webp',
    alt: 'Pompes inclinées mains surélevées sur une chaise, vue de profil',
  },
  'bench-dips': {
    id: 'bench-dips',
    name: 'Dips entre chaises',
    muscles: 'Triceps · bas des pectoraux',
    muscleGroups: ['triceps', 'pectoraux', 'epaules'],
    equipment: 'chair',
    level: 'intermediaire',
    sets: 3,
    reps: '6-12',
    rest: 90,
    tip: 'Mains sur une chaise derrière toi, pieds sur l’autre ; épaules basses.',
    img: 'assets/dips.webp',
    alt: 'Dips entre deux chaises, mains derrière le dos',
  },
  'diamond-push-ups': {
    id: 'diamond-push-ups',
    name: 'Pompes diamant',
    muscles: 'Triceps (latéral, médial) · pectoraux',
    muscleGroups: ['triceps', 'pectoraux', 'epaules'],
    equipment: 'bodyweight',
    level: 'intermediaire',
    sets: 3,
    reps: '6-12',
    rest: 90,
    tip: 'Mains rapprochées sous la poitrine.',
    img: 'assets/pompes-diamant.webp',
    alt: 'Pompes diamant, mains rapprochées sous la poitrine',
  },
  'lateral-raise': {
    id: 'lateral-raise',
    name: 'Élévations latérales',
    muscles: 'Deltoïde latéral',
    muscleGroups: ['epaules'],
    equipment: 'dumbbell',
    level: 'debutant',
    sets: 3,
    reps: '12-20 par bras',
    rest: 60,
    tip: 'Un bras à la fois, monte jusqu’à l’horizontale.',
    img: 'assets/elevations-laterales.webp',
    alt: 'Élévations latérales avec un haltère, bras levé à l’horizontale',
  },
  'lying-leg-raise': {
    id: 'lying-leg-raise',
    name: 'Relevés de jambes',
    muscles: 'Abdos (accent bas)',
    muscleGroups: ['abdos'],
    equipment: 'bodyweight',
    level: 'intermediaire',
    sets: 3,
    reps: '10-15',
    rest: 60,
    tip: 'Bas du dos plaqué au sol.',
    img: 'assets/releves-jambes.webp',
    alt: 'Relevés de jambes allongé au sol',
  },
  'dead-hang': {
    id: 'dead-hang',
    name: 'Suspension à la barre',
    muscles: 'Poigne · avant-bras',
    muscleGroups: ['avant-bras'],
    equipment: 'pull-up-bar',
    level: 'debutant',
    sets: 2,
    reps: '20 s',
    rest: 60,
    tip: 'Bras tendus.',
    img: 'assets/dead-hang-main.webp',
    alt: 'Suspension à la barre fixe, bras tendus',
  },
  'scapular-pull-ups': {
    id: 'scapular-pull-ups',
    name: 'Tractions scapulaires',
    muscles: 'Bas des trapèzes',
    muscleGroups: ['dos', 'epaules'],
    equipment: 'pull-up-bar',
    level: 'intermediaire',
    sets: 2,
    reps: '8',
    rest: 60,
    tip: 'Bras tendus, abaisse les omoplates.',
    img: 'assets/scapular-pull-ups-start.webp',
    imgPeak: 'assets/scapular-pull-ups-peak.webp',
    alt: 'Tractions scapulaires à la barre, omoplates abaissées',
  },
  'pull-up': {
    id: 'pull-up',
    name: 'Tractions',
    muscles: 'Grand dorsal · biceps',
    muscleGroups: ['dos', 'biceps'],
    equipment: 'pull-up-bar',
    level: 'avance',
    sets: 6,
    reps: '1',
    rest: 150,
    tip: 'Répétitions propres, repos 2 à 3 min.',
    img: 'assets/tractions-pronation.webp',
    alt: 'Tractions à la barre fixe, vue de dos',
  },
  'negative-pull-ups': {
    id: 'negative-pull-ups',
    name: 'Tractions négatives',
    muscles: 'Dos · biceps',
    muscleGroups: ['dos', 'biceps'],
    equipment: 'pull-up-bar',
    level: 'intermediaire',
    sets: 3,
    reps: '3',
    rest: 150,
    tip: 'Monte avec une chaise, descends en 5 s. Repos 2 à 3 min.',
    img: 'assets/negative-pull-ups-start.webp',
    imgPeak: 'assets/negative-pull-ups-peak.webp',
    alt: 'Tractions négatives à la barre fixe',
  },
  'bicep-curl': {
    id: 'bicep-curl',
    name: 'Curl haltère',
    muscles: 'Biceps',
    muscleGroups: ['biceps', 'avant-bras'],
    equipment: 'dumbbell',
    level: 'debutant',
    sets: 3,
    reps: '12-20 par bras',
    rest: 60,
    tip: 'Coudes fixes, descente lente.',
    img: 'assets/curl.webp',
    alt: 'Curl biceps avec un haltère, vue de face',
  },
  'hollow-body-hold': {
    id: 'hollow-body-hold',
    name: 'Hollow hold',
    muscles: 'Abdos profonds',
    muscleGroups: ['abdos'],
    equipment: 'bodyweight',
    level: 'intermediaire',
    sets: 3,
    reps: '20-30 s',
    rest: 60,
    tip: 'Bas du dos plaqué au sol.',
    img: 'assets/hollow-body-hold-main.webp',
    alt: 'Hollow hold allongé sur le dos, jambes et bras tendus',
  },
  'pike-push-ups': {
    id: 'pike-push-ups',
    name: 'Pike push-ups',
    muscles: 'Deltoïde antérieur · triceps',
    muscleGroups: ['epaules', 'triceps'],
    equipment: 'bodyweight',
    level: 'intermediaire',
    sets: 3,
    reps: '6-10',
    rest: 90,
    tip: 'Fesses en l’air, tête vers le sol.',
    img: 'assets/pike-push-ups-start.webp',
    imgPeak: 'assets/pike-push-ups-peak.webp',
    alt: 'Pike push-ups, bassin haut et tête vers le sol',
  },
  'archer-push-ups': {
    id: 'archer-push-ups',
    name: 'Pompes archer',
    muscles: 'Pectoraux · triceps',
    muscleGroups: ['pectoraux', 'triceps', 'epaules'],
    equipment: 'bodyweight',
    level: 'avance',
    sets: 3,
    reps: '4-8 par côté',
    rest: 90,
    tip: 'Un bras travaille, l’autre reste tendu.',
    img: 'assets/archer-push-ups-start.webp',
    imgPeak: 'assets/archer-push-ups-peak.webp',
    alt: 'Pompes archer, un bras fléchi et l’autre tendu',
  },
  'single-arm-dumbbell-overhead-tricep-extension': {
    id: 'single-arm-dumbbell-overhead-tricep-extension',
    name: 'Extension triceps au-dessus de la tête',
    muscles: 'Triceps (chef long)',
    muscleGroups: ['triceps'],
    equipment: 'dumbbell',
    level: 'debutant',
    sets: 3,
    reps: '12-20 par bras',
    rest: 60,
    tip: 'Coude près de la tête.',
    img: 'assets/triceps.webp',
    alt: 'Extension triceps unilatérale au-dessus de la tête avec un haltère',
  },
  'russian-twist': {
    id: 'russian-twist',
    name: 'Rotation russe',
    muscles: 'Obliques',
    muscleGroups: ['abdos'],
    equipment: 'bodyweight',
    level: 'intermediaire',
    sets: 3,
    reps: '12-16 par côté',
    rest: 60,
    tip: 'Dos droit.',
    img: 'assets/rotation-russe.webp',
    alt: 'Rotation russe assis au sol, buste tourné de côté',
  },
  'side-plank': {
    id: 'side-plank',
    name: 'Gainage latéral',
    muscles: 'Obliques',
    muscleGroups: ['abdos', 'lombaires'],
    equipment: 'bodyweight',
    level: 'debutant',
    sets: 3,
    reps: '30 s par côté',
    rest: 60,
    tip: 'Hanches hautes.',
    img: 'assets/side-plank-main.webp',
    alt: 'Gainage latéral sur l’avant-bras, hanches hautes',
  },
  'dumbbell-reverse-fly': {
    id: 'dumbbell-reverse-fly',
    name: 'Oiseau haltère',
    muscles: 'Deltoïde postérieur · trapèzes',
    muscleGroups: ['epaules', 'dos'],
    equipment: 'dumbbell',
    level: 'intermediaire',
    sets: 3,
    reps: '12-20 par bras',
    rest: 60,
    tip: 'Un bras à la fois, buste penché.',
    img: 'assets/oiseau-haltere.webp',
    alt: 'Oiseau haltère un bras, buste penché',
  },
  'hammer-curl': {
    id: 'hammer-curl',
    name: 'Curl marteau',
    muscles: 'Brachial · avant-bras',
    muscleGroups: ['biceps', 'avant-bras'],
    equipment: 'dumbbell',
    level: 'debutant',
    sets: 3,
    reps: '12-20 par bras',
    rest: 60,
    tip: 'Pouce vers le haut.',
    img: 'assets/curl-marteau.webp',
    alt: 'Curl marteau avec un haltère, prise neutre',
  },
  'hanging-knee-raise': {
    id: 'hanging-knee-raise',
    name: 'Relevés de genoux suspendu',
    muscles: 'Abdos',
    muscleGroups: ['abdos'],
    equipment: 'pull-up-bar',
    level: 'intermediaire',
    sets: 3,
    reps: '6-12',
    rest: 60,
    tip: 'Sans balancer.',
    img: 'assets/hanging-knee-raise-start.webp',
    imgPeak: 'assets/hanging-knee-raise-peak.webp',
    alt: 'Relevés de genoux suspendu à la barre fixe',
  },
} satisfies Record<string, Exercise>;

type ProgramExerciseId =
  keyof typeof EXERCISES | 'crunch' | 'rowing-haltere' | 'superman' | 'tractions-pronation';

type ExerciseOverride = Partial<
  Pick<
    Exercise,
    'sets' | 'reps' | 'rest' | 'tip' | 'muscles' | 'muscleGroups' | 'equipment' | 'level'
  >
>;

function exercise(id: ProgramExerciseId, override?: ExerciseOverride): Exercise {
  const base = id in EXERCISES ? EXERCISES[id as keyof typeof EXERCISES] : LEGACY_BY_ID.get(id);
  if (!base) throw new Error(`Exercice inconnu : ${id}`);
  return { ...base, ...override };
}

const PUSH_A_EXERCISES: Exercise[] = [
  exercise('push-up'),
  exercise('pompes-inclinees'),
  exercise('bench-dips'),
  exercise('diamond-push-ups'),
  exercise('lateral-raise'),
  exercise('lying-leg-raise'),
  exercise('crunch'),
];

const PULL_A_EXERCISES: Exercise[] = [
  exercise('dead-hang'),
  exercise('scapular-pull-ups'),
  exercise('pull-up'),
  exercise('negative-pull-ups'),
  exercise('rowing-haltere'),
  exercise('bicep-curl'),
  exercise('hollow-body-hold'),
];

const PUSH_B_EXERCISES: Exercise[] = [
  exercise('pompes-inclinees', { sets: 4, tip: 'Descente en 3 s.' }),
  exercise('pike-push-ups'),
  exercise('archer-push-ups'),
  exercise('single-arm-dumbbell-overhead-tricep-extension'),
  exercise('lateral-raise', { tip: 'Un bras à la fois.' }),
  exercise('russian-twist'),
  exercise('side-plank'),
];

const PULL_B_EXERCISES: Exercise[] = [
  exercise('tractions-pronation'),
  exercise('rowing-haltere', { sets: 3, reps: '10-15 par bras', rest: 60 }),
  exercise('dumbbell-reverse-fly'),
  exercise('superman'),
  exercise('hammer-curl'),
  exercise('hanging-knee-raise'),
];

const SESSION_A: ProgramSession<Exercise> = {
  id: 'A',
  title: 'Push A',
  subtitle: 'Lundi · Pecs, triceps, abdos bas',
  estimate: 40,
  exercises: PUSH_A_EXERCISES,
};

const SESSION_B: ProgramSession<Exercise> = {
  id: 'B',
  title: 'Pull A',
  subtitle: 'Mardi · Force aux tractions',
  estimate: 50,
  exercises: PULL_A_EXERCISES,
};

const SESSION_C: ProgramSession<Exercise> = {
  id: 'C',
  title: 'Push B',
  subtitle: 'Jeudi · Haut des pecs, épaules, obliques',
  estimate: 40,
  exercises: PUSH_B_EXERCISES,
};

const SESSION_D: ProgramSession<Exercise> = {
  id: 'D',
  title: 'Pull B',
  subtitle: 'Vendredi · Volume dos et bras',
  estimate: 35,
  exercises: PULL_B_EXERCISES,
};

export const SESSION_IDS: readonly LegacySessionId[] = ['A', 'B', 'C', 'D'];

export const PROGRAM: Program<Exercise> = {
  A: SESSION_A,
  B: SESSION_B,
  C: SESSION_C,
  D: SESSION_D,
};

export const ALL_EXERCISES: readonly Exercise[] = (() => {
  const unique = new Map<string, Exercise>();
  for (const session of Object.values(PROGRAM)) {
    for (const exerciseItem of session.exercises) {
      if (!unique.has(exerciseItem.id)) unique.set(exerciseItem.id, exerciseItem);
    }
  }
  return [...unique.values()];
})();

export function nextPresetSessionId(session: string): LegacySessionId {
  const index = (SESSION_IDS as readonly string[]).indexOf(session);
  if (index < 0) return SESSION_IDS[0];
  return SESSION_IDS[(index + 1) % SESSION_IDS.length];
}
