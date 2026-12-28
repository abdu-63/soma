import { GYM_EXERCISES } from './gymExercises';
import { LEGACY_EXERCISES } from './legacyProgram';
import { ALL_EXERCISES } from './program';
import { EQUIPMENT_TYPES, EXERCISE_LEVELS, MUSCLE_GROUPS } from './types';
import type { Equipment, Exercise, Level, MuscleGroup } from './types';

export const MUSCLE_GROUP_LABELS: Readonly<Record<MuscleGroup, string>> = {
  pectoraux: 'Pectoraux',
  dos: 'Dos',
  epaules: 'Épaules',
  biceps: 'Biceps',
  triceps: 'Triceps',
  'avant-bras': 'Avant-bras',
  quadriceps: 'Quadriceps',
  'ischio-jambiers': 'Ischio-jambiers',
  fessiers: 'Fessiers',
  mollets: 'Mollets',
  abdos: 'Abdos',
  lombaires: 'Lombaires',
  cardio: 'Cardio',
};

export const EQUIPMENT_LABELS: Readonly<Record<Equipment, string>> = {
  bodyweight: 'Poids du corps',
  dumbbell: 'Haltère',
  chair: 'Chaise',
  table: 'Table',
  bench: 'Banc',
  'pull-up-bar': 'Barre fixe',
  'resistance-band': 'Élastique',
  barbell: 'Barre',
  machine: 'Machine',
  cable: 'Poulie',
};

export const LEVEL_LABELS: Readonly<Record<Level, string>> = {
  debutant: 'Débutant',
  intermediaire: 'Intermédiaire',
  avance: 'Avancé',
};

