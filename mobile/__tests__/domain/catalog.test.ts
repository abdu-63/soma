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
  LEVEL_LABELS,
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
  'pompes',
  'tractions-pronation',
  'dips',
  'curl',
  'squat',
  'gainage',
  'pompes-declinees',
  'crunch-lateral',
  'superman',
  'mollets',
];

const PROGRAM_B_IDS = [
  'pompes-diamant',
  'rowing-haltere',
  'elevations-laterales',
  'triceps',
  'crunch',
  'releves-jambes',
  'rotation-russe',
  'oiseau-haltere',
  'souleve-terre-roumain',
  'curl-marteau',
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
  it('conserve strictement les 20 exercices A/B du programme historique', () => {
    expect(ALL_EXERCISES).toHaveLength(20);
    expect(PROGRAM.A.exercises.map((exercise) => exercise.id)).toEqual(PROGRAM_A_IDS);
    expect(PROGRAM.B.exercises.map((exercise) => exercise.id)).toEqual(PROGRAM_B_IDS);
    expect(PROGRAM.A.exercises[0]).toMatchObject({
      name: 'Pompes',
      sets: 4,
      reps: '8-15',
      rest: 90,
      img: 'assets/pompes.webp',
    });
    expect(PROGRAM.B.exercises[9]).toMatchObject({
      name: 'Curl marteau haltère',
      sets: 3,
      reps: '10-15 par bras',
      rest: 60,
      img: 'assets/curl-marteau.webp',
    });
    expect(programSchema.parse(PROGRAM)).toEqual(PROGRAM);
  });

  it('ajoute 12 exercices hors A/B, avec des identifiants uniques en kebab-case', () => {
    expect(CATALOG_ADDITIONS).toHaveLength(12);
    expect(CATALOG).toHaveLength(ALL_EXERCISES.length + CATALOG_ADDITIONS.length);
    expect(CATALOG.slice(0, ALL_EXERCISES.length)).toEqual(ALL_EXERCISES);

    const programIds = new Set(ALL_EXERCISES.map((exercise) => exercise.id));
    CATALOG_ADDITIONS.forEach((exercise) => {
      expect(exercise.id).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      expect(programIds.has(exercise.id)).toBe(false);
      expect(exercise.img).toBe(`assets/exercises/${exercise.id}.webp`);
    });
    expect(PROGRAM.A.exercises.some((exercise) => !programIds.has(exercise.id))).toBe(false);
    expect(
      CATALOG_ADDITIONS.some((addition) =>
        [...PROGRAM.A.exercises, ...PROGRAM.B.exercises].some(
          (exercise) => exercise.id === addition.id
        )
      )
    ).toBe(false);

    const allIds = CATALOG.map((exercise) => exercise.id);
    expect(new Set(allIds).size).toBe(CATALOG.length);
  });

  it('renseigne des métadonnées valides et des défauts cohérents pour chaque ajout', () => {
    CATALOG_ADDITIONS.forEach((exercise) => {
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

  it('illustre désormais les 32 exercices du catalogue, ajouts compris', () => {
    expect(Object.keys(EXERCISE_IMAGES)).toHaveLength(CATALOG.length);
    CATALOG.forEach((exercise) => {
      expect(exercise.img).toBeDefined();
      expect(getExerciseImage(exercise.id)).toBeDefined();
      expect(hasExerciseImage(exercise.id)).toBe(true);
      expect(EXERCISE_IMAGES).toHaveProperty(exercise.id);
    });
    expect(getExerciseImage('pompes')).toBeDefined();
    expect(hasExerciseImage('pompes')).toBe(true);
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
    ).toEqual(['tractions-pronation']);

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
    expect(avances.map((exercise) => exercise.id)).toEqual(['tractions-pronation', 'burpees']);
    const first = filterExercises({ query: 'haltere' });
    const second = filterExercises({ query: 'haltere' });
    expect(second).toEqual(first);
    const catalogIndex = new Map(CATALOG.map((exercise, index) => [exercise.id, index]));
    const indexes = first.map((exercise) => catalogIndex.get(exercise.id) ?? -1);
    expect(indexes).toEqual([...indexes].sort((a, b) => a - b));
  });

  it('expose les valeurs de filtres disponibles avec leurs libellés', () => {
    expect(FILTER_MUSCLE_GROUPS).toEqual(MUSCLE_GROUPS);
    expect(FILTER_EQUIPMENT).toEqual(EQUIPMENT_TYPES);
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
