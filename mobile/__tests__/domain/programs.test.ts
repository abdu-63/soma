import {
  MAX_EXERCISES_PER_SESSION,
  MAX_PROGRAM_NAME_LENGTH,
  MAX_SESSIONS_PER_PROGRAM,
  MAX_USER_PROGRAMS,
  PRESET_PROGRAM_ID,
  PROGRAM_ERRORS,
  addSession,
  appStateSchema,
  countProgramExercises,
  countProgramSets,
  createProgram,
  customProgramSchema,
  defaultAppState,
  deleteProgram,
  deleteSession,
  duplicateProgram,
  duplicateSession,
  findResolvedProgram,
  moveProgram,
  moveSession,
  reconcileProgramSelection,
  renameProgram,
  resolvePresetProgram,
  resolvePrograms,
  saveSession,
  suggestProgramName,
  suggestSessionName,
  validateProgramName,
  validateSessionName,
} from '../../src/domain';
import { GYM_EXERCISES, PPL_PROGRAM_ID, PPL_PROGRAM_NAME } from '../../src/domain';
import type { CustomProgram } from '../../src/domain';

const NOW = Date.UTC(2026, 11, 25, 18, 0, 0);

function makeExerciseRow(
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

function makeCustomProgram(overrides: Partial<CustomProgram> = {}): CustomProgram {
  return {
    id: 'prog-test',
    name: 'Programme test',
    sessions: [
      {
        id: 'session-1',
        name: 'Séance A',
        exercises: [makeExerciseRow('ex-1', 'pompes', { sets: 4, reps: '8-15', rest: 90 })],
      },
    ],
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function makeProgramAt(index: number): CustomProgram {
  return makeCustomProgram({
    id: `prog-${index}`,
    name: `Programme ${index}`,
    updatedAt: NOW + index,
  });
}

describe('programme prédéfini Push / Pull maison', () => {
  it('est résolu depuis PROGRAM avec quatre séances Push / Pull', () => {
    const preset = resolvePresetProgram()!;

    expect(preset.id).toBe('full-body-maison');
    expect(preset.name).toBe('Push / Pull maison');
    expect(preset.kind).toBe('preset');
    expect(preset.createdAt).toBeNull();
    expect(preset.updatedAt).toBeNull();
    expect(preset.sessions.map((session) => session.id)).toEqual(['A', 'B', 'C', 'D']);
    expect(preset.sessions.map((session) => session.name)).toEqual([
      'Push A',
      'Pull A',
      'Push B',
      'Pull B',
    ]);
    expect(preset.sessions.map((session) => session.exercises.length)).toEqual([7, 7, 7, 6]);
    expect(countProgramExercises(preset)).toBe(27);
    expect(countProgramSets(preset)).toBe(86);

    const first = preset.sessions[0].exercises[0];
    expect(first).toEqual({
      id: 'A:push-up',
      exerciseId: 'push-up',
      sets: 4,
      reps: '8-15',
      rest: 90,
    });
  });

  it('place toujours les programmes prédéfinis en tête de la liste unifiée', () => {
    const custom = makeCustomProgram();
    const list = resolvePrograms([custom]);

    expect(list.map((program) => program.id)).toEqual([
      PRESET_PROGRAM_ID,
      PPL_PROGRAM_ID,
      custom.id,
    ]);
    expect(list[0].kind).toBe('preset');
    expect(list[1].kind).toBe('preset');
    expect(list[2].kind).toBe('custom');
    expect(findResolvedProgram(PRESET_PROGRAM_ID, [custom])?.name).toBe('Push / Pull maison');
    expect(findResolvedProgram(PPL_PROGRAM_ID, [custom])?.name).toBe(PPL_PROGRAM_NAME);
    expect(findResolvedProgram('inconnu', [custom])).toBeNull();
  });

  it('résout PPL salle : 6 séances, 3 de base puis 2e rotation pour la variante 6 jours', () => {
    const ppl = resolvePresetProgram(PPL_PROGRAM_ID)!;

    expect(ppl.id).toBe('ppl-salle');
    expect(ppl.name).toBe('PPL salle');
    expect(ppl.kind).toBe('preset');
    expect(ppl.sessions.map((session) => session.id)).toEqual([
      'push-a',
      'pull-a',
      'legs-a',
      'push-b',
      'pull-b',
      'legs-b',
    ]);
    expect(ppl.sessions.map((session) => session.name)).toEqual([
      'Push A',
      'Pull A',
      'Legs A',
      'Push B',
      'Pull B',
      'Legs B',
    ]);
    expect(ppl.sessions.map((session) => session.exercises.length)).toEqual([6, 7, 6, 6, 7, 7]);
    expect(countProgramExercises(ppl)).toBe(39);
    expect(countProgramSets(ppl)).toBeGreaterThan(100);

    const exerciseIds = new Set(
      ppl.sessions.flatMap((session) => session.exercises.map((exercise) => exercise.exerciseId))
    );
    const catalogExerciseIds = new Set(GYM_EXERCISES.map((exercise) => exercise.id));
    // Tous les exercices de salle du PPL viennent du catalogue, et tout le catalogue de salle est utilisé.
    const reusedIds = [
      'lateral-raise',
      'developpe-epaules-halteres',
      'hammer-curl',
      'hanging-knee-raise',
      'hip-thrust',
    ];
    exerciseIds.forEach((exerciseId) => {
      expect(catalogExerciseIds.has(exerciseId) || reusedIds.includes(exerciseId)).toBe(true);
    });
    catalogExerciseIds.forEach((exerciseId) => expect(exerciseIds.has(exerciseId)).toBe(true));
  });
});

describe('validation des noms', () => {
  it('exige un nom de programme non vide et borné à 60 caractères', () => {
    expect(validateProgramName('   ')).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.programNameRequired,
    });
    expect(validateProgramName('a'.repeat(MAX_PROGRAM_NAME_LENGTH + 1))).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.programNameTooLong,
    });
    expect(validateProgramName('  Poussée  ')).toEqual({ ok: true, name: 'Poussée' });
    expect(validateProgramName('a'.repeat(MAX_PROGRAM_NAME_LENGTH))).toEqual({
      ok: true,
      name: 'a'.repeat(MAX_PROGRAM_NAME_LENGTH),
    });
  });

  it('valide aussi les noms de séance', () => {
    expect(validateSessionName('')).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.sessionNameRequired,
    });
    expect(validateSessionName('x'.repeat(61))).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.sessionNameTooLong,
    });
    expect(validateSessionName('  Jambes  ')).toEqual({ ok: true, name: 'Jambes' });
  });

  it('propose des noms libres pour les programmes et les séances', () => {
    const programs = [
      makeCustomProgram({ id: 'p1', name: 'Nouveau programme' }),
      makeCustomProgram({ id: 'p2', name: 'nouveau programme 2' }),
    ];
    expect(suggestProgramName([])).toBe('Nouveau programme');
    expect(suggestProgramName(programs)).toBe('Nouveau programme 3');
    expect(suggestSessionName([])).toBe('Séance A');
    expect(suggestSessionName([{ name: 'Séance A' }, { name: 'Séance B' }])).toBe('Séance C');
    expect(suggestSessionName([{ name: 'Séance A' }, { name: 'Séance C' }])).toBe('Séance B');
  });
});