export const CATALOG_ADDITIONS: readonly Exercise[] = [
  {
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
    img: 'assets/exercises/pompes-inclinees.webp',
    alt: 'Pompes inclinées mains surélevées sur une chaise, vue de profil',
  },
  {
    id: 'dips-banc',
    name: 'Dips sur banc',
    muscles: 'Triceps (chef long) · pectoraux (faisceau inférieur) · deltoïde antérieur',
    muscleGroups: ['triceps', 'pectoraux', 'epaules'],
    equipment: 'bench',
    level: 'intermediaire',
    sets: 3,
    reps: '8-12',
    rest: 90,
    tip: 'Mains au bord du banc, fesses devant le banc, jambes fléchies. Descends jusqu’à plier les coudes à 90° en les gardant vers l’arrière, puis remonte sans hausser les épaules.',
    img: 'assets/exercises/dips-banc.webp',
    alt: 'Dips sur banc, mains derrière le dos en appui sur le banc',
  },
  {
    id: 'rowing-elastique',
    name: 'Rowing élastique',
    muscles: 'Grand dorsal · rhomboïdes · trapèze moyen · biceps',
    muscleGroups: ['dos', 'biceps', 'epaules'],
    equipment: 'resistance-band',
    level: 'debutant',
    sets: 3,
    reps: '12-15',
    rest: 60,
    tip: 'Élastique fixé devant toi à hauteur de taille, bras tendus. Tire les coudes vers l’arrière en serrant les omoplates, puis reviens lentement sans laisser les épaules monter.',
    img: 'assets/exercises/rowing-elastique.webp',
    alt: 'Rowing élastique, élastique tendu à deux mains devant le buste',
  },
  {
    id: 'tirage-haltere',
    name: 'Tirage haltère deux bras',
    muscles: 'Grand dorsal · rhomboïdes · trapèze moyen · biceps',
    muscleGroups: ['dos', 'biceps', 'epaules'],
    equipment: 'dumbbell',
    level: 'intermediaire',
    sets: 3,
    reps: '10-12',
    rest: 60,
    tip: 'Buste penché à 45°, dos plat, genoux légèrement fléchis, un haltère dans chaque main. Tire les coudes vers les hanches en serrant les omoplates, puis redescends lentement.',
    img: 'assets/exercises/tirage-haltere.webp',
    alt: 'Tirage haltère deux bras, buste penché, haltères tirés vers les hanches',
  },
  {
    id: 'squat-gobelet',
    name: 'Squat gobelet haltère',
    muscles: 'Quadriceps · grand fessier · adducteurs',
    muscleGroups: ['quadriceps', 'fessiers'],
    equipment: 'dumbbell',
    level: 'debutant',
    sets: 3,
    reps: '12-15',
    rest: 60,
    tip: 'Tiens un haltère vertical contre la poitrine, coudes sous le poids. Descends entre les pieds en gardant le buste droit et les genoux dans l’axe, puis remonte dans les talons.',
    img: 'assets/exercises/squat-gobelet.webp',
    alt: 'Squat gobelet avec un haltère tenu contre la poitrine',
  },
  {
    id: 'fentes',
    name: 'Fentes marchées',
    muscles: 'Quadriceps · grand fessier · ischio-jambiers',
    muscleGroups: ['quadriceps', 'fessiers', 'ischio-jambiers'],
    equipment: 'bodyweight',
    level: 'debutant',
    sets: 3,
    reps: '10-12 par jambe',
    rest: 60,
    tip: 'Grand pas devant, buste droit et regard loin. Descends jusqu’à ce que les deux genoux soient à 90°, pousse sur la jambe avant pour avancer, alterne les jambes.',
    img: 'assets/exercises/fentes.webp',
    alt: 'Fentes marchées au poids du corps, genou arrière près du sol',
  },
  {
    id: 'pont-fessier',
    name: 'Pont fessier au sol',
    muscles: 'Grand fessier · ischio-jambiers · lombaires',
    muscleGroups: ['fessiers', 'ischio-jambiers', 'lombaires'],
    equipment: 'bodyweight',
    level: 'debutant',
    sets: 3,
    reps: '15-20',
    rest: 45,
    tip: 'Allongé sur le dos, genoux fléchis, pieds à plat. Pousse dans les talons pour monter le bassin jusqu’à l’alignement épaules-hanches-genoux, serre les fessiers, redescends lentement.',
    img: 'assets/exercises/pont-fessier.webp',
    alt: 'Pont fessier au sol, bassin relevé, genoux fléchis',
  },
  {
    id: 'hip-thrust',
    name: 'Hip thrust sur banc',
    muscles: 'Grand fessier · ischio-jambiers · quadriceps',
    muscleGroups: ['fessiers', 'ischio-jambiers'],
    equipment: 'bench',
    level: 'intermediaire',
    sets: 3,
    reps: '12-15',
    rest: 60,
    tip: 'Haut du dos en appui sur le banc, pieds à plat largeur de hanches, menton légèrement rentré. Monte le bassin jusqu’à l’alignement par un verrouillage des fessiers, marque une pause, redescends.',
    img: 'assets/exercises/hip-thrust.webp',
    alt: 'Hip thrust, haut du dos sur un banc, bassin poussé vers le haut',
  },
  {
    id: 'planche-laterale',
    name: 'Planche latérale',
    muscles: 'Obliques · transverse · carré des lombaires',
    muscleGroups: ['abdos', 'lombaires'],
    equipment: 'bodyweight',
    level: 'debutant',
    sets: 3,
    reps: '30 s',
    rest: 45,
    tip: 'Appui sur l’avant-bras et sur le côté du pied, coude sous l’épaule, corps aligné. Reste gainé sans laisser les hanches descendre, puis change de côté après chaque maintien.',
    img: 'assets/exercises/planche-laterale.webp',
    alt: 'Planche latérale sur l’avant-bras, corps aligné de profil',
  },
  {
    id: 'mountain-climbers',
    name: 'Mountain climbers',
    muscles: 'Cardio · grands droits · transverse · deltoïde antérieur',
    muscleGroups: ['cardio', 'abdos', 'epaules'],
    equipment: 'bodyweight',
    level: 'intermediaire',
    sets: 3,
    reps: '30 s',
    rest: 45,
    tip: 'Position de pompe haute, mains sous les épaules, corps gainé. Ramène alternativement les genoux vers la poitrine à un rythme régulier, sans laisser le bassin rebondir.',
    img: 'assets/exercises/mountain-climbers.webp',
    alt: 'Mountain climbers en position de pompe haute, genou ramené vers la poitrine',
  },
  {
    id: 'burpees',
    name: 'Burpees',
    muscles: 'Cardio · quadriceps · pectoraux · deltoïde antérieur',
    muscleGroups: ['cardio', 'quadriceps', 'pectoraux', 'epaules'],
    equipment: 'bodyweight',
    level: 'avance',
    sets: 3,
    reps: '8-12',
    rest: 60,
    tip: 'Débout, pose les mains au sol, envoie les pieds en arrière, fais une pompe puis ramène les pieds et saute en tendant les bras. Garde le dos plat et le rythme régulier.',
    img: 'assets/exercises/burpees.webp',
    alt: 'Burpees, passage de la planche au saut vertical',
  },
  {
    id: 'developpe-epaules-halteres',
    name: 'Développé épaules haltères',
    muscles: 'Deltoïde antérieur · deltoïde latéral · triceps',
    muscleGroups: ['epaules', 'triceps'],
    equipment: 'dumbbell',
    level: 'intermediaire',
    sets: 3,
    reps: '10-12',
    rest: 60,
    tip: 'Debout ou assis, haltères à hauteur d’épaules, paumes vers l’avant. Pousse au-dessus de la tête sans cambrer le bas du dos, puis redescends lentement jusqu’aux oreilles.',
    img: 'assets/exercises/developpe-epaules-halteres.webp',
    alt: 'Développé épaules avec deux haltères, bras tendus au-dessus de la tête',
  },
];

