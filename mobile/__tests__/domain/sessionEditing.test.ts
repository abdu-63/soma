import {
  CATALOG,
  MAX_EXERCISE_REPS_LENGTH,
  MAX_EXERCISE_REST_SEC,
  MAX_EXERCISE_SETS,
  MAX_EXERCISES_PER_SESSION,
  PRESET_PROGRAM_ID,
  PROGRAM_ERRORS,
  addSessionExercises,
  customProgramSchema,
  moveSessionExercise,
  removeSessionExercise,
  renameSession,
  replaceSessionExercise,
  saveSession,
  updateSessionExercise,
  validateExerciseReps,
  validateExerciseRest,
  validateExerciseSets,
} from '../../src/domain';
import type { CustomProgram } from '../../src/domain';

const NOW = Date.UTC(2026, 11, 25, 18, 0, 0);

function makeRow(
  id: string,
  exerciseId: string,
  overrides: Partial<{ sets: number; reps: string; rest: number }> = {}
) {
  return {
    id,
    exerciseId,
    sets: overrides.sets ?? 3,
    reps: overrides.reps ?? '10-12',
    rest: overrides.rest ?? 60,
  };
}

function makeProgram(overrides: Partial<CustomProgram> = {}): CustomProgram {
  return {
    id: 'prog-a',
    name: 'Programme test',
    sessions: [
      {
        id: 'session-1',
        name: 'Séance A',
        exercises: [
          makeRow('ex-1', 'pompes', { sets: 4, reps: '8-15', rest: 90 }),
          makeRow('ex-2', 'squat'),
        ],
      },
      { id: 'session-2', name: 'Séance B', exercises: [] },
    ],
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function expectNoMutation(programs: readonly CustomProgram[], snapshot: string): void {
  expect(JSON.stringify(programs[0])).toBe(snapshot);
}

describe('validateurs des réglages d’exercice', () => {
  it('borne les séries de 1 à 10 entiers', () => {
    expect(validateExerciseSets(1)).toEqual({ ok: true, sets: 1 });
    expect(validateExerciseSets(MAX_EXERCISE_SETS)).toEqual({ ok: true, sets: 10 });
    [0, 11, 2.5, Number.NaN, Number.POSITIVE_INFINITY].forEach((value) => {
      expect(validateExerciseSets(value)).toEqual({
        ok: false,
        error: PROGRAM_ERRORS.exerciseSetsOutOfRange,
      });
    });
  });

  it('valide les répétitions ou durées libres de 1 à 30 caractères', () => {
    expect(validateExerciseReps('  8-12  ')).toEqual({ ok: true, reps: '8-12' });
    expect(validateExerciseReps('40 s')).toEqual({ ok: true, reps: '40 s' });
    expect(validateExerciseReps('max')).toEqual({ ok: true, reps: 'max' });
    expect(validateExerciseReps('10-15 par bras')).toEqual({ ok: true, reps: '10-15 par bras' });
    expect(validateExerciseReps('x'.repeat(MAX_EXERCISE_REPS_LENGTH))).toEqual({
      ok: true,
      reps: 'x'.repeat(MAX_EXERCISE_REPS_LENGTH),
    });
    expect(validateExerciseReps('')).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.exerciseRepsRequired,
    });
    expect(validateExerciseReps('   ')).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.exerciseRepsRequired,
    });
    expect(validateExerciseReps('x'.repeat(MAX_EXERCISE_REPS_LENGTH + 1))).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.exerciseRepsTooLong,
    });
  });

  it('borne le repos de 0 à 300 secondes entières', () => {
    expect(validateExerciseRest(0)).toEqual({ ok: true, rest: 0 });
    expect(validateExerciseRest(MAX_EXERCISE_REST_SEC)).toEqual({ ok: true, rest: 300 });
    [-1, 301, 45.5, Number.NaN].forEach((value) => {
      expect(validateExerciseRest(value)).toEqual({
        ok: false,
        error: PROGRAM_ERRORS.exerciseRestOutOfRange,
      });
    });
  });
});

