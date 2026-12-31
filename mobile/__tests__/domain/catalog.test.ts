import {
  ALL_EXERCISES,
  CATALOG,
  CATALOG_ADDITIONS,
  EQUIPMENT_LABELS,
  EQUIPMENT_TYPES,
  EXERCISE_IMAGES,
  EXERCISE_LEVELS,
  FILTER_EQUIPMENT,
  FILTER_LEVELS,
  FILTER_MUSCLE_GROUPS,
  GYM_EXERCISES,
  LEVEL_LABELS,
  MACHINE_EXERCISES,
  MUSCLE_GROUPS,
  MUSCLE_GROUP_LABELS,
  PROGRAM,
  SCHEMA_VERSION,
  availableEquipment,
  availableLevels,
  availableMuscleGroups,
  appStateSchema,
  exerciseSchema,
  filterExercises,
  findCatalogExercise,
  getExerciseImage,
  hasExerciseImage,
  normalizeSearchText,
  parseAppState,
  parseStoredAppState,
  programSchema,
  searchExercises,
} from '../../src/domain';
import type { Exercise } from '../../src/domain/types';

const PROGRAM_A_IDS = [
  'push-up',
  'pompes-inclinees',
  'bench-dips',
  'diamond-push-ups',
  'lateral-raise',
  'lying-leg-raise',
  'crunch',
];

const PROGRAM_B_IDS = [
  'dead-hang',
  'scapular-pull-ups',
  'pull-up',
  'negative-pull-ups',
  'rowing-haltere',
  'bicep-curl',
  'hollow-body-hold',
];

const PROGRAM_C_IDS = [
  'pompes-inclinees',
  'pike-push-ups',
  'archer-push-ups',
  'single-arm-dumbbell-overhead-tricep-extension',
  'lateral-raise',
  'russian-twist',
  'side-plank',
];

const PROGRAM_D_IDS = [
  'tractions-pronation',
  'rowing-haltere',
  'dumbbell-reverse-fly',
  'superman',
  'hammer-curl',
  'hanging-knee-raise',
];

const legacyExercise: Exercise = {
  id: 'exercice-ancien',
  name: 'Exercice ancien',
  muscles: 'Pectoraux',
  muscleGroups: [],
  equipment: 'bodyweight',
  level: 'debutant',
  sets: 3,
  reps: '10',
  rest: 60,
  tip: 'Conseil.',
  img: 'assets/pompes.webp',
  alt: 'Exercice ancien',
};

function withoutNewMetadata(exercise: Exercise): Record<string, unknown> {
  const { muscleGroups, equipment, level, ...rest } = exercise;
  void muscleGroups;
  void equipment;
  void level;
  return rest;
}

