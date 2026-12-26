import {
  MAX_USER_PROGRAMS,
  PRESET_PROGRAM_ID,
  PROGRAM,
  appStateSchema,
  defaultAppState,
  parseAppState,
  parseStoredAppState,
} from '../../src/domain';
import type { CustomProgram } from '../../src/domain';

const NOW = Date.UTC(2026, 11, 25, 18, 0, 0);

function makeProgram(id: string, overrides: Partial<CustomProgram> = {}): CustomProgram {
  return {
    id,
    name: `Programme ${id}`,
    sessions: [
      {
        id: 'session-1',
        name: 'Séance A',
        exercises: [
          { id: 'ex-1', exerciseId: 'pompes', sets: 4, reps: '8-15', rest: 90 },
          { id: 'ex-2', exerciseId: 'squat', sets: 3, reps: '12-15', rest: 60 },
        ],
      },
    ],
    createdAt: NOW - 10_000,
    updatedAt: NOW - 5_000,
    ...overrides,
  };
}

function makeLog(id: string): Record<string, unknown> {
  return {
    id,
    session: 'A',
    startedAt: NOW - 3_000_000,
    finishedAt: NOW - 600_000,
    durationSec: 2400,
    setsDone: 28,
    setsTotal: 32,
    exercisesDone: 9,
    exercisesTotal: 10,
    skipped: 1,
  };
}

function makeActiveA(): Record<string, unknown> {
  return {
    session: 'A',
    startedAt: NOW - 600_000,
    currentIndex: 0,
    done: PROGRAM.A.exercises.map((exercise) => Array<boolean>(exercise.sets).fill(false)),
    skipped: PROGRAM.A.exercises.map(() => false),
    rest: null,
    hold: null,
  };
}

