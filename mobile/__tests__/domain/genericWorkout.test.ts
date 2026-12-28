import {
  PRESET_PROGRAM_ID,
  PRESET_PROGRAM_NAME,
  PROGRAM,
  RETIRED_EXERCISE_NAME,
  SCHEMA_VERSION,
  appStateSchema,
  defaultAppState,
  logSessionHistoryLabel,
  logSessionTitle,
  parseAppState,
  parseStoredAppState,
  resolveWorkoutSession,
  sessionFinished,
  suggestNextSession,
} from '../../src/domain';
import type { AppState, CustomProgram } from '../../src/domain';
import {
  beginProgramWorkout,
  completeNextSet,
  skipExercise,
  toggleHold,
} from '../../src/player/engine';

const NOW = Date.UTC(2026, 11, 25, 18, 0, 0);

function makeProgram(overrides: Partial<CustomProgram> = {}): CustomProgram {
  return {
    id: 'prog-test',
    name: 'Programme maison',
    sessions: [
      {
        id: 'session-1',
        name: 'Haut du corps',
        exercises: [
          { id: 'ex-1', exerciseId: 'pompes', sets: 2, reps: '8-12', rest: 45 },
          { id: 'ex-2', exerciseId: 'gainage', sets: 1, reps: '40 s', rest: 60 },
          { id: 'ex-3', exerciseId: 'exercice-inconnu', sets: 1, reps: '10', rest: 0 },
        ],
      },
      {
        id: 'session-2',
        name: 'Jambes',
        exercises: [{ id: 'ex-4', exerciseId: 'squat', sets: 2, reps: '12-15', rest: 30 }],
      },
    ],
    createdAt: NOW - 10_000,
    updatedAt: NOW - 5_000,
    ...overrides,
  };
}

function stateWithProgram(program = makeProgram()): AppState {
  return {
    ...defaultAppState(),
    programs: [program],
    selectedProgramId: program.id,
    selectedProgramSessionId: 'session-1',
  };
}

describe('résolution générique des séances', () => {
  it('résout les séances prédéfinies Push / Pull et une séance personnalisée avec le catalogue', () => {
    const program = makeProgram();
    const presetA = resolveWorkoutSession(PRESET_PROGRAM_ID, 'A', [program]);
    expect(presetA).toMatchObject({
      programId: PRESET_PROGRAM_ID,
      programName: PRESET_PROGRAM_NAME,
      kind: 'preset',
      sessionId: 'A',
      sessionName: 'Push A',
      estimateMinutes: 40,
    });
    expect(presetA?.exercises).toHaveLength(7);
    expect(resolveWorkoutSession(PRESET_PROGRAM_ID, 'C', [program])).toMatchObject({
      sessionId: 'C',
      sessionName: 'Push B',
    });
    expect(resolveWorkoutSession(PRESET_PROGRAM_ID, 'D', [program])).toMatchObject({
      sessionId: 'D',
      sessionName: 'Pull B',
    });

    const custom = resolveWorkoutSession(program.id, 'session-1', [program]);
    expect(custom).toMatchObject({
      programId: 'prog-test',
      programName: 'Programme maison',
      kind: 'custom',
      sessionId: 'session-1',
      sessionName: 'Haut du corps',
    });
    expect(custom?.exercises).toHaveLength(3);
    expect(custom?.exercises[0]).toMatchObject({
      id: 'pompes',
      name: 'Pompes',
      sets: 2,
      reps: '8-12',
      rest: 45,
    });
    expect(custom?.exercises[1]).toMatchObject({
      id: 'gainage',
      sets: 1,
      reps: '40 s',
      rest: 60,
    });
    expect(custom?.exercises[2]).toMatchObject({
      id: 'exercice-inconnu',
      name: RETIRED_EXERCISE_NAME,
      sets: 1,
      reps: '10',
      rest: 0,
    });
    expect(custom?.exercises[2].tip.length).toBeGreaterThan(0);
    expect(resolveWorkoutSession(program.id, 'absente', [program])).toBeNull();
    expect(resolveWorkoutSession('inconnu', 'session-1', [program])).toBeNull();
    expect(resolveWorkoutSession(PRESET_PROGRAM_ID, 'Z', [program])).toBeNull();
  });

  it('formate les libellés et suggère la séance suivante pour chaque type de programme', () => {
    const programId = 'prog-test';
    const customLog = {
      programId,
      programName: 'Programme maison',
      session: 'session-1',
      sessionName: 'Haut du corps',
    };
    expect(logSessionTitle(customLog)).toBe('Séance Haut du corps');
    expect(logSessionHistoryLabel(customLog)).toBe('Séance Haut du corps · Programme maison');
    expect(logSessionHistoryLabel({ ...customLog, sessionName: 'Séance B' })).toBe(
      'Séance B · Programme maison'
    );

    const presetLog = {
      programId: PRESET_PROGRAM_ID,
      programName: PRESET_PROGRAM_NAME,
      session: 'A',
      sessionName: 'Push A',
    };
    expect(logSessionHistoryLabel(presetLog)).toBe('Push A');
    expect(suggestNextSession(presetLog, [makeProgram()])).toMatchObject({
      programId: PRESET_PROGRAM_ID,
      sessionId: 'B',
      label: 'Pull A',
    });
    expect(
      suggestNextSession({ programId: PRESET_PROGRAM_ID, session: 'B' }, [makeProgram()])
    ).toMatchObject({
      sessionId: 'C',
      label: 'Push B',
    });

    const program = makeProgram();
    expect(
      suggestNextSession({ programId: program.id, session: 'session-1' }, [program])
    ).toMatchObject({
      programId: program.id,
      sessionId: 'session-2',
      sessionName: 'Jambes',
      label: 'Séance Jambes',
    });
    expect(
      suggestNextSession({ programId: program.id, session: 'session-2' }, [program])
    ).toMatchObject({
      programId: program.id,
      sessionId: 'session-1',
      label: 'Séance Haut du corps',
    });
    expect(suggestNextSession({ programId: 'disparu', session: 'x' }, [program])).toMatchObject({
      programId: PRESET_PROGRAM_ID,
      sessionId: 'A',
      label: 'Push A',
    });
  });
});