describe('création de programme', () => {
  it('crée un programme avec une séance vide et des dates stables', () => {
    const result = createProgram([], '  Haut du corps  ', NOW);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.programs).toHaveLength(1);
    expect(result.program).toEqual({
      id: expect.stringMatching(/^prog-/),
      name: 'Haut du corps',
      sessions: [{ id: 'session-1', name: 'Séance A', exercises: [] }],
      createdAt: NOW,
      updatedAt: NOW,
    });
    expect(
      appStateSchema.safeParse({ ...defaultAppState(), programs: result.programs }).success
    ).toBe(true);
  });

  it('refuse un nom vide ou trop long sans muter la liste', () => {
    const programs = [makeCustomProgram()];
    expect(createProgram(programs, '', NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.programNameRequired,
    });
    expect(createProgram(programs, 'a'.repeat(61), NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.programNameTooLong,
    });
    expect(programs).toHaveLength(1);
  });

  it('génère des identifiants uniques même à la même milliseconde', () => {
    const first = createProgram([], 'Un', NOW);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const second = createProgram(first.programs, 'Deux', NOW);
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.programs[1].id).not.toBe(first.programs[0].id);
  });

  it('refuse au-delà du nombre maximal de programmes personnalisés', () => {
    const programs = Array.from({ length: MAX_USER_PROGRAMS }, (_, index) => makeProgramAt(index));
    expect(createProgram(programs, 'Un de trop', NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.maxPrograms,
    });
    expect(duplicateProgram(programs, PRESET_PROGRAM_ID, NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.maxPrograms,
    });
  });
});

