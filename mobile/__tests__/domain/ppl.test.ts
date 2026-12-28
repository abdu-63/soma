import {
  PPL_PROGRAM_ID,
  PPL_PROGRAM_NAME,
  PRESET_PROGRAM_ID,
  PROGRAM_ERRORS,
  addSession,
  appStateSchema,
  defaultAppState,
  defaultReminderSettings,
  deleteProgram,
  duplicateProgram,
  findResolvedProgram,
  hasExerciseImage,
  nextSuggestedFromHistory,
  parseAppState,
  presetSessionBadge,
  presetSessionIds,
  reconcileReminderTarget,
  renameProgram,
  resolvePresetProgram,
  resolvePrograms,
  resolveWorkoutSession,
  suggestNextSession,
  validateReminderSettings,
} from '../../src/domain';
import type { AppState } from '../../src/domain';
import { beginProgramWorkout, completeSession } from '../../src/player/engine';
import { parsePwaExport } from '../../src/transfer';

const NOW = Date.UTC(2026, 11, 28, 10, 0, 0);

describe('programme prédéfini PPL salle', () => {
  it('propose 3 séances de base et 3 séances de 2e rotation, résolues avec le catalogue', () => {
    const ppl = resolvePresetProgram(PPL_PROGRAM_ID)!;
    expect(ppl.sessions.map((session) => session.id)).toEqual(presetSessionIds(PPL_PROGRAM_ID));
    expect(presetSessionIds(PPL_PROGRAM_ID)).toEqual([
      'push-a',
      'pull-a',
      'legs-a',
      'push-b',
      'pull-b',
      'legs-b',
    ]);
    expect(presetSessionBadge(PPL_PROGRAM_ID, 'push-a')).toBe('A');
    expect(presetSessionBadge(PPL_PROGRAM_ID, 'legs-b')).toBe('F');

    ppl.sessions.forEach((session) => {
      expect(session.exercises.length).toBeGreaterThanOrEqual(6);
      const resolved = resolveWorkoutSession(PPL_PROGRAM_ID, session.id, []);
      expect(resolved).toMatchObject({
        programId: PPL_PROGRAM_ID,
        programName: PPL_PROGRAM_NAME,
        kind: 'preset',
        sessionId: session.id,
        sessionName: session.name,
      });
      expect(resolved?.exercises).toHaveLength(session.exercises.length);
      resolved?.exercises.forEach((exercise) => {
        expect(exercise.img).toBeTruthy();
        expect(hasExerciseImage(exercise.id)).toBe(true);
        expect(exercise.muscleGroups.length).toBeGreaterThan(0);
      });
    });

    // Les identifiants de séance du PPL n'appartiennent pas au Push / Pull maison.
    expect(resolveWorkoutSession(PPL_PROGRAM_ID, 'A', [])).toBeNull();
    expect(resolveWorkoutSession(PRESET_PROGRAM_ID, 'push-a', [])).toBeNull();
    expect(resolvePrograms([]).map((program) => ({ id: program.id, kind: program.kind }))).toEqual([
      { id: PRESET_PROGRAM_ID, kind: 'preset' },
      { id: PPL_PROGRAM_ID, kind: 'preset' },
    ]);
    expect(findResolvedProgram(PPL_PROGRAM_ID, [])?.name).toBe(PPL_PROGRAM_NAME);
  });

  it('reste en lecture seule mais duplicable en programme personnalisé', () => {
    expect(renameProgram([], PPL_PROGRAM_ID, 'Autre').ok).toBe(false);
    expect(renameProgram([], PPL_PROGRAM_ID, 'Autre')).toMatchObject({
      ok: false,
      error: PROGRAM_ERRORS.presetNotRenamable,
    });
    expect(deleteProgram([], PPL_PROGRAM_ID)).toMatchObject({
      ok: false,
      error: PROGRAM_ERRORS.presetNotDeletable,
    });
    expect(addSession([], PPL_PROGRAM_ID, NOW)).toMatchObject({
      ok: false,
      error: PROGRAM_ERRORS.presetReadOnly,
    });

    const duplicated = duplicateProgram([], PPL_PROGRAM_ID, NOW);
    expect(duplicated.ok).toBe(true);
    if (!duplicated.ok) return;
    expect(duplicated.program).toMatchObject({
      name: 'PPL salle (copie)',
      sessions: expect.any(Array),
    });
    expect(duplicated.program?.sessions).toHaveLength(6);
    expect(duplicated.program?.sessions.map((session) => session.name)).toEqual([
      'Push A',
      'Pull A',
      'Legs A',
      'Push B',
      'Pull B',
      'Legs B',
    ]);
    expect(duplicated.programs[0].id).not.toBe(PPL_PROGRAM_ID);
  });

  it('démarre une séance PPL, choisit le programme et enchaîne sur la séance suivante', () => {
    const started = beginProgramWorkout(
      defaultAppState(),
      PPL_PROGRAM_ID,
      'push-a',
      NOW
    ) as AppState;
    expect(started).not.toBeNull();
    expect(started.selectedProgramId).toBe(PPL_PROGRAM_ID);
    expect(started.selectedProgramSessionId).toBeNull();
    expect(started.selectedSession).toBe('push-a');
    expect(started.active).toMatchObject({
      programId: PPL_PROGRAM_ID,
      programName: PPL_PROGRAM_NAME,
      session: 'push-a',
      sessionName: 'Push A',
    });
    expect(started.active?.exercises).toHaveLength(6);
    expect(appStateSchema.safeParse(started).success).toBe(true);

    const finished = {
      ...started,
      active: {
        ...started.active!,
        done: started.active!.exercises.map((exercise) => Array<boolean>(exercise.sets).fill(true)),
      },
    };
    const completed = completeSession(finished, NOW + 3_600_000);
    expect(completed.outcome).toBe('completion');
    expect(completed.log).toMatchObject({
      programId: PPL_PROGRAM_ID,
      programName: PPL_PROGRAM_NAME,
      session: 'push-a',
      sessionName: 'Push A',
    });
    expect(completed.state.selectedProgramId).toBe(PPL_PROGRAM_ID);
    expect(completed.state.selectedSession).toBe('pull-a');
    expect(appStateSchema.safeParse(completed.state).success).toBe(true);

    expect(suggestNextSession({ programId: PPL_PROGRAM_ID, session: 'pull-a' }, [])).toMatchObject({
      programId: PPL_PROGRAM_ID,
      sessionId: 'legs-a',
      label: 'Legs A',
    });
    expect(suggestNextSession({ programId: PPL_PROGRAM_ID, session: 'legs-a' }, [])).toMatchObject({
      programId: PPL_PROGRAM_ID,
      sessionId: 'push-b',
      label: 'Push B',
    });
    expect(suggestNextSession({ programId: PPL_PROGRAM_ID, session: 'legs-b' }, [])).toMatchObject({
      programId: PPL_PROGRAM_ID,
      sessionId: 'push-a',
      label: 'Push A',
    });
  });

  it('suggère la prochaine séance PPL sans mélanger avec l’historique Push / Pull', () => {
    const history = [
      {
        programId: PRESET_PROGRAM_ID,
        session: 'D',
        sessionName: 'Pull B',
        programName: 'Push / Pull maison',
        finishedAt: NOW,
      },
      {
        programId: PPL_PROGRAM_ID,
        session: 'pull-a',
        sessionName: 'Pull A',
        programName: PPL_PROGRAM_NAME,
        finishedAt: NOW - 86_400_000,
      },
    ];
    expect(nextSuggestedFromHistory(history as never, PPL_PROGRAM_ID)).toBe('legs-a');
    expect(nextSuggestedFromHistory(history as never, PRESET_PROGRAM_ID)).toBe('A');
    expect(nextSuggestedFromHistory([], PPL_PROGRAM_ID)).toBe('push-a');
  });

  it('normalise une sélection PPL incohérente vers la séance suggérée', () => {
    const parsed = parseAppState(
      { ...defaultAppState(), selectedProgramId: PPL_PROGRAM_ID, selectedSession: 'A' },
      NOW
    );
    expect(parsed.selectedProgramId).toBe(PPL_PROGRAM_ID);
    expect(parsed.selectedSession).toBe('push-a');
    expect(appStateSchema.safeParse(parsed).success).toBe(true);
  });
});

