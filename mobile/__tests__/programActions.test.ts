import { PRESET_PROGRAM_ID, PROGRAM_ERRORS, appStateSchema, defaultAppState } from '@/domain';
import {
  addCustomProgramSession,
  clearProgramSelection,
  createCustomProgram,
  deleteCustomProgram,
  deleteCustomProgramSession,
  duplicateCustomProgram,
  duplicateCustomProgramSession,
  moveCustomProgram,
  moveCustomProgramSession,
  renameCustomProgram,
  selectProgramSession,
  selectSession,
  startOrResumeWorkout,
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

function createProgramWithTwoSessions(name = 'Maison'): string {
  const created = createCustomProgram(name, NOW);
  if (!created.ok || !created.program) throw new Error('Création de programme attendue');
  const added = addCustomProgramSession(created.program.id, NOW + 1000);
  if (!added.ok) throw new Error('Ajout de séance attendu');
  return created.program.id;
}

describe('actions du store pour les programmes', () => {
  beforeEach(async () => {
    await resetStore();
  });

  it('crée un programme, le renomme, le duplique puis le supprime proprement', () => {
    const created = createCustomProgram('  Maison  ', NOW);
    expect(created.ok).toBe(true);
    if (!created.ok || !created.program) return;
    const programId = created.program.id;
    expect(stateStore.getState().programs[0]).toMatchObject({
      id: programId,
      name: 'Maison',
      createdAt: NOW,
    });
    expect(appStateSchema.safeParse(stateStore.getState()).success).toBe(true);

    expect(renameCustomProgram(programId, 'Jambes', NOW + 100)).toMatchObject({ ok: true });
    expect(stateStore.getState().programs[0]).toMatchObject({
      name: 'Jambes',
      updatedAt: NOW + 100,
    });
    expect(renameCustomProgram(programId, ' ', NOW + 200)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.programNameRequired,
    });

    expect(duplicateCustomProgram(programId, NOW + 300)).toMatchObject({ ok: true });
    expect(stateStore.getState().programs).toHaveLength(2);
    expect(stateStore.getState().programs[1].name).toBe('Jambes (copie)');

    expect(deleteCustomProgram(programId)).toMatchObject({ ok: true });
    expect(stateStore.getState().programs.map((program) => program.name)).toEqual([
      'Jambes (copie)',
    ]);
    expect(appStateSchema.safeParse(stateStore.getState()).success).toBe(true);
  });

  it('refuse la création vide sans modifier l’état', () => {
    const result = createCustomProgram('', NOW);
    expect(result).toEqual({ ok: false, error: PROGRAM_ERRORS.programNameRequired });
    expect(stateStore.getState()).toEqual(defaultAppState());
  });

  it('gère les séances : ajout, duplication, réordonnancement et suppression', () => {
    const programId = createProgramWithTwoSessions();
    expect(stateStore.getState().programs[0].sessions.map((s) => s.name)).toEqual([
      'Séance A',
      'Séance B',
    ]);

    expect(duplicateCustomProgramSession(programId, 'session-1', NOW + 2000)).toMatchObject({
      ok: true,
    });
    expect(stateStore.getState().programs[0].sessions.map((s) => s.id)).toEqual([
      'session-1',
      'session-3',
      'session-2',
    ]);

    expect(moveCustomProgramSession(programId, 'session-3', 'up', NOW + 3000)).toMatchObject({
      ok: true,
    });
    expect(stateStore.getState().programs[0].sessions.map((s) => s.id)).toEqual([
      'session-3',
      'session-1',
      'session-2',
    ]);

    expect(deleteCustomProgramSession(programId, 'session-3', NOW + 4000)).toMatchObject({
      ok: true,
    });
    expect(stateStore.getState().programs[0].sessions.map((s) => s.id)).toEqual([
      'session-1',
      'session-2',
    ]);

    expect(deleteCustomProgramSession(programId, 'session-1', NOW + 5000)).toMatchObject({
      ok: true,
    });
    expect(deleteCustomProgramSession(programId, 'session-2', NOW + 6000)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.lastSession,
    });
    expect(appStateSchema.safeParse(stateStore.getState()).success).toBe(true);
  });

  it('interdit les opérations sur le programme prédéfini', () => {
    expect(renameCustomProgram(PRESET_PROGRAM_ID, 'Autre', NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.presetNotRenamable,
    });
    expect(deleteCustomProgram(PRESET_PROGRAM_ID)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.presetNotDeletable,
    });
    expect(addCustomProgramSession(PRESET_PROGRAM_ID, NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.presetReadOnly,
    });
    expect(duplicateCustomProgramSession(PRESET_PROGRAM_ID, 'A', NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.presetReadOnly,
    });
    expect(deleteCustomProgramSession(PRESET_PROGRAM_ID, 'A', NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.presetReadOnly,
    });
    expect(moveCustomProgramSession(PRESET_PROGRAM_ID, 'A', 'down', NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.presetReadOnly,
    });
    expect(moveCustomProgram(PRESET_PROGRAM_ID, 'down', NOW)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.presetReadOnly,
    });
  });

  it('réordonne les programmes personnalisés dans le magasin en conservant la sélection', () => {
    const first = createCustomProgram('Premier', NOW);
    const second = createCustomProgram('Second', NOW + 1);
    if (!first.ok || !first.program || !second.ok || !second.program) {
      throw new Error('Création de programmes attendue');
    }
    const firstId = first.program.id;
    const secondId = second.program.id;
    expect(selectProgramSession(secondId, 'session-1').ok).toBe(true);

    expect(moveCustomProgram(secondId, 'up', NOW + 2)).toMatchObject({ ok: true });
    expect(stateStore.getState().programs.map((program) => program.id)).toEqual([
      secondId,
      firstId,
    ]);
    expect(stateStore.getState()).toMatchObject({
      selectedProgramId: secondId,
      selectedProgramSessionId: 'session-1',
    });
    expect(appStateSchema.safeParse(stateStore.getState()).success).toBe(true);

    expect(moveCustomProgram(firstId, 'down', NOW + 3)).toMatchObject({ ok: true });
    expect(stateStore.getState().programs.map((program) => program.id)).toEqual([
      secondId,
      firstId,
    ]);
    expect(moveCustomProgram('absent', 'up', NOW + 4)).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.programNotFound,
    });
  });

  it('sélectionne une séance personnalisée puis revient au prédéfini ou à A/B', () => {
    const programId = createProgramWithTwoSessions();

    const selected = selectProgramSession(programId, 'session-2');
    expect(selected.ok).toBe(true);
    expect(stateStore.getState()).toMatchObject({
      selectedProgramId: programId,
      selectedProgramSessionId: 'session-2',
      selectedSession: 'A',
    });
    expect(appStateSchema.safeParse(stateStore.getState()).success).toBe(true);

    selectSession('B');
    expect(stateStore.getState()).toMatchObject({
      selectedSession: 'B',
      selectedProgramId: PRESET_PROGRAM_ID,
      selectedProgramSessionId: null,
    });

    expect(selectProgramSession(programId, 'session-1').ok).toBe(true);
    expect(stateStore.getState().selectedProgramSessionId).toBe('session-1');
    clearProgramSelection();
    expect(stateStore.getState()).toMatchObject({
      selectedSession: 'B',
      selectedProgramId: PRESET_PROGRAM_ID,
      selectedProgramSessionId: null,
    });

    expect(selectProgramSession(PRESET_PROGRAM_ID, 'A').ok).toBe(true);
    expect(stateStore.getState().selectedSession).toBe('A');
    expect(selectProgramSession(PRESET_PROGRAM_ID, 'Z')).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.sessionNotFound,
    });
    expect(selectProgramSession('inconnu', 'session-1')).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.programNotFound,
    });
    expect(selectProgramSession(programId, 'inconnue')).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.sessionNotFound,
    });
  });

  it('réconcilie la sélection quand le programme ou la séance sélectionnée est supprimé', () => {
    const programId = createProgramWithTwoSessions();
    expect(selectProgramSession(programId, 'session-2').ok).toBe(true);
    expect(deleteCustomProgramSession(programId, 'session-2').ok).toBe(true);
    expect(stateStore.getState()).toMatchObject({
      selectedProgramId: programId,
      selectedProgramSessionId: 'session-1',
    });
    expect(appStateSchema.safeParse(stateStore.getState()).success).toBe(true);

    expect(deleteCustomProgram(programId).ok).toBe(true);
    expect(stateStore.getState()).toMatchObject({
      selectedProgramId: PRESET_PROGRAM_ID,
      selectedProgramSessionId: null,
    });
    expect(appStateSchema.safeParse(stateStore.getState()).success).toBe(true);
  });

  it('bloque la sélection personnalisée pendant une séance active et la reset au démarrage', () => {
    const programId = createProgramWithTwoSessions();
    expect(selectProgramSession(programId, 'session-2').ok).toBe(true);

    const activeSession = startOrResumeWorkout('A', NOW);
    expect(activeSession).toBe('A');
    expect(stateStore.getState().active?.session).toBe('A');
    expect(stateStore.getState()).toMatchObject({
      selectedProgramId: PRESET_PROGRAM_ID,
      selectedProgramSessionId: null,
    });

    expect(selectProgramSession(programId, 'session-1')).toEqual({
      ok: false,
      error: PROGRAM_ERRORS.activeWorkoutLocked,
    });
    expect(stateStore.getState()).toMatchObject({
      selectedProgramId: PRESET_PROGRAM_ID,
      selectedProgramSessionId: null,
    });
    expect(appStateSchema.safeParse(stateStore.getState()).success).toBe(true);
  });
});