describe('migration et persistance du modèle générique', () => {
  it('migre un état legacy fullbody.v1 avec séance active, historique et libellés prédéfinis', () => {
    const done = PROGRAM.A.exercises.map((exercise) => Array<boolean>(exercise.sets).fill(false));
    done[0][0] = true;
    const raw = {
      v: 1,
      selectedSession: 'A',
      active: {
        session: 'A',
        startedAt: NOW - 60_000,
        currentIndex: 0,
        done,
        skipped: PROGRAM.A.exercises.map(() => false),
        rest: null,
        hold: null,
      },
      history: [
        {
          id: 'legacy-1',
          session: 'B',
          startedAt: NOW - 3_600_000,
          finishedAt: NOW - 1_800_000,
          durationSec: 1800,
          setsDone: 30,
          setsTotal: 32,
          exercisesDone: 9,
          exercisesTotal: 10,
          skipped: 1,
        },
      ],
      theme: 'dark',
      soundOn: false,
    };

    const parsed = parseAppState(raw, NOW);
    expect(parsed.schemaVersion).toBe(SCHEMA_VERSION);
    expect(parsed.active).toMatchObject({
      programId: PRESET_PROGRAM_ID,
      programName: PRESET_PROGRAM_NAME,
      session: 'A',
      sessionName: 'Push A',
    });
    expect(parsed.active?.exercises).toEqual(PROGRAM.A.exercises);
    expect(parsed.history[0]).toMatchObject({
      id: 'legacy-1',
      programId: PRESET_PROGRAM_ID,
      programName: PRESET_PROGRAM_NAME,
      session: 'B',
      sessionName: 'Pull A',
    });
    expect(appStateSchema.safeParse(parsed).success).toBe(true);
  });

  it('migre un état v2 (programmes, sélection, historique A/B) sans perte', () => {
    const program = makeProgram();
    const raw = {
      schemaVersion: 2,
      selectedSession: 'B',
      active: null,
      history: [
        {
          id: 'v2-log',
          session: 'A',
          startedAt: NOW - 3_600_000,
          finishedAt: NOW - 1_800_000,
          durationSec: 1800,
          setsDone: 28,
          setsTotal: 32,
          exercisesDone: 9,
          exercisesTotal: 10,
          skipped: 1,
        },
      ],
      settings: { theme: 'light', sound: false },
      programs: [program],
      selectedProgramId: program.id,
      selectedProgramSessionId: 'session-2',
    };

    const parsed = parseAppState(raw, NOW);
    expect(parsed.schemaVersion).toBe(SCHEMA_VERSION);
    expect(parsed.programs).toEqual([program]);
    expect(parsed.selectedProgramId).toBe(program.id);
    expect(parsed.selectedProgramSessionId).toBe('session-2');
    expect(parsed.selectedSession).toBe('B');
    expect(parsed.history[0]).toMatchObject({
      programId: PRESET_PROGRAM_ID,
      programName: PRESET_PROGRAM_NAME,
      session: 'A',
      sessionName: 'Push A',
    });
    expect(appStateSchema.safeParse(parsed).success).toBe(true);
  });

  it('migre un état v2 avec séance active A/B et impose la sélection prédéfinie cohérente', () => {
    const program = makeProgram();
    const done = PROGRAM.B.exercises.map((exercise) => Array<boolean>(exercise.sets).fill(false));
    const parsed = parseAppState(
      {
        schemaVersion: 2,
        selectedSession: 'B',
        active: {
          session: 'B',
          startedAt: NOW - 60_000,
          currentIndex: 2,
          done,
          skipped: PROGRAM.B.exercises.map(() => false),
          rest: null,
          hold: null,
        },
        history: [],
        settings: { theme: 'auto', sound: true },
        programs: [program],
        selectedProgramId: program.id,
        selectedProgramSessionId: 'session-1',
      },
      NOW
    );

    expect(parsed.active).toMatchObject({
      programId: PRESET_PROGRAM_ID,
      programName: PRESET_PROGRAM_NAME,
      session: 'B',
      sessionName: 'Pull A',
    });
    expect(parsed.active?.exercises).toEqual(PROGRAM.B.exercises);
    expect(parsed.selectedSession).toBe('B');
    expect(parsed.selectedProgramId).toBe(PRESET_PROGRAM_ID);
    expect(parsed.selectedProgramSessionId).toBeNull();
    expect(appStateSchema.safeParse(parsed).success).toBe(true);
  });

  it('persiste et reprend une séance personnalisée active après kill sans écraser son snapshot', () => {
    const program = makeProgram();
    const state = stateWithProgram(program);
    const started = beginProgramWorkout(state, program.id, 'session-1', NOW - 30_000);
    if (!started?.active) throw new Error('Séance personnalisée active attendue');
    started.active.done[0][0] = true;
    started.active.currentIndex = 1;
    started.active.hold = { elapsedMs: 5_000, running: true, startedAt: NOW - 3_000 };
    expect(appStateSchema.safeParse(started).success).toBe(true);

    // Le programme est modifié après le démarrage : la séance active garde son snapshot.
    const editedProgram: CustomProgram = {
      ...program,
      sessions: program.sessions.map((session) =>
        session.id === 'session-1'
          ? {
              ...session,
              exercises: session.exercises.map((row) => ({ ...row, sets: 9, reps: '20' })),
            }
          : session
      ),
    };
    const editedState: AppState = { ...started, programs: [editedProgram] };

    const restored = parseStoredAppState(JSON.stringify(editedState), NOW);
    expect(restored.active).toEqual(started.active);
    expect(restored.active?.exercises[0]).toMatchObject({
      id: 'pompes',
      sets: 2,
      reps: '8-12',
      rest: 45,
    });
    expect(restored.selectedProgramId).toBe(program.id);
    expect(restored.selectedProgramSessionId).toBe('session-1');
    expect(restored.active?.hold).toEqual({
      elapsedMs: 5_000,
      running: true,
      startedAt: NOW - 3_000,
    });
    expect(appStateSchema.safeParse(restored).success).toBe(true);
  });

  it('normalise une séance personnalisée active supprimée ou incohérente sans crash', () => {
    const state = stateWithProgram();
    const started = beginProgramWorkout(state, 'prog-test', 'session-1', NOW - 30_000);
    if (!started?.active) throw new Error('Séance active attendue');

    const missingProgram = parseAppState(
      {
        ...started,
        programs: [],
        selectedProgramId: 'prog-test',
        selectedProgramSessionId: 'session-1',
      },
      NOW
    );
    expect(missingProgram.active).toBeNull();
    expect(missingProgram.selectedProgramId).toBe(PRESET_PROGRAM_ID);
    expect(missingProgram.selectedProgramSessionId).toBeNull();
    expect(appStateSchema.safeParse(missingProgram).success).toBe(true);

    const mismatch = { ...started, selectedProgramSessionId: 'session-2' };
    expect(appStateSchema.safeParse(mismatch).success).toBe(false);
  });
});