describe('duplication de programme', () => {
  it('duplique le prédéfini en copie personnalisée modifiable', () => {
    const result = duplicateProgram([], PRESET_PROGRAM_ID, NOW);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const copy = result.programs[0];
    expect(copy.id).not.toBe(PRESET_PROGRAM_ID);
    expect(copy.name).toBe('Push / Pull maison (copie)');
    expect(copy.createdAt).toBe(NOW);
    expect(copy.updatedAt).toBe(NOW);
    expect(copy.sessions.map((session) => session.id)).toEqual([
      'session-1',
      'session-2',
      'session-3',
      'session-4',
    ]);
    expect(copy.sessions.map((session) => session.name)).toEqual([
      'Push A',
      'Pull A',
      'Push B',
      'Pull B',
    ]);
    expect(copy.sessions.map((session) => session.exercises.length)).toEqual([7, 7, 7, 6]);
    expect(copy.sessions[0].exercises[0]).toEqual({
      id: 'ex-1',
      exerciseId: 'push-up',
      sets: 4,
      reps: '8-15',
      rest: 90,
    });
    expect(customProgramSchema.safeParse(copy).success).toBe(true);
  });

  it('duplique un programme personnalisé avec de nouveaux identifiants de séances et de lignes', () => {
    const source = makeCustomProgram({
      id: 'prog-a',
      name: 'Bras',
      sessions: [
        {
          id: 'session-1',
          name: 'Séance A',
          exercises: [makeExerciseRow('ex-1', 'curl'), makeExerciseRow('ex-2', 'curl-marteau')],
        },
        { id: 'session-3', name: 'Séance B', exercises: [] },
      ],
    });
    const result = duplicateProgram([source], 'prog-a', NOW + 500);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const copy = result.programs[1];
    expect(copy.id).not.toBe(source.id);
    expect(copy.name).toBe('Bras (copie)');
    expect(copy.sessions.map((session) => session.id)).toEqual(['session-1', 'session-2']);
    expect(copy.sessions[0].exercises.map((exercise) => exercise.id)).toEqual(['ex-1', 'ex-2']);
    expect(copy.sessions[0].exercises.map((exercise) => exercise.exerciseId)).toEqual([
      'curl',
      'curl-marteau',
    ]);
    expect(result.programs[0]).toBe(source);
  });

  it('tronque le nom de la copie à 60 caractères et refuse un programme inconnu', () => {
    const source = makeCustomProgram({ id: 'prog-long', name: 'x'.repeat(58) });
    const result = duplicateProgram([source], 'prog-long', NOW);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.programs[1].name.length).toBeLessThanOrEqual(MAX_PROGRAM_NAME_LENGTH);
    expect(result.programs[1].name.endsWith('(copie)')).toBe(true);
    expect(duplicateProgram([source], 'absent', NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.programNotFound,
    });
  });
});