describe('catalogue d’exercices', () => {
  it('conserve les quatre séances Push / Pull et leurs 24 exercices distincts', () => {
    expect(ALL_EXERCISES).toHaveLength(24);
    expect(PROGRAM.A.exercises.map((exercise) => exercise.id)).toEqual(PROGRAM_A_IDS);
    expect(PROGRAM.B.exercises.map((exercise) => exercise.id)).toEqual(PROGRAM_B_IDS);
    expect(PROGRAM.C.exercises.map((exercise) => exercise.id)).toEqual(PROGRAM_C_IDS);
    expect(PROGRAM.D.exercises.map((exercise) => exercise.id)).toEqual(PROGRAM_D_IDS);
    expect(PROGRAM.A.exercises[0]).toMatchObject({
      name: 'Pompes',
      sets: 4,
      reps: '8-15',
      rest: 90,
      img: 'assets/pompes.webp',
    });
    expect(PROGRAM.D.exercises[5]).toMatchObject({
      name: 'Relevés de genoux suspendu',
      sets: 3,
      reps: '6-12',
      rest: 60,
      img: 'assets/hanging-knee-raise-start.webp',
    });
    expect(PROGRAM.D.exercises[4]).toMatchObject({
      id: 'hammer-curl',
      name: 'Curl marteau',
    });
    expect(programSchema.parse(PROGRAM)).toEqual(PROGRAM);
  });

  it('ajoute 11 exercices hors programme, avec des identifiants uniques en kebab-case', () => {
    expect(CATALOG_ADDITIONS).toHaveLength(11);
    expect(MACHINE_EXERCISES).toHaveLength(4);
    expect(CATALOG).toHaveLength(
      new Set([
        ...ALL_EXERCISES.map((exercise) => exercise.id),
        ...CATALOG_ADDITIONS.map((exercise) => exercise.id),
        ...GYM_EXERCISES.map((exercise) => exercise.id),
        ...MACHINE_EXERCISES.map((exercise) => exercise.id),
      ]).size + 16
    );
    expect(CATALOG.slice(0, ALL_EXERCISES.length)).toEqual(ALL_EXERCISES);

    const programIds = new Set(ALL_EXERCISES.map((exercise) => exercise.id));
    CATALOG_ADDITIONS.forEach((exercise) => {
      expect(exercise.id).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      expect(programIds.has(exercise.id)).toBe(false);
      expect(exercise.img).toBe(`assets/exercises/${exercise.id}.webp`);
    });
    expect(
      CATALOG_ADDITIONS.some((addition) =>
        ALL_EXERCISES.some((exercise) => exercise.id === addition.id)
      )
    ).toBe(false);

    const allIds = CATALOG.map((exercise) => exercise.id);
    expect(new Set(allIds).size).toBe(CATALOG.length);
  });

  it('ajoute 32 exercices de salle (barre, haltères, machines, poulies) illustrés par paires RepDB', () => {
    expect(GYM_EXERCISES).toHaveLength(32);
    const knownIds = new Set([
      ...ALL_EXERCISES.map((exercise) => exercise.id),
      ...CATALOG_ADDITIONS.map((exercise) => exercise.id),
      ...MACHINE_EXERCISES.map((exercise) => exercise.id),
    ]);
    GYM_EXERCISES.forEach((exercise) => {
      expect(exercise.id).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      expect(knownIds.has(exercise.id)).toBe(false);
      knownIds.add(exercise.id);
      expect(exercise.img).toBe(`assets/exercises/${exercise.id}-start.webp`);
      expect(exercise.imgPeak).toBe(`assets/exercises/${exercise.id}-peak.webp`);
      expect(['barbell', 'dumbbell', 'machine', 'cable']).toContain(exercise.equipment);
      expect(hasExerciseImage(exercise.id)).toBe(true);
    });
  });

  it('renseigne des métadonnées valides et des défauts cohérents pour chaque ajout', () => {
    [...CATALOG_ADDITIONS, ...GYM_EXERCISES, ...MACHINE_EXERCISES].forEach((exercise) => {
      expect(exercise.name.length).toBeGreaterThan(0);
      expect(exercise.muscles.length).toBeGreaterThan(0);
      expect(exercise.muscleGroups.length).toBeGreaterThan(0);
      exercise.muscleGroups.forEach((group) => {
        expect(MUSCLE_GROUPS).toContain(group);
      });
      expect(EQUIPMENT_TYPES).toContain(exercise.equipment);
      expect(EXERCISE_LEVELS).toContain(exercise.level);
      expect(exercise.sets).toBeGreaterThan(0);
      expect(exercise.reps.length).toBeGreaterThan(0);
      expect(exercise.rest).toBeGreaterThan(0);
      expect(exercise.tip.length).toBeGreaterThan(0);
      expect(exercise.alt.length).toBeGreaterThan(0);
    });
  });

  it('valide tout le catalogue avec le schéma Zod', () => {
    CATALOG.forEach((exercise) => {
      expect(exerciseSchema.parse(exercise)).toEqual(exercise);
    });
  });

  it('accepte un exercice hérité sans métadonnées ni image avec des valeurs par défaut', () => {
    const legacy: Record<string, unknown> = {
      ...withoutNewMetadata(legacyExercise),
      img: undefined,
    };
    delete legacy.img;
    const parsed = exerciseSchema.parse(legacy);
    expect(parsed.muscleGroups).toEqual([]);
    expect(parsed.equipment).toBe('bodyweight');
    expect(parsed.level).toBe('debutant');
    expect(parsed.img).toBeUndefined();
    expect(parsed.id).toBe(legacyExercise.id);

    const withImage = exerciseSchema.parse(withoutNewMetadata(legacyExercise));
    expect(withImage.img).toBe('assets/pompes.webp');

    expect(exerciseSchema.safeParse({ ...legacyExercise, sets: 0 }).success).toBe(false);
    expect(exerciseSchema.safeParse({ ...legacyExercise, sets: 11 }).success).toBe(false);
    expect(exerciseSchema.safeParse({ ...legacyExercise, rest: -1 }).success).toBe(false);
    expect(exerciseSchema.safeParse({ ...legacyExercise, rest: 301 }).success).toBe(false);
  });

  it('retrouve un exercice par identifiant sans confusion avec le prototype', () => {
    expect(findCatalogExercise('pompes')?.name).toBe('Pompes');
    expect(findCatalogExercise('burpees')?.name).toBe('Burpees');
    expect(findCatalogExercise('inconnu')).toBeUndefined();
    expect(findCatalogExercise('toString')).toBeUndefined();
  });

  it('illustre tous les exercices du catalogue', () => {
    expect(Object.keys(EXERCISE_IMAGES)).toHaveLength(CATALOG.length);
    CATALOG.forEach((exercise) => {
      expect(exercise.img).toBeDefined();
      expect(getExerciseImage(exercise.id)).toBeDefined();
      expect(hasExerciseImage(exercise.id)).toBe(true);
      expect(EXERCISE_IMAGES).toHaveProperty(exercise.id);
    });
    expect(getExerciseImage('pompes')).toBeDefined();
    expect(hasExerciseImage('pompes')).toBe(true);
    expect(getExerciseImage('push-up')).toBeDefined();
    expect(hasExerciseImage('push-up')).toBe(true);
    CATALOG_ADDITIONS.forEach((exercise) => {
      expect(getExerciseImage(exercise.id)).toBeDefined();
      expect(hasExerciseImage(exercise.id)).toBe(true);
    });
  });
});