describe('renommage de séance', () => {
  it('renomme en trimmant le nom et met à jour updatedAt', () => {
    const source = makeProgram();
    const result = renameSession([source], 'prog-a', 'session-1', '  Jambes  ', NOW + 1000);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.program?.sessions[0].name).toBe('Jambes');
    expect(result.program?.updatedAt).toBe(NOW + 1000);
    expect(result.program?.sessions[1].name).toBe('Séance B');
    expect(source.sessions[0].name).toBe('Séance A');
    expect(customProgramSchema.safeParse(result.program).success).toBe(true);
  });

  it('refuse un nom vide ou trop long sans mutation', () => {
    const source = makeProgram();
    const snapshot = JSON.stringify(source);
    expect(renameSession([source], 'prog-a', 'session-1', '   ', NOW + 1000)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.sessionNameRequired,
    });
    expect(renameSession([source], 'prog-a', 'session-1', 'x'.repeat(61), NOW + 1000)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.sessionNameTooLong,
    });
    expectNoMutation([source], snapshot);
  });

  it('refuse un nom déjà utilisé par une autre séance (casse et espaces ignorés)', () => {
    const source = makeProgram();
    const snapshot = JSON.stringify(source);
    expect(renameSession([source], 'prog-a', 'session-1', '  séance b ', NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.sessionNameDuplicate,
    });
    expectNoMutation([source], snapshot);
    expect(renameSession([source], 'prog-a', 'session-1', 'Séance A', NOW)).toMatchObject({
      ok: true,
    });
    if (renameSession([source], 'prog-a', 'session-1', 'Séance A', NOW + 50).ok) {
      const unchanged = renameSession([source], 'prog-a', 'session-1', 'Séance A', NOW + 50);
      expect(unchanged.ok).toBe(true);
      if (unchanged.ok) expect(unchanged.program?.updatedAt).toBe(NOW);
    }
  });

  it('refuse programme ou séance inconnus et le programme prédéfini', () => {
    const source = makeProgram();
    expect(renameSession([source], PRESET_PROGRAM_ID, 'session-1', 'X', NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.presetReadOnly,
    });
    expect(renameSession([source], 'absent', 'session-1', 'X', NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.programNotFound,
    });
    expect(renameSession([source], 'prog-a', 'absente', 'X', NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.sessionNotFound,
    });
  });
});

describe('ajout d’exercices à une séance', () => {
  it('ajoute à la fin dans l’ordre demandé avec les valeurs par défaut du catalogue', () => {
    const source = makeProgram();
    const result = addSessionExercises(
      [source],
      'prog-a',
      'session-1',
      ['burpees', 'curl'],
      NOW + 1000
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const exercises = result.program?.sessions[0].exercises ?? [];
    expect(exercises.map((row) => row.id)).toEqual(['ex-1', 'ex-2', 'ex-3', 'ex-4']);
    expect(exercises.map((row) => row.exerciseId)).toEqual(['pompes', 'squat', 'burpees', 'curl']);
    const burpees = CATALOG.find((exercise) => exercise.id === 'burpees');
    const curl = CATALOG.find((exercise) => exercise.id === 'curl');
    expect(burpees).toBeDefined();
    expect(curl).toBeDefined();
    expect(exercises[2]).toMatchObject({
      exerciseId: 'burpees',
      sets: burpees?.sets,
      reps: burpees?.reps,
      rest: burpees?.rest,
    });
    expect(exercises[3]).toMatchObject({
      exerciseId: 'curl',
      sets: curl?.sets,
      reps: curl?.reps,
      rest: curl?.rest,
    });
    expect(result.program?.updatedAt).toBe(NOW + 1000);
    expect(source.sessions[0].exercises).toHaveLength(2);
    expect(customProgramSchema.safeParse(result.program).success).toBe(true);
  });

  it('refuse une sélection vide, un doublon existant, un doublon interne ou un exercice inconnu', () => {
    const source = makeProgram();
    const snapshot = JSON.stringify(source);
    expect(addSessionExercises([source], 'prog-a', 'session-1', [], NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.exerciseSelectionEmpty,
    });
    expect(addSessionExercises([source], 'prog-a', 'session-1', ['pompes'], NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.exerciseAlreadyInSession,
    });
    expect(
      addSessionExercises([source], 'prog-a', 'session-1', ['burpees', 'burpees'], NOW)
    ).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.exerciseDuplicateInSelection,
    });
    expect(
      addSessionExercises([source], 'prog-a', 'session-1', ['burpees', 'inexistant'], NOW)
    ).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.exerciseCatalogNotFound,
    });
    expectNoMutation([source], snapshot);
  });

  it('refuse tout ajout qui dépasse 15 exercices sans ajout partiel', () => {
    const full = makeProgram({
      sessions: [
        {
          id: 'session-1',
          name: 'Séance A',
          exercises: Array.from({ length: MAX_EXERCISES_PER_SESSION }, (_, index) =>
            makeRow(`ex-${index + 1}`, 'pompes')
          ),
        },
      ],
    });
    const snapshot = JSON.stringify(full);
    expect(addSessionExercises([full], 'prog-a', 'session-1', ['curl'], NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.maxExercises,
    });
    expectNoMutation([full], snapshot);

    const almost = makeProgram({
      sessions: [
        {
          id: 'session-1',
          name: 'Séance A',
          exercises: Array.from({ length: MAX_EXERCISES_PER_SESSION - 1 }, (_, index) =>
            makeRow(`ex-${index + 1}`, 'pompes')
          ),
        },
      ],
    });
    expect(addSessionExercises([almost], 'prog-a', 'session-1', ['curl', 'burpees'], NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.maxExercises,
    });
    expect(addSessionExercises([almost], 'prog-a', 'session-1', ['curl'], NOW)).toMatchObject({
      ok: true,
    });
  });

  it('refuse programme, séance inconnus ou prédéfini', () => {
    const source = makeProgram();
    expect(addSessionExercises([source], PRESET_PROGRAM_ID, 'session-1', ['curl'], NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.presetReadOnly,
    });
    expect(addSessionExercises([source], 'absent', 'session-1', ['curl'], NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.programNotFound,
    });
    expect(addSessionExercises([source], 'prog-a', 'absente', ['curl'], NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.sessionNotFound,
    });
  });
});