describe('renommage et suppression de programme', () => {
  it('renomme un programme personnalisé et met à jour updatedAt', () => {
    const source = makeCustomProgram({
      id: 'prog-a',
      createdAt: NOW - 1000,
      updatedAt: NOW - 1000,
    });
    const result = renameProgram([source], 'prog-a', '  Dos  ', NOW);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.program).toMatchObject({
      name: 'Dos',
      createdAt: NOW - 1000,
      updatedAt: NOW,
    });
    expect(result.programs[0].name).toBe('Dos');
    expect(renameProgram([source], 'prog-a', '   ', NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.programNameRequired,
    });
    expect(renameProgram([source], 'prog-a', 'a'.repeat(61), NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.programNameTooLong,
    });
  });

  it('interdit de renommer ou supprimer le programme prédéfini', () => {
    expect(renameProgram([], PRESET_PROGRAM_ID, 'Autre', NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.presetNotRenamable,
    });
    expect(deleteProgram([], PRESET_PROGRAM_ID)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.presetNotDeletable,
    });
  });

  it('supprime uniquement le programme personnalisé ciblé', () => {
    const first = makeProgramAt(1);
    const second = makeProgramAt(2);
    const result = deleteProgram([first, second], second.id);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.programs).toEqual([first]);
    expect(deleteProgram([first], 'absent')).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.programNotFound,
    });
    expect(renameProgram([first], 'absent', 'Nouveau', NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.programNotFound,
    });
  });
});