export const CATALOG: readonly Exercise[] = [
  ...ALL_EXERCISES,
  ...LEGACY_EXERCISES,
  ...CATALOG_ADDITIONS,
  ...GYM_EXERCISES,
];

export interface ExerciseFilter {
  query?: string;
  muscleGroup?: MuscleGroup | null;
  equipment?: Equipment | null;
  level?: Level | null;
}

export function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function searchableText(exercise: Exercise): string {
  return normalizeSearchText(
    [
      exercise.name,
      exercise.muscles,
      ...exercise.muscleGroups,
      ...exercise.muscleGroups.map((group) => MUSCLE_GROUP_LABELS[group]),
      exercise.equipment,
      EQUIPMENT_LABELS[exercise.equipment],
      exercise.level,
      LEVEL_LABELS[exercise.level],
    ].join(' ')
  );
}

function matchesQuery(exercise: Exercise, terms: readonly string[]): boolean {
  if (terms.length === 0) return true;
  const haystack = searchableText(exercise);
  return terms.every((term) => haystack.includes(term));
}

export function filterExercises(
  filter: ExerciseFilter = {},
  catalog: readonly Exercise[] = CATALOG
): Exercise[] {
  const normalizedQuery = normalizeSearchText(filter.query ?? '');
  const terms = normalizedQuery.split(' ').filter(Boolean);
  return catalog.filter((exercise) => {
    if (filter.muscleGroup && !exercise.muscleGroups.includes(filter.muscleGroup)) return false;
    if (filter.equipment && exercise.equipment !== filter.equipment) return false;
    if (filter.level && exercise.level !== filter.level) return false;
    return matchesQuery(exercise, terms);
  });
}

export function searchExercises(
  query: string,
  filter: Omit<ExerciseFilter, 'query'> = {},
  catalog: readonly Exercise[] = CATALOG
): Exercise[] {
  return filterExercises({ ...filter, query }, catalog);
}

export function findCatalogExercise(
  exerciseId: string,
  catalog: readonly Exercise[] = CATALOG
): Exercise | undefined {
  return catalog.find((exercise) => exercise.id === exerciseId);
}

export function availableMuscleGroups(catalog: readonly Exercise[] = CATALOG): MuscleGroup[] {
  const present = new Set<MuscleGroup>();
  catalog.forEach((exercise) => {
    exercise.muscleGroups.forEach((group) => present.add(group));
  });
  return MUSCLE_GROUPS.filter((group) => present.has(group));
}

export function availableEquipment(catalog: readonly Exercise[] = CATALOG): Equipment[] {
  const present = new Set<Equipment>();
  catalog.forEach((exercise) => present.add(exercise.equipment));
  return EQUIPMENT_TYPES.filter((equipment) => present.has(equipment));
}

export function availableLevels(catalog: readonly Exercise[] = CATALOG): Level[] {
  const present = new Set<Level>();
  catalog.forEach((exercise) => present.add(exercise.level));
  return EXERCISE_LEVELS.filter((level) => present.has(level));
}

export const FILTER_MUSCLE_GROUPS: readonly MuscleGroup[] = availableMuscleGroups();
export const FILTER_EQUIPMENT: readonly Equipment[] = availableEquipment();
export const FILTER_LEVELS: readonly Level[] = availableLevels();