describe('retrait, réordonnancement, réglages et remplacement', () => {
  it('retire une ligne, y compris la dernière, et refuse une ligne inconnue', () => {
    const source = makeProgram();
    const snapshot = JSON.stringify(source);
    const removed = removeSessionExercise([source], 'prog-a', 'session-1', 'ex-1', NOW + 100);
    expect(removed.ok).toBe(true);
    if (!removed.ok) return;
    expect(removed.program?.sessions[0].exercises.map((row) => row.id)).toEqual(['ex-2']);
    expect(removed.program?.updatedAt).toBe(NOW + 100);

    const emptied = removeSessionExercise(
      removed.programs,
      'prog-a',
      'session-1',
      'ex-2',
      NOW + 200
    );
    expect(emptied.ok).toBe(true);
    if (!emptied.ok) return;
    expect(emptied.program?.sessions[0].exercises).toEqual([]);

    expect(removeSessionExercise([source], 'prog-a', 'session-1', 'absente', NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.sessionExerciseNotFound,
    });
    expect(removeSessionExercise([source], PRESET_PROGRAM_ID, 'session-1', 'ex-1', NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.presetReadOnly,
    });
    expectNoMutation([source], snapshot);
  });

  it('réordonne vers le haut ou le bas et ignore les bornes sans changer updatedAt', () => {
    const source = makeProgram({
      sessions: [
        {
          id: 'session-1',
          name: 'Séance A',
          exercises: [makeRow('ex-1', 'pompes'), makeRow('ex-2', 'squat'), makeRow('ex-3', 'curl')],
        },
      ],
    });
    const down = moveSessionExercise([source], 'prog-a', 'session-1', 'ex-1', 'down', NOW + 100);
    expect(down.ok).toBe(true);
    if (!down.ok) return;
    expect(down.program?.sessions[0].exercises.map((row) => row.id)).toEqual([
      'ex-2',
      'ex-1',
      'ex-3',
    ]);
    expect(down.program?.updatedAt).toBe(NOW + 100);

    const up = moveSessionExercise(down.programs, 'prog-a', 'session-1', 'ex-1', 'up', NOW + 200);
    expect(up.ok).toBe(true);
    if (!up.ok) return;
    expect(up.program?.sessions[0].exercises.map((row) => row.id)).toEqual([
      'ex-1',
      'ex-2',
      'ex-3',
    ]);

    const topNoop = moveSessionExercise([source], 'prog-a', 'session-1', 'ex-1', 'up', NOW + 300);
    expect(topNoop.ok).toBe(true);
    if (topNoop.ok) expect(topNoop.program?.updatedAt).toBe(NOW);
    const bottomNoop = moveSessionExercise(
      [source],
      'prog-a',
      'session-1',
      'ex-3',
      'down',
      NOW + 400
    );
    expect(bottomNoop.ok).toBe(true);
    if (bottomNoop.ok) expect(bottomNoop.program?.updatedAt).toBe(NOW);

    expect(moveSessionExercise([source], 'prog-a', 'session-1', 'absente', 'up', NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.sessionExerciseNotFound,
    });
  });

  it('met à jour séries, répétitions et repos avec validation atomique', () => {
    const source = makeProgram();
    const snapshot = JSON.stringify(source);
    const updated = updateSessionExercise(
      [source],
      'prog-a',
      'session-1',
      'ex-1',
      { sets: 5, reps: '  10-12  ', rest: 120 },
      NOW + 100
    );
    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    expect(updated.program?.sessions[0].exercises[0]).toEqual({
      id: 'ex-1',
      exerciseId: 'pompes',
      sets: 5,
      reps: '10-12',
      rest: 120,
    });
    expect(updated.program?.sessions[0].exercises[1].sets).toBe(3);
    expect(updated.program?.updatedAt).toBe(NOW + 100);

    expect(
      updateSessionExercise([source], 'prog-a', 'session-1', 'ex-1', { sets: 0 }, NOW)
    ).toEqual({ ok: false, error: PROGRAM_ERRORS.exerciseSetsOutOfRange });
    expect(
      updateSessionExercise([source], 'prog-a', 'session-1', 'ex-1', { sets: 11 }, NOW)
    ).toEqual({ ok: false, error: PROGRAM_ERRORS.exerciseSetsOutOfRange });
    expect(
      updateSessionExercise([source], 'prog-a', 'session-1', 'ex-1', { sets: 1.5 }, NOW)
    ).toEqual({ ok: false, error: PROGRAM_ERRORS.exerciseSetsOutOfRange });
    expect(
      updateSessionExercise([source], 'prog-a', 'session-1', 'ex-1', { reps: '  ' }, NOW)
    ).toEqual({ ok: false, error: PROGRAM_ERRORS.exerciseRepsRequired });
    expect(
      updateSessionExercise([source], 'prog-a', 'session-1', 'ex-1', { reps: 'x'.repeat(31) }, NOW)
    ).toEqual({ ok: false, error: PROGRAM_ERRORS.exerciseRepsTooLong });
    expect(
      updateSessionExercise([source], 'prog-a', 'session-1', 'ex-1', { rest: -1 }, NOW)
    ).toEqual({ ok: false, error: PROGRAM_ERRORS.exerciseRestOutOfRange });
    expect(
      updateSessionExercise([source], 'prog-a', 'session-1', 'ex-1', { rest: 301 }, NOW)
    ).toEqual({ ok: false, error: PROGRAM_ERRORS.exerciseRestOutOfRange });
    expect(
      updateSessionExercise([source], 'prog-a', 'session-1', 'ex-1', { sets: 5, rest: 301 }, NOW)
    ).toEqual({ ok: false, error: PROGRAM_ERRORS.exerciseRestOutOfRange });
    expect(
      updateSessionExercise([source], 'prog-a', 'session-1', 'absente', { sets: 5 }, NOW)
    ).toEqual({ ok: false, error: PROGRAM_ERRORS.sessionExerciseNotFound });
    expectNoMutation([source], snapshot);

    const noop = updateSessionExercise(
      [source],
      'prog-a',
      'session-1',
      'ex-1',
      { sets: 4, reps: ' 8-15 ', rest: 90 },
      NOW + 500
    );
    expect(noop.ok).toBe(true);
    if (noop.ok) expect(noop.program?.updatedAt).toBe(NOW);
  });

  it('remplace un exercice par un autre du catalogue en conservant ses réglages', () => {
    const source = makeProgram();
    const snapshot = JSON.stringify(source);
    const replaced = replaceSessionExercise(
      [source],
      'prog-a',
      'session-1',
      'ex-1',
      'burpees',
      NOW + 100
    );
    expect(replaced.ok).toBe(true);
    if (!replaced.ok) return;
    expect(replaced.program?.sessions[0].exercises[0]).toEqual({
      id: 'ex-1',
      exerciseId: 'burpees',
      sets: 4,
      reps: '8-15',
      rest: 90,
    });
    expect(
      replaceSessionExercise([source], 'prog-a', 'session-1', 'ex-1', 'inexistant', NOW)
    ).toEqual({ ok: false, error: PROGRAM_ERRORS.exerciseCatalogNotFound });
    expect(replaceSessionExercise([source], 'prog-a', 'session-1', 'ex-1', 'squat', NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.exerciseAlreadyInSession,
    });
    expect(
      replaceSessionExercise([source], 'prog-a', 'session-1', 'absente', 'burpees', NOW)
    ).toEqual({ ok: false, error: PROGRAM_ERRORS.sessionExerciseNotFound });
    expectNoMutation([source], snapshot);
  });
});