describe('séances : ajout, duplication, suppression et réordonnancement', () => {
  it('ajoute une séance vide dans la limite de 10 séances', () => {
    const source = makeCustomProgram({ id: 'prog-a' });
    const added = addSession([source], 'prog-a', NOW + 1000);
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    expect(
      added.program?.sessions.map((session) => ({ id: session.id, name: session.name }))
    ).toEqual([
      { id: 'session-1', name: 'Séance A' },
      { id: 'session-2', name: 'Séance B' },
    ]);
    expect(added.program?.updatedAt).toBe(NOW + 1000);

    const fullSessions = Array.from({ length: MAX_SESSIONS_PER_PROGRAM }, (_, index) => ({
      id: `session-${index + 1}`,
      name: `Séance ${index + 1}`,
      exercises: [],
    }));
    expect(
      addSession([makeCustomProgram({ id: 'prog-full', sessions: fullSessions })], 'prog-full', NOW)
    ).toEqual({ ok: false, error: PROGRAM_ERRORS.maxSessions });
    expect(addSession([source], PRESET_PROGRAM_ID, NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.presetReadOnly,
    });
  });

  it('duplique une séance juste après elle avec de nouvelles lignes', () => {
    const source = makeCustomProgram({
      id: 'prog-a',
      sessions: [
        {
          id: 'session-1',
          name: 'Séance A',
          exercises: [makeExerciseRow('ex-1', 'pompes')],
        },
        { id: 'session-2', name: 'Séance B', exercises: [] },
      ],
    });
    const result = duplicateSession([source], 'prog-a', 'session-1', NOW + 500);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const sessions = result.program?.sessions ?? [];
    expect(sessions.map((session) => session.id)).toEqual(['session-1', 'session-3', 'session-2']);
    expect(sessions[1].name).toBe('Séance A (copie)');
    expect(sessions[1].exercises).toEqual([
      { id: 'ex-1', exerciseId: 'pompes', sets: 3, reps: '10-12', rest: 60 },
    ]);
    expect(sessions[1].exercises[0]).not.toBe(source.sessions[0].exercises[0]);
    expect(duplicateSession([source], 'prog-a', 'absente', NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.sessionNotFound,
    });
    expect(duplicateSession([source], PRESET_PROGRAM_ID, 'A', NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.presetReadOnly,
    });
  });

  it('refuse de dupliquer ou ajouter une séance au-delà de 10 séances', () => {
    const sessions = Array.from({ length: MAX_SESSIONS_PER_PROGRAM }, (_, index) => ({
      id: `session-${index + 1}`,
      name: `Séance ${index + 1}`,
      exercises: [],
    }));
    const full = makeCustomProgram({ id: 'prog-full', sessions });
    expect(duplicateSession([full], 'prog-full', 'session-1', NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.maxSessions,
    });
  });

  it('génère des noms de copies uniques et permet d’enregistrer la copie sans changer son nom', () => {
    const source = makeCustomProgram({
      id: 'prog-a',
      sessions: [
        {
          id: 'session-1',
          name: 'Séance A',
          exercises: [makeExerciseRow('ex-1', 'pompes')],
        },
        { id: 'session-2', name: 'Séance B', exercises: [] },
      ],
    });
    const first = duplicateSession([source], 'prog-a', 'session-1', NOW + 100);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const second = duplicateSession(first.programs, 'prog-a', 'session-1', NOW + 200);
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    const sessions = second.program?.sessions ?? [];
    expect(sessions.map((session) => session.name)).toEqual([
      'Séance A',
      'Séance A (copie 2)',
      'Séance A (copie)',
      'Séance B',
    ]);
    const third = duplicateSession(second.programs, 'prog-a', 'session-1', NOW + 300);
    expect(third.ok).toBe(true);
    if (!third.ok) return;
    expect(third.program?.sessions[1].name).toBe('Séance A (copie 3)');

    const copy = sessions[1];
    expect(copy).toBeDefined();
    if (!copy) return;
    const saved = saveSession(
      second.programs,
      'prog-a',
      copy.id,
      { name: copy.name, exercises: copy.exercises },
      NOW + 400
    );
    expect(saved.ok).toBe(true);
  });

  it('ignore la casse et les espaces dans les noms de copies existants', () => {
    const source = makeCustomProgram({
      id: 'prog-a',
      sessions: [
        { id: 'session-1', name: 'Séance A', exercises: [] },
        { id: 'session-2', name: '  séance a (COPIE) ', exercises: [] },
      ],
    });
    const result = duplicateSession([source], 'prog-a', 'session-1', NOW);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.program?.sessions[1].name).toBe('Séance A (copie 2)');
  });

  it('supprime une séance sauf la dernière du programme', () => {
    const source = makeCustomProgram({
      id: 'prog-a',
      sessions: [
        { id: 'session-1', name: 'Séance A', exercises: [] },
        { id: 'session-2', name: 'Séance B', exercises: [] },
      ],
    });
    const result = deleteSession([source], 'prog-a', 'session-2', NOW + 1000);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.program?.sessions.map((session) => session.id)).toEqual(['session-1']);
    expect(result.program?.updatedAt).toBe(NOW + 1000);

    expect(deleteSession(result.programs, 'prog-a', 'session-1', NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.lastSession,
    });
    expect(deleteSession([source], 'prog-a', 'absente', NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.sessionNotFound,
    });
    expect(deleteSession([source], PRESET_PROGRAM_ID, 'A', NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.presetReadOnly,
    });
  });

  it('réordonne les séances avec up/down et ignore les bornes sans changer updatedAt', () => {
    const source = makeCustomProgram({
      id: 'prog-a',
      updatedAt: NOW,
      sessions: [
        { id: 'session-1', name: 'Séance A', exercises: [] },
        { id: 'session-2', name: 'Séance B', exercises: [] },
        { id: 'session-3', name: 'Séance C', exercises: [] },
      ],
    });

    const down = moveSession([source], 'prog-a', 'session-1', 'down', NOW + 2000);
    expect(down.ok).toBe(true);
    if (!down.ok) return;
    expect(down.program?.sessions.map((session) => session.id)).toEqual([
      'session-2',
      'session-1',
      'session-3',
    ]);
    expect(down.program?.updatedAt).toBe(NOW + 2000);

    const up = moveSession(down.programs, 'prog-a', 'session-1', 'up', NOW + 3000);
    expect(up.ok).toBe(true);
    if (!up.ok) return;
    expect(up.program?.sessions.map((session) => session.id)).toEqual([
      'session-1',
      'session-2',
      'session-3',
    ]);

    const topNoop = moveSession([source], 'prog-a', 'session-1', 'up', NOW + 4000);
    expect(topNoop.ok).toBe(true);
    if (!topNoop.ok) return;
    expect(topNoop.program?.sessions.map((session) => session.id)).toEqual([
      'session-1',
      'session-2',
      'session-3',
    ]);
    expect(topNoop.program?.updatedAt).toBe(NOW);

    const bottomNoop = moveSession([source], 'prog-a', 'session-3', 'down', NOW + 5000);
    expect(bottomNoop.ok).toBe(true);
    if (!bottomNoop.ok) return;
    expect(bottomNoop.program?.updatedAt).toBe(NOW);

    expect(moveSession([source], PRESET_PROGRAM_ID, 'A', 'down', NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.presetReadOnly,
    });
    expect(moveSession([source], 'prog-a', 'absente', 'up', NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.sessionNotFound,
    });
  });
});

