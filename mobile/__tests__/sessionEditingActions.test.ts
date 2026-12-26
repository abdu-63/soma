import {
  MAX_EXERCISES_PER_SESSION,
  PRESET_PROGRAM_ID,
  PROGRAM_ERRORS,
  appStateSchema,
  defaultAppState,
} from '@/domain';
import {
  addCustomProgramSessionExercises,
  addCustomProgramSession,
  createCustomProgram,
  moveCustomProgramSessionExercise,
  removeCustomProgramSessionExercise,
  renameCustomProgramSession,
  replaceCustomProgramSessionExercise,
  saveCustomProgramSession,
  selectProgramSession,
  updateCustomProgramSessionExercise,
} from '@/screens/appState';
import { stateStore } from '@/storage';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
  },
}));

const NOW = Date.UTC(2026, 11, 25, 18, 0, 0);

async function resetStore(): Promise<void> {
  stateStore.setState(defaultAppState());
  await stateStore.flush();
}

function seedProgram(): string {
  const created = createCustomProgram('Maison', NOW);
  if (!created.ok || !created.program) throw new Error('Création de programme attendue');
  const added = addCustomProgramSession(created.program.id, NOW + 1000);
  if (!added.ok) throw new Error('Ajout de séance attendu');
  return created.program.id;
}