describe('migration des états sans programmes vers les programmes locaux', () => {
  it('complète un état v2 sans programmes avec les valeurs par défaut sans perte', () => {
    const raw = {
      schemaVersion: 2,
      selectedSession: 'B',
      active: null,
      history: [makeLog('s-1')],
      settings: { theme: 'dark', sound: false },
    };
    const parsed = parseAppState(raw, NOW);

    expect(parsed.selectedSession).toBe('B');
    expect(parsed.history.map((log) => log.id)).toEqual(['s-1']);
    expect(parsed.settings).toEqual({ theme: 'dark', sound: false });
    expect(parsed.programs).toEqual([]);
    expect(parsed.selectedProgramId).toBe(PRESET_PROGRAM_ID);
    expect(parsed.selectedProgramSessionId).toBeNull();
    expect(appStateSchema.safeParse(parsed).success).toBe(true);
    expect(parseAppState(parsed, NOW)).toEqual(parsed);
  });

  it('complète un état legacy fullbody.v1 sans perdre historique, séance active ni réglages', () => {
    const raw = {
      v: 1,
      selectedSession: 'A',
      active: makeActiveA(),
      history: [makeLog('legacy-1')],
      theme: 'light',
      soundOn: false,
    };
    const parsed = parseAppState(raw, NOW);

    expect(parsed.history.map((log) => log.id)).toEqual(['legacy-1']);
    expect(parsed.active?.session).toBe('A');
    expect(parsed.settings).toEqual({ theme: 'light', sound: false });
    expect(parsed.programs).toEqual([]);
    expect(parsed.selectedProgramId).toBe(PRESET_PROGRAM_ID);
    expect(parsed.selectedProgramSessionId).toBeNull();
    expect(appStateSchema.safeParse(parsed).success).toBe(true);
  });

  it('conserve programmes et sélection personnalisée d’un état v2 enrichi', () => {
    const program = makeProgram('prog-a');
    const raw = {
      schemaVersion: 2,
      selectedSession: 'A',
      active: null,
      history: [],
      settings: { theme: 'auto', sound: true },
      programs: [program],
      selectedProgramId: 'prog-a',
      selectedProgramSessionId: 'session-1',
    };
    const parsed = parseAppState(raw, NOW);

    expect(parsed.programs).toEqual([program]);
    expect(parsed.selectedProgramId).toBe('prog-a');
    expect(parsed.selectedProgramSessionId).toBe('session-1');
    expect(appStateSchema.safeParse(parsed).success).toBe(true);
    expect(parseStoredAppState(JSON.stringify(parsed), NOW)).toEqual(parsed);
  });

  it('filtre les programmes corrompus, déduplique les identifiants et borne leur nombre', () => {
    const valid = makeProgram('prog-valid');
    const duplicate = makeProgram('prog-valid', { name: 'Doublon' });
    const invalidName = makeProgram('prog-name', { name: '   ' });
    const invalidPresetId = makeProgram(PRESET_PROGRAM_ID);
    const tooMany = Array.from({ length: MAX_USER_PROGRAMS + 3 }, (_, index) =>
      makeProgram(`prog-${index}`)
    );
    const parsed = parseAppState(
      {
        schemaVersion: 2,
        selectedSession: 'A',
        active: null,
        history: [],
        settings: { theme: 'auto', sound: true },
        programs: [valid, duplicate, invalidName, invalidPresetId, null, 'texte', ...tooMany],
      },
      NOW
    );

    expect(parsed.programs).toHaveLength(MAX_USER_PROGRAMS);
    expect(parsed.programs[0]).toEqual(valid);
    expect(new Set(parsed.programs.map((program) => program.id)).size).toBe(MAX_USER_PROGRAMS);
    expect(parsed.programs.every((program) => program.id !== PRESET_PROGRAM_ID)).toBe(true);
    expect(parsed.selectedProgramId).toBe(PRESET_PROGRAM_ID);
    expect(appStateSchema.safeParse(parsed).success).toBe(true);
  });

  it('ramène la sélection sur le prédéfini si le programme ou la séance a disparu', () => {
    const program = makeProgram('prog-a');
    const base = {
      schemaVersion: 2,
      selectedSession: 'A',
      active: null,
      history: [],
      settings: { theme: 'auto', sound: true },
      programs: [program],
    };

    const missingProgram = parseAppState(
      { ...base, selectedProgramId: 'prog-inconnu', selectedProgramSessionId: 'session-1' },
      NOW
    );
    expect(missingProgram.selectedProgramId).toBe(PRESET_PROGRAM_ID);
    expect(missingProgram.selectedProgramSessionId).toBeNull();

    const missingSession = parseAppState(
      { ...base, selectedProgramId: 'prog-a', selectedProgramSessionId: 'absente' },
      NOW
    );
    expect(missingSession.selectedProgramId).toBe('prog-a');
    expect(missingSession.selectedProgramSessionId).toBe('session-1');
    expect(appStateSchema.safeParse(missingSession).success).toBe(true);

    const presetWithSession = parseAppState(
      { ...base, selectedProgramId: PRESET_PROGRAM_ID, selectedProgramSessionId: 'session-1' },
      NOW
    );
    expect(presetWithSession.selectedProgramId).toBe(PRESET_PROGRAM_ID);
    expect(presetWithSession.selectedProgramSessionId).toBeNull();
  });

  it('ramène la sélection sur le prédéfini lorsqu’une séance active existe', () => {
    const program = makeProgram('prog-a');
    const parsed = parseAppState(
      {
        schemaVersion: 2,
        selectedSession: 'A',
        active: makeActiveA(),
        history: [],
        settings: { theme: 'auto', sound: true },
        programs: [program],
        selectedProgramId: 'prog-a',
        selectedProgramSessionId: 'session-1',
      },
      NOW
    );

    expect(parsed.active?.session).toBe('A');
    expect(parsed.selectedProgramId).toBe(PRESET_PROGRAM_ID);
    expect(parsed.selectedProgramSessionId).toBeNull();
    expect(appStateSchema.safeParse(parsed).success).toBe(true);
  });

  it('nettoie un état legacy corrompu sans régression du comportement par défaut', () => {
    expect(parseAppState({ v: 1, history: 'invalide' }, NOW)).toEqual(defaultAppState());
    expect(parseAppState({ schemaVersion: 3, programs: [] }, NOW)).toEqual(defaultAppState());
    expect(parseStoredAppState('{', NOW)).toEqual(defaultAppState());
  });
});