describe('sélection de programme cohérente', () => {
  const program = makeCustomProgram({
    id: 'prog-a',
    sessions: [
      { id: 'session-1', name: 'Séance A', exercises: [] },
      { id: 'session-2', name: 'Séance B', exercises: [] },
    ],
  });

  it('résout la sélection prédéfinie ou personnalisée', () => {
    expect(reconcileProgramSelection([program], PRESET_PROGRAM_ID, 'session-1')).toEqual({
      selectedProgramId: PRESET_PROGRAM_ID,
      selectedProgramSessionId: null,
    });
    expect(reconcileProgramSelection([program], 'prog-a', 'session-2')).toEqual({
      selectedProgramId: 'prog-a',
      selectedProgramSessionId: 'session-2',
    });
  });

  it('réordonne les programmes personnalisés et respecte l’ordre dans resolvePrograms', () => {
    const first = makeProgramAt(1);
    const second = makeProgramAt(2);
    const third = makeProgramAt(3);

    const movedDown = moveProgram([first, second, third], 'prog-1', 'down', NOW + 100);
    expect(movedDown.ok).toBe(true);
    if (!movedDown.ok) return;
    expect(movedDown.programs.map((item) => item.id)).toEqual(['prog-2', 'prog-1', 'prog-3']);
    expect(movedDown.program?.updatedAt).toBe(NOW + 100);
    expect(resolvePrograms(movedDown.programs).map((item) => item.id)).toEqual([
      PRESET_PROGRAM_ID,
      PPL_PROGRAM_ID,
      'prog-2',
      'prog-1',
      'prog-3',
    ]);

    const movedUp = moveProgram(movedDown.programs, 'prog-3', 'up', NOW + 200);
    expect(movedUp.ok).toBe(true);
    if (!movedUp.ok) return;
    expect(movedUp.programs.map((item) => item.id)).toEqual(['prog-2', 'prog-3', 'prog-1']);

    const topNoop = moveProgram([first, second], 'prog-1', 'up', NOW + 300);
    expect(topNoop.ok).toBe(true);
    if (!topNoop.ok) return;
    expect(topNoop.programs.map((item) => item.id)).toEqual(['prog-1', 'prog-2']);
    expect(topNoop.program?.updatedAt).toBe(NOW + 1);

    const bottomNoop = moveProgram([first, second], 'prog-2', 'down', NOW + 400);
    expect(bottomNoop.ok).toBe(true);
    if (!bottomNoop.ok) return;
    expect(bottomNoop.programs.map((item) => item.id)).toEqual(['prog-1', 'prog-2']);
    expect(bottomNoop.program?.updatedAt).toBe(NOW + 2);

    expect(moveProgram([first], PRESET_PROGRAM_ID, 'down', NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.presetReadOnly,
    });
    expect(moveProgram([first], 'absent', 'up', NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.programNotFound,
    });
  });

  it('retombe sur le prédéfini ou la première séance si la cible a disparu', () => {
    expect(reconcileProgramSelection([program], 'prog-supprime', 'session-1')).toEqual({
      selectedProgramId: PRESET_PROGRAM_ID,
      selectedProgramSessionId: null,
    });
    expect(reconcileProgramSelection([program], 'prog-a', 'session-supprimee')).toEqual({
      selectedProgramId: 'prog-a',
      selectedProgramSessionId: 'session-1',
    });
    expect(reconcileProgramSelection([program], 'prog-a', null)).toEqual({
      selectedProgramId: 'prog-a',
      selectedProgramSessionId: 'session-1',
    });
  });
});