describe('actions de store pour l’édition de séance (P2.3)', () => {
  beforeEach(async () => {
    await resetStore();
  });

  it('ajoute, réordonne, modifie et retire des exercices en persistant un état valide', () => {
    const programId = seedProgram();
    expect(selectProgramSession(programId, 'session-2').ok).toBe(true);

    expect(
      addCustomProgramSessionExercises(programId, 'session-2', ['pompes', 'curl'], NOW + 2000)
    ).toMatchObject({ ok: true });
    expect(stateStore.getState().programs[0].sessions[1].exercises.map((row) => row.id)).toEqual([
      'ex-1',
      'ex-2',
    ]);
    expect(appStateSchema.safeParse(stateStore.getState()).success).toBe(true);

    expect(
      moveCustomProgramSessionExercise(programId, 'session-2', 'ex-2', 'up', NOW + 3000)
    ).toMatchObject({ ok: true });
    expect(
      stateStore.getState().programs[0].sessions[1].exercises.map((row) => row.exerciseId)
    ).toEqual(['curl', 'pompes']);

    expect(
      updateCustomProgramSessionExercise(
        programId,
        'session-2',
        'ex-1',
        { sets: 5, reps: ' 8-12 ', rest: 75 },
        NOW + 4000
      )
    ).toMatchObject({ ok: true });
    expect(stateStore.getState().programs[0].sessions[1].exercises[1]).toMatchObject({
      id: 'ex-1',
      sets: 5,
      reps: '8-12',
      rest: 75,
    });

    expect(
      replaceCustomProgramSessionExercise(programId, 'session-2', 'ex-2', 'burpees', NOW + 5000)
    ).toMatchObject({ ok: true });
    expect(stateStore.getState().programs[0].sessions[1].exercises[0].exerciseId).toBe('burpees');

    expect(
      removeCustomProgramSessionExercise(programId, 'session-2', 'ex-1', NOW + 6000)
    ).toMatchObject({ ok: true });
    expect(stateStore.getState().programs[0].sessions[1].exercises.map((row) => row.id)).toEqual([
      'ex-2',
    ]);
    expect(stateStore.getState()).toMatchObject({
      selectedProgramId: programId,
      selectedProgramSessionId: 'session-2',
    });
    expect(appStateSchema.safeParse(stateStore.getState()).success).toBe(true);
  });

  it('renomme une séance et refuse les doublons sans corrompre l’état', () => {
    const programId = seedProgram();

    expect(
      renameCustomProgramSession(programId, 'session-2', '  Jambes  ', NOW + 2000)
    ).toMatchObject({ ok: true });
    expect(stateStore.getState().programs[0].sessions[1].name).toBe('Jambes');

    const before = JSON.stringify(stateStore.getState().programs);
    expect(renameCustomProgramSession(programId, 'session-1', 'jambes', NOW + 3000)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.sessionNameDuplicate,
    });
    expect(renameCustomProgramSession(programId, 'session-1', ' ', NOW + 3000)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.sessionNameRequired,
    });
    expect(JSON.stringify(stateStore.getState().programs)).toBe(before);
    expect(appStateSchema.safeParse(stateStore.getState()).success).toBe(true);
  });

  it('enregistre atomiquement une séance éditée et bloque les erreurs', () => {
    const programId = seedProgram();
    expect(selectProgramSession(programId, 'session-1').ok).toBe(true);

    const saved = saveCustomProgramSession(
      programId,
      'session-1',
      {
        name: 'Full A',
        exercises: [
          { id: 'ex-1', exerciseId: 'pompes', sets: 4, reps: '8-15', rest: 90 },
          { id: 'ex-2', exerciseId: 'squat', sets: 3, reps: '10-12', rest: 60 },
        ],
      },
      NOW + 2000
    );
    expect(saved.ok).toBe(true);
    if (saved.ok) expect(saved.program?.updatedAt).toBe(NOW + 2000);
    expect(stateStore.getState().programs[0].sessions[0]).toEqual({
      id: 'session-1',
      name: 'Full A',
      exercises: [
        { id: 'ex-1', exerciseId: 'pompes', sets: 4, reps: '8-15', rest: 90 },
        { id: 'ex-2', exerciseId: 'squat', sets: 3, reps: '10-12', rest: 60 },
      ],
    });
    expect(stateStore.getState().programs[0].sessions[1].name).toBe('Séance B');
    expect(stateStore.getState()).toMatchObject({
      selectedProgramId: programId,
      selectedProgramSessionId: 'session-1',
    });
    expect(appStateSchema.safeParse(stateStore.getState()).success).toBe(true);

    const before = JSON.stringify(stateStore.getState());
    expect(
      saveCustomProgramSession(
        programId,
        'session-1',
        { name: 'Séance B', exercises: [] },
        NOW + 3000
      )
    ).toEqual({ ok: false, error: PROGRAM_ERRORS.sessionNameDuplicate });
    expect(
      saveCustomProgramSession(
        programId,
        'session-1',
        {
          name: 'Full A',
          exercises: [{ id: 'ex-1', exerciseId: 'inconnu', sets: 3, reps: '10', rest: 60 }],
        },
        NOW + 3000
      )
    ).toEqual({ ok: false, error: PROGRAM_ERRORS.exerciseCatalogNotFound });
    expect(
      saveCustomProgramSession(
        programId,
        'session-1',
        {
          name: 'Full A',
          exercises: Array.from({ length: MAX_EXERCISES_PER_SESSION + 1 }, (_, index) => ({
            id: `ex-${index + 1}`,
            exerciseId: 'pompes',
            sets: 3,
            reps: '10',
            rest: 60,
          })),
        },
        NOW + 3000
      )
    ).toEqual({ ok: false, error: PROGRAM_ERRORS.maxExercises });
    expect(JSON.stringify(stateStore.getState())).toBe(before);
    expect(appStateSchema.safeParse(stateStore.getState()).success).toBe(true);
  });

  it('refuse les opérations sur le programme prédéfini', () => {
    expect(renameCustomProgramSession(PRESET_PROGRAM_ID, 'A', 'X', NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.presetReadOnly,
    });
    expect(addCustomProgramSessionExercises(PRESET_PROGRAM_ID, 'A', ['pompes'], NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.presetReadOnly,
    });
    expect(
      saveCustomProgramSession(PRESET_PROGRAM_ID, 'A', { name: 'A', exercises: [] }, NOW)
    ).toEqual({ ok: false, error: PROGRAM_ERRORS.presetReadOnly });
    expect(stateStore.getState().programs).toEqual([]);
  });
});