describe('enregistrement atomique d’une séance éditée', () => {
  it('valide et normalise nom, lignes et réglages', () => {
    const source = makeProgram();
    const result = saveSession(
      [source],
      'prog-a',
      'session-1',
      {
        name: '  Nouveau nom  ',
        exercises: [
          { id: 'ex-1', exerciseId: 'burpees', sets: 5, reps: '  12-15  ', rest: 75 },
          { id: 'ex-9', exerciseId: 'curl', sets: 2, reps: 'max', rest: 0 },
        ],
      },
      NOW + 1000
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.program?.sessions[0]).toEqual({
      id: 'session-1',
      name: 'Nouveau nom',
      exercises: [
        { id: 'ex-1', exerciseId: 'burpees', sets: 5, reps: '12-15', rest: 75 },
        { id: 'ex-9', exerciseId: 'curl', sets: 2, reps: 'max', rest: 0 },
      ],
    });
    expect(result.program?.updatedAt).toBe(NOW + 1000);
    expect(customProgramSchema.safeParse(result.program).success).toBe(true);
    expect(source.sessions[0].name).toBe('Séance A');
  });

  it('accepte une séance vide et ne change pas updatedAt si rien ne change', () => {
    const source = makeProgram();
    const emptied = saveSession(
      [source],
      'prog-a',
      'session-1',
      { name: 'Séance A', exercises: [] },
      NOW + 100
    );
    expect(emptied.ok).toBe(true);
    if (!emptied.ok) return;
    expect(emptied.program?.sessions[0].exercises).toEqual([]);

    const unchanged = saveSession(
      [source],
      'prog-a',
      'session-1',
      { name: 'Séance A', exercises: source.sessions[0].exercises },
      NOW + 200
    );
    expect(unchanged.ok).toBe(true);
    if (unchanged.ok) expect(unchanged.program?.updatedAt).toBe(NOW);
  });

  it('refuse toutes les erreurs sans mutation partielle', () => {
    const source = makeProgram();
    const snapshot = JSON.stringify(source);
    const base = { name: 'Séance A', exercises: [makeRow('ex-1', 'pompes')] };

    expect(saveSession([source], 'prog-a', 'session-1', { ...base, name: ' ' }, NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.sessionNameRequired,
    });
    expect(
      saveSession([source], 'prog-a', 'session-1', { ...base, name: 'Séance B' }, NOW)
    ).toEqual({ ok: false, error: PROGRAM_ERRORS.sessionNameDuplicate });
    expect(
      saveSession(
        [source],
        'prog-a',
        'session-1',
        {
          ...base,
          exercises: Array.from({ length: MAX_EXERCISES_PER_SESSION + 1 }, (_, index) =>
            makeRow(`ex-${index + 1}`, 'pompes')
          ),
        },
        NOW
      )
    ).toEqual({ ok: false, error: PROGRAM_ERRORS.maxExercises });
    expect(
      saveSession(
        [source],
        'prog-a',
        'session-1',
        { ...base, exercises: [makeRow('ex-1', 'inexistant')] },
        NOW
      )
    ).toEqual({ ok: false, error: PROGRAM_ERRORS.exerciseCatalogNotFound });
    expect(
      saveSession(
        [source],
        'prog-a',
        'session-1',
        { ...base, exercises: [makeRow('ex-1', 'pompes', { sets: 0 })] },
        NOW
      )
    ).toEqual({ ok: false, error: PROGRAM_ERRORS.exerciseSetsOutOfRange });
    expect(
      saveSession(
        [source],
        'prog-a',
        'session-1',
        { ...base, exercises: [makeRow('ex-1', 'pompes', { reps: '' })] },
        NOW
      )
    ).toEqual({ ok: false, error: PROGRAM_ERRORS.exerciseRepsRequired });
    expect(
      saveSession(
        [source],
        'prog-a',
        'session-1',
        { ...base, exercises: [makeRow('ex-1', 'pompes', { rest: 301 })] },
        NOW
      )
    ).toEqual({ ok: false, error: PROGRAM_ERRORS.exerciseRestOutOfRange });
    expect(
      saveSession(
        [source],
        'prog-a',
        'session-1',
        { ...base, exercises: [makeRow('ex-1', 'pompes'), makeRow('ex-1', 'squat')] },
        NOW
      )
    ).toEqual({ ok: false, error: PROGRAM_ERRORS.sessionExerciseIdDuplicate });
    expect(
      saveSession(
        [source],
        'prog-a',
        'session-1',
        { ...base, exercises: [makeRow('ex-1', 'pompes'), makeRow('ex-2', 'pompes')] },
        NOW
      )
    ).toEqual({ ok: false, error: PROGRAM_ERRORS.exerciseAlreadyInSession });
    expect(saveSession([source], PRESET_PROGRAM_ID, 'session-1', base, NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.presetReadOnly,
    });
    expect(saveSession([source], 'absent', 'session-1', base, NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.programNotFound,
    });
    expect(saveSession([source], 'prog-a', 'absente', base, NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.sessionNotFound,
    });
    expectNoMutation([source], snapshot);
  });
});