describe('recherche et filtres du catalogue', () => {
  it('normalise accents, casse et espaces', () => {
    expect(normalizeSearchText('  ÉLÉVATIONS   Mollets  ')).toBe('elevations mollets');
    expect(normalizeSearchText('Développé épaules')).toBe('developpe epaules');
  });

  it('retourne tout le catalogue pour une requête vide ou en espaces', () => {
    expect(searchExercises('')).toEqual(CATALOG);
    expect(searchExercises('   \t\n ')).toEqual(CATALOG);
    expect(filterExercises()).toEqual(CATALOG);
    expect(filterExercises({ query: '', muscleGroup: null, equipment: null })).toEqual(CATALOG);
  });

  it('est insensible aux accents et à la casse sur nom, muscles et équipement', () => {
    const elevationIds = searchExercises('elevation').map((exercise) => exercise.id);
    expect(elevationIds).toContain('mollets');
    expect(elevationIds).toContain('elevations-laterales');
    expect(searchExercises('ELEVATIONS MOLLETS').map((exercise) => exercise.id)).toEqual([
      'mollets',
    ]);
    expect(searchExercises('developpe epaules').map((exercise) => exercise.id)).toContain(
      'developpe-epaules-halteres'
    );
    expect(searchExercises('pompes inclinees').map((exercise) => exercise.id)).toEqual([
      'pompes-inclinees',
    ]);
    const haltereIds = searchExercises('haltere').map((exercise) => exercise.id);
    expect(haltereIds).toContain('rotation-russe');
    expect(haltereIds).toContain('curl');
    expect(haltereIds).not.toContain('pompes');
    expect(searchExercises('exercice-inexistant')).toEqual([]);
  });

  it('combine groupe musculaire, matériel et recherche', () => {
    const dos = filterExercises({ muscleGroup: 'dos' });
    expect(dos.length).toBeGreaterThan(0);
    dos.forEach((exercise) => expect(exercise.muscleGroups).toContain('dos'));

    expect(
      filterExercises({ muscleGroup: 'dos', equipment: 'pull-up-bar' }).map(
        (exercise) => exercise.id
      )
    ).toEqual(['scapular-pull-ups', 'pull-up', 'negative-pull-ups', 'tractions-pronation']);

    const combined = filterExercises({
      query: 'tirage',
      muscleGroup: 'dos',
      equipment: 'dumbbell',
    });
    expect(combined.map((exercise) => exercise.id)).toEqual(['tirage-haltere']);

    const cardioBodyweight = filterExercises({ muscleGroup: 'cardio', equipment: 'bodyweight' });
    expect(cardioBodyweight.map((exercise) => exercise.id)).toEqual([
      'mountain-climbers',
      'burpees',
    ]);
    expect(filterExercises({ muscleGroup: 'dos', equipment: 'chair' })).toEqual([]);
  });

  it('filtre aussi par niveau et reste déterministe', () => {
    const avances = filterExercises({ level: 'avance' });
    expect(avances.map((exercise) => exercise.id)).toEqual([
      'pull-up',
      'archer-push-ups',
      'tractions-pronation',
      'burpees',
    ]);
    const first = filterExercises({ query: 'haltere' });
    const second = filterExercises({ query: 'haltere' });
    expect(second).toEqual(first);
    const catalogIndex = new Map(CATALOG.map((exercise, index) => [exercise.id, index]));
    const indexes = first.map((exercise) => catalogIndex.get(exercise.id) ?? -1);
    expect(indexes).toEqual([...indexes].sort((a, b) => a - b));
  });

  it('expose les valeurs de filtres disponibles avec leurs libellés', () => {
    expect(FILTER_MUSCLE_GROUPS).toEqual(MUSCLE_GROUPS);
    expect(FILTER_EQUIPMENT).toEqual(EQUIPMENT_TYPES.filter((equipment) => equipment !== 'table'));
    expect(FILTER_LEVELS).toEqual(EXERCISE_LEVELS);
    MUSCLE_GROUPS.forEach((group) => {
      expect(MUSCLE_GROUP_LABELS[group].length).toBeGreaterThan(0);
    });
    EQUIPMENT_TYPES.forEach((equipment) => {
      expect(EQUIPMENT_LABELS[equipment].length).toBeGreaterThan(0);
    });
    EXERCISE_LEVELS.forEach((level) => {
      expect(LEVEL_LABELS[level].length).toBeGreaterThan(0);
    });

    const restricted = CATALOG_ADDITIONS.filter((exercise) => exercise.id === 'burpees');
    expect(availableMuscleGroups(restricted)).toEqual([
      'pectoraux',
      'epaules',
      'quadriceps',
      'cardio',
    ]);
    expect(availableEquipment(restricted)).toEqual(['bodyweight']);
    expect(availableLevels(restricted)).toEqual(['avance']);
  });
});