describe('moteur générique pour séance personnalisée', () => {
  it('démarre une séance personnalisée, gère repos, chrono de gainage et fin avec log complet', () => {
    const program = makeProgram();
    const state = stateWithProgram(program);
    const started = beginProgramWorkout(state, program.id, 'session-1', NOW);
    if (!started?.active) throw new Error('Séance active attendue');
    expect(started.active).toMatchObject({
      programId: program.id,
      programName: 'Programme maison',
      session: 'session-1',
      sessionName: 'Haut du corps',
      currentIndex: 0,
    });
    expect(started.active.exercises.map((exercise) => exercise.id)).toEqual([
      'pompes',
      'gainage',
      'exercice-inconnu',
    ]);
    expect(started.active.done).toEqual([[false, false], [false], [false]]);
    expect(started.selectedProgramId).toBe(program.id);
    expect(started.selectedProgramSessionId).toBe('session-1');

    // Série 1 des pompes : repos 45 s et avance prévue à l'exercice suivant.
    let result = completeNextSet(started, NOW + 10_000);
    let active = result.state.active;
    expect(active?.rest).toEqual({
      endsAt: NOW + 55_000,
      totalMs: 45_000,
      origin: 0,
      advanceTo: 0,
    });
    expect(result.state.history).toEqual([]);

    // Fin de l'exercice : la validation complète déclenche le repos puis l'exercice suivant.
    const restResolved = result.state;
    const secondSetState: AppState = { ...restResolved, active: { ...active!, rest: null } };
    result = completeNextSet(secondSetState, NOW + 20_000);
    active = result.state.active;
    expect(active?.rest).toEqual({
      endsAt: NOW + 65_000,
      totalMs: 45_000,
      origin: 0,
      advanceTo: 1,
    });

    const atGainage: AppState = {
      ...result.state,
      active: { ...active!, rest: null, currentIndex: 1 },
    };
    const running = toggleHold(atGainage, NOW + 30_000);
    expect(running.active?.hold).toEqual({
      elapsedMs: 0,
      running: true,
      startedAt: NOW + 30_000,
    });

    // Gainage (1 série, 40 s) : validation puis repos 60 s vers l'exercice inconnu.
    result = completeNextSet(
      { ...running, active: { ...running.active!, hold: null } },
      NOW + 40_000
    );
    active = result.state.active;
    expect(active?.currentIndex).toBe(1);
    expect(active?.rest).toEqual({
      endsAt: NOW + 100_000,
      totalMs: 60_000,
      origin: 1,
      advanceTo: 2,
    });

    // Dernier exercice avec repos 0 : pas de feuille de repos, la séance se termine.
    const atUnknown: AppState = {
      ...result.state,
      active: { ...active!, rest: null, currentIndex: 2 },
    };
    result = completeNextSet(atUnknown, NOW + 50_000);
    expect(result.outcome).toBe('completion');
    expect(result.state.active).toBeNull();
    expect(result.state.history).toHaveLength(1);
    expect(result.log).toMatchObject({
      programId: program.id,
      programName: 'Programme maison',
      session: 'session-1',
      sessionName: 'Haut du corps',
      startedAt: NOW,
      finishedAt: NOW + 50_000,
      durationSec: 50,
      setsDone: 4,
      setsTotal: 4,
      exercisesDone: 3,
      exercisesTotal: 3,
      skipped: 0,
    });
    // Séance suivante du programme sélectionnée.
    expect(result.state.selectedProgramId).toBe(program.id);
    expect(result.state.selectedProgramSessionId).toBe('session-2');
    expect(appStateSchema.safeParse(result.state).success).toBe(true);
  });

  it('enchaîne sans repos quand le repos de l’exercice vaut 0 s', () => {
    const program = makeProgram({
      sessions: [
        {
          id: 'session-1',
          name: 'Sans repos',
          exercises: [
            { id: 'ex-1', exerciseId: 'pompes', sets: 1, reps: '10', rest: 0 },
            { id: 'ex-2', exerciseId: 'squat', sets: 1, reps: '10', rest: 0 },
          ],
        },
      ],
    });
    const state = stateWithProgram(program);
    const started = beginProgramWorkout(state, program.id, 'session-1', NOW);
    if (!started?.active) throw new Error('Séance active attendue');
    const first = completeNextSet(started, NOW + 5_000);
    expect(first.state.active?.rest).toBeNull();
    expect(first.state.active?.currentIndex).toBe(1);
    const second = completeNextSet(first.state, NOW + 10_000);
    expect(second.outcome).toBe('completion');
    expect(second.log).toMatchObject({ session: 'session-1', setsDone: 2, setsTotal: 2 });
  });

  it('abandonne une séance personnalisée vide sans log et conserve la sélection', () => {
    const program = makeProgram({
      sessions: [
        {
          id: 'session-1',
          name: 'Courte',
          exercises: [{ id: 'ex-1', exerciseId: 'squat', sets: 1, reps: '10', rest: 30 }],
        },
        { id: 'session-2', name: 'Jambes', exercises: [] },
      ],
    });
    const state = stateWithProgram(program);
    const started = beginProgramWorkout(state, program.id, 'session-1', NOW);
    if (!started?.active) throw new Error('Séance active attendue');
    const skipped = skipExercise(started, NOW + 2_000);
    expect(skipped.outcome).toBe('abandon');
    expect(skipped.log).toBeNull();
    expect(skipped.state.active).toBeNull();
    expect(skipped.state.history).toEqual([]);
    expect(skipped.state.selectedProgramId).toBe(program.id);
    expect(skipped.state.selectedProgramSessionId).toBe('session-1');
    expect(sessionFinished({ ...started.active, skipped: [true] })).toBe(true);
    expect(beginProgramWorkout(state, program.id, 'session-2', NOW)).toBeNull();
  });
});