describe('PPL salle : rappels et import PWA', () => {
  it('accepte les rappels PPL avec une séance valide et rejette une séance d’un autre programme', () => {
    const ok = validateReminderSettings({
      ...defaultReminderSettings(),
      enabled: true,
      days: [0, 2, 4],
      programId: PPL_PROGRAM_ID,
      sessionId: 'push-a',
    });
    expect(ok.ok).toBe(true);

    const invalid = validateReminderSettings({
      ...defaultReminderSettings(),
      enabled: true,
      days: [0],
      programId: PPL_PROGRAM_ID,
      sessionId: 'A',
    });
    expect(invalid.ok).toBe(false);

    expect(
      reconcileReminderTarget(
        { ...defaultReminderSettings(), programId: PPL_PROGRAM_ID, sessionId: 'A' },
        []
      )
    ).toEqual({ ...defaultReminderSettings(), programId: PPL_PROGRAM_ID, sessionId: null });
    expect(
      reconcileReminderTarget(
        { ...defaultReminderSettings(), programId: PPL_PROGRAM_ID, sessionId: 'legs-b' },
        []
      ).sessionId
    ).toBe('legs-b');
  });

  it('importe un export PWA PPL (sélection, séance active et historique)', () => {
    const push = resolveWorkoutSession(PPL_PROGRAM_ID, 'push-a', [])!;
    const done = push.exercises.map((exercise) => Array<boolean>(exercise.sets).fill(false));
    done[0][0] = true;
    const exported = {
      v: 1,
      selectedSession: 'push-a',
      active: {
        session: 'push-a',
        startedAt: NOW - 600_000,
        currentIndex: 0,
        done,
        skipped: push.exercises.map(() => false),
        rest: null,
        hold: null,
      },
      history: [
        {
          id: 'ppl-1',
          session: 'legs-a',
          startedAt: NOW - 3_600_000,
          finishedAt: NOW - 1_800_000,
          durationSec: 1800,
          setsDone: 18,
          setsTotal: 20,
          exercisesDone: 5,
          exercisesTotal: 6,
          skipped: 0,
        },
      ],
      theme: 'dark',
      soundOn: true,
    };

    const parsed = parseAppState(exported, NOW);
    expect(parsed.selectedProgramId).toBe(PPL_PROGRAM_ID);
    expect(parsed.selectedSession).toBe('push-a');
    expect(parsed.active).toMatchObject({
      programId: PPL_PROGRAM_ID,
      programName: PPL_PROGRAM_NAME,
      session: 'push-a',
      sessionName: 'Push A',
    });
    expect(parsed.history[0]).toMatchObject({
      id: 'ppl-1',
      programId: PPL_PROGRAM_ID,
      programName: PPL_PROGRAM_NAME,
      session: 'legs-a',
      sessionName: 'Legs A',
      exercisesTotal: 6,
    });
    expect(appStateSchema.safeParse(parsed).success).toBe(true);

    const imported = parsePwaExport(JSON.stringify(exported), NOW);
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;
    expect(imported.warnings).toEqual([]);
    expect(imported.state.selectedProgramId).toBe(PPL_PROGRAM_ID);
    expect(imported.state.history[0].programId).toBe(PPL_PROGRAM_ID);
  });
});