describe('schémas Zod des programmes', () => {
  it('accepte un programme valide et borne les champs', () => {
    const valid = makeCustomProgram();
    expect(customProgramSchema.safeParse(valid).success).toBe(true);
    expect(customProgramSchema.safeParse({ ...valid, id: PRESET_PROGRAM_ID }).success).toBe(false);
    expect(customProgramSchema.safeParse({ ...valid, name: '   ' }).success).toBe(false);
    expect(customProgramSchema.safeParse({ ...valid, name: 'x'.repeat(61) }).success).toBe(false);
    expect(customProgramSchema.safeParse({ ...valid, sessions: [] }).success).toBe(false);
    expect(
      customProgramSchema.safeParse({
        ...valid,
        sessions: [{ id: 'session-1', name: 'Séance A', exercises: [] }],
      }).success
    ).toBe(true);
    expect(
      customProgramSchema.safeParse({
        ...valid,
        sessions: Array.from({ length: 11 }, (_, index) => ({
          id: `session-${index + 1}`,
          name: `Séance ${index + 1}`,
          exercises: [],
        })),
      }).success
    ).toBe(false);
  });

  it('rejette séries, repos, exercices et identifiants dupliqués invalides', () => {
    const base = makeCustomProgram();
    const withExercise = (overrides: Record<string, unknown>) =>
      customProgramSchema.safeParse({
        ...base,
        sessions: [
          {
            id: 'session-1',
            name: 'Séance A',
            exercises: [{ ...makeExerciseRow('ex-1', 'pompes'), ...overrides }],
          },
        ],
      }).success;

    expect(withExercise({ sets: 0 })).toBe(false);
    expect(withExercise({ sets: 11 })).toBe(false);
    expect(withExercise({ rest: -1 })).toBe(false);
    expect(withExercise({ rest: 301 })).toBe(false);
    expect(withExercise({ reps: '' })).toBe(false);
    expect(withExercise({ reps: 'x'.repeat(31) })).toBe(false);
    expect(withExercise({ exerciseId: 'exercice-retire' })).toBe(true);

    expect(
      customProgramSchema.safeParse({
        ...base,
        sessions: [
          {
            id: 'session-1',
            name: 'Séance A',
            exercises: Array.from({ length: MAX_EXERCISES_PER_SESSION + 1 }, (_, index) =>
              makeExerciseRow(`ex-${index + 1}`, 'pompes')
            ),
          },
        ],
      }).success
    ).toBe(false);

    expect(
      customProgramSchema.safeParse({
        ...base,
        sessions: [
          { id: 'session-1', name: 'A', exercises: [] },
          { id: 'session-1', name: 'B', exercises: [] },
        ],
      }).success
    ).toBe(false);

    expect(
      customProgramSchema.safeParse({
        ...base,
        sessions: [
          {
            id: 'session-1',
            name: 'A',
            exercises: [makeExerciseRow('ex-1', 'pompes'), makeExerciseRow('ex-1', 'squat')],
          },
        ],
      }).success
    ).toBe(false);
  });

  it('valide la sélection personnalisée dans AppState et refuse les incohérences', () => {
    const base = defaultAppState();
    const program = makeCustomProgram({ id: 'prog-a' });
    const withProgram = { ...base, programs: [program] };

    expect(
      appStateSchema.safeParse({
        ...withProgram,
        selectedProgramId: 'prog-a',
        selectedProgramSessionId: 'session-1',
      }).success
    ).toBe(true);
    expect(
      appStateSchema.safeParse({
        ...withProgram,
        selectedProgramId: 'prog-a',
        selectedProgramSessionId: null,
      }).success
    ).toBe(false);
    expect(
      appStateSchema.safeParse({
        ...withProgram,
        selectedProgramId: 'prog-a',
        selectedProgramSessionId: 'absente',
      }).success
    ).toBe(false);
    expect(
      appStateSchema.safeParse({
        ...base,
        selectedProgramId: 'absent',
        selectedProgramSessionId: null,
      }).success
    ).toBe(false);
    expect(
      appStateSchema.safeParse({
        ...withProgram,
        selectedProgramId: PRESET_PROGRAM_ID,
        selectedProgramSessionId: 'session-1',
      }).success
    ).toBe(false);
  });

  it('applique les valeurs par défaut du schéma pour un état v3 sans programmes', () => {
    const parsed = appStateSchema.parse({
      schemaVersion: 3,
      selectedSession: 'A',
      active: null,
      history: [],
      settings: { theme: 'auto', sound: true },
    });
    expect(parsed.programs).toEqual([]);
    expect(parsed.selectedProgramId).toBe(PRESET_PROGRAM_ID);
    expect(parsed.selectedProgramSessionId).toBeNull();
  });
});