describe('compatibilité des états stockés', () => {
  const rawLog = {
    id: 's-ancien',
    session: 'A',
    startedAt: 1_000,
    finishedAt: 2_000,
    durationSec: 1,
    setsDone: 1,
    setsTotal: 32,
    exercisesDone: 1,
    exercisesTotal: 10,
    skipped: 0,
    exercises: ['exercice-inconnu', 'autre-exercice-retire'],
  };

  it('tolère des identifiants d’exercices inconnus dans un état v2 sans les conserver', () => {
    const raw = {
      schemaVersion: 2,
      selectedSession: 'A',
      active: null,
      history: [rawLog],
      settings: { theme: 'auto', sound: true },
    };
    const parsed = parseAppState(raw, 3_000);
    expect(parsed.schemaVersion).toBe(SCHEMA_VERSION);
    expect(parsed.history).toHaveLength(1);
    expect(parsed.history[0].id).toBe('s-ancien');
    expect(parsed.history[0]).not.toHaveProperty('exercises');
    expect(appStateSchema.safeParse(parsed).success).toBe(true);
    expect(parseStoredAppState(JSON.stringify(raw), 3_000)).toEqual(parsed);
  });

  it('tolère des identifiants d’exercices inconnus dans un état legacy fullbody.v1', () => {
    const raw = { v: 1, selectedSession: 'B', history: [rawLog], theme: 'dark', soundOn: false };
    const parsed = parseAppState(raw, 3_000);
    expect(parsed.history).toHaveLength(1);
    expect(parsed.history[0].id).toBe('s-ancien');
    expect(parsed.selectedSession).toBe('B');
    expect(parsed.settings).toEqual({ theme: 'dark', sound: false });
    expect(appStateSchema.safeParse(parsed).success).toBe(true);
  });
});
