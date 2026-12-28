import {
  MAX_HOLD_MS,
  PRESET_PROGRAM_ID,
  PROGRAM,
  SCHEMA_VERSION,
  appStateSchema,
} from '../../src/domain';
import { MAX_EXPORT_LENGTH, parsePwaExport } from '../../src/transfer';

const NOW = Date.UTC(2026, 11, 25, 18, 0, 0);

function doneArrays(session: 'A' | 'B'): boolean[][] {
  return PROGRAM[session].exercises.map((exercise) => Array<boolean>(exercise.sets).fill(false));
}

function makeLegacyLog(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 's1700000000000',
    session: 'A',
    startedAt: NOW - 3_360_000,
    finishedAt: NOW - 600_000,
    durationSec: 2760,
    setsDone: 28,
    setsTotal: 32,
    exercisesDone: 9,
    exercisesTotal: 10,
    skipped: 1,
    ...overrides,
  };
}

function makeAgentActive(session: 'A' | 'B'): Record<string, unknown> {
  const done = doneArrays(session);
  done[0] = done[0].map(() => true);
  return {
    session,
    startedAt: NOW - 900_000,
    currentIndex: 1,
    done,
    skipped: PROGRAM[session].exercises.map(() => false),
    rest: null,
    hold: null,
  };
}

function makeRealisticLegacyExport(): string {
  return JSON.stringify({
    v: 1,
    selectedSession: 'A',
    active: makeAgentActive('B'),
    history: [
      makeLegacyLog({ id: 's2', session: 'B', finishedAt: NOW - 86_400_000, setsDone: 30 }),
      makeLegacyLog({ id: 's1', session: 'A' }),
    ],
    theme: 'dark',
    soundOn: false,
  });
}

describe('parsePwaExport', () => {
  it('migre un export legacy réaliste avec historique, séance active et réglages', () => {
    const result = parsePwaExport(makeRealisticLegacyExport(), NOW);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.summary).toEqual({
      sessions: 2,
      hasActive: true,
      theme: 'dark',
      sound: false,
      programs: 0,
      programsMode: 'kept',
    });
    expect(result.warnings).toEqual([]);
    expect(result.state.schemaVersion).toBe(SCHEMA_VERSION);
    expect(result.state.selectedSession).toBe('B');
    expect(result.state.settings).toEqual({ theme: 'dark', sound: false });
    expect(result.state.history.map((log) => log.id)).toEqual(['s2', 's1']);
    expect(result.state.active).toMatchObject({
      session: 'B',
      currentIndex: 1,
      startedAt: NOW - 900_000,
    });
    expect(appStateSchema.safeParse(result.state).success).toBe(true);
  });

  it('accepte un export legacy sans champ v', () => {
    const result = parsePwaExport(
      JSON.stringify({
        history: [makeLegacyLog({ id: 'sans-v' })],
        theme: 'light',
        soundOn: true,
      }),
      NOW
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.summary).toEqual({
      sessions: 1,
      hasActive: false,
      theme: 'light',
      sound: true,
      programs: 0,
      programsMode: 'kept',
    });
    expect(result.warnings).toEqual([]);
    expect(result.state.history[0].id).toBe('sans-v');
  });

  it('migre un export fullbody.v1 réaliste avec repos et chrono expirés', () => {
    const done = doneArrays('B');
    for (let index = 0; index < 6; index += 1) {
      done[index] = done[index].map(() => true);
    }
    const result = parsePwaExport(
      JSON.stringify({
        v: 1,
        selectedSession: 'B',
        active: {
          session: 'B',
          startedAt: NOW - 7_200_000,
          currentIndex: 6,
          done,
          skipped: PROGRAM.B.exercises.map(() => false),
          rest: { endsAt: NOW - 60_000, totalMs: 60_000, origin: 5, advanceTo: 6 },
          hold: {
            elapsedMs: 5 * 60 * 60 * 1000,
            running: true,
            startedAt: NOW - 5 * 60 * 60 * 1000,
          },
        },
        history: [makeLegacyLog({ id: 's1' })],
        theme: 'light',
        soundOn: true,
      }),
      NOW
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.warnings).toEqual([]);
    expect(result.summary.hasActive).toBe(true);
    expect(result.state.active?.rest).toBeNull();
    expect(result.state.active?.currentIndex).toBe(6);
    expect(result.state.active?.hold).toEqual({
      elapsedMs: MAX_HOLD_MS,
      running: true,
      startedAt: NOW - 5 * 60 * 60 * 1000,
    });
    expect(appStateSchema.safeParse(result.state).success).toBe(true);

    const advancedDone = doneArrays('A');
    advancedDone[0] = advancedDone[0].map(() => true);
    const advanced = parsePwaExport(
      JSON.stringify({
        v: 1,
        active: {
          session: 'A',
          startedAt: NOW - 7_200_000,
          currentIndex: 0,
          done: advancedDone,
          skipped: PROGRAM.A.exercises.map(() => false),
          rest: { endsAt: NOW - 1_000, totalMs: 90_000, origin: 0, advanceTo: 1 },
          hold: { elapsedMs: 5_000, running: true, startedAt: NOW - 1_000 },
        },
        history: [],
      }),
      NOW
    );

    expect(advanced.ok).toBe(true);
    if (!advanced.ok) return;
    expect(advanced.state.active?.currentIndex).toBe(1);
    expect(advanced.state.active?.rest).toBeNull();
    expect(advanced.state.active?.hold).toBeNull();
  });

  it('accepte un état v2 schemaVersion 2', () => {
    const result = parsePwaExport(
      JSON.stringify({
        schemaVersion: 2,
        selectedSession: 'B',
        active: null,
        history: [
          {
            id: 'v2-log',
            session: 'B',
            startedAt: NOW - 1_800_000,
            finishedAt: NOW - 1_200_000,
            durationSec: 600,
            setsDone: 32,
            setsTotal: 32,
            exercisesDone: 10,
            exercisesTotal: 10,
            skipped: 0,
          },
        ],
        settings: { theme: 'dark', sound: true },
      }),
      NOW
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.summary).toEqual({
      sessions: 1,
      hasActive: false,
      theme: 'dark',
      sound: true,
      programs: 0,
      programsMode: 'kept',
    });
    expect(result.warnings).toEqual([]);
    expect(result.state.selectedSession).toBe('B');
    expect(result.state.history[0].id).toBe('v2-log');
  });

  it('filtre les données corrompues et expose des avertissements', () => {
    const result = parsePwaExport(
      JSON.stringify({
        v: 1,
        active: { session: 'Z', done: [] },
        history: [
          makeLegacyLog({ id: 'ok' }),
          null,
          'texte',
          makeLegacyLog({ id: 'bad-session', session: 'Z' }),
          makeLegacyLog({ id: 'bad-finished', finishedAt: Number.NaN }),
          makeLegacyLog({ id: 'bad-sets', setsDone: 40 }),
        ],
        theme: 'neon',
        soundOn: 'oui',
      }),
      NOW
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.history.map((log) => log.id)).toEqual(['ok']);
    expect(result.state.active).toBeNull();
    expect(result.state.settings).toEqual({ theme: 'auto', sound: true });
    expect(result.summary).toEqual({
      sessions: 1,
      hasActive: false,
      theme: 'auto',
      sound: true,
      programs: 0,
      programsMode: 'kept',
    });
    expect(result.warnings).toEqual([
      '5 séances illisibles ignorées.',
      'Séance en cours illisible ignorée.',
      'Thème illisible remplacé par Auto.',
      'Réglage du son illisible remplacé par Activé.',
    ]);
  });

  it('récupère un historique partiellement illisible avec un avertissement', () => {
    const result = parsePwaExport(
      JSON.stringify({ v: 1, history: ['x', makeLegacyLog({ id: 'ok' })], theme: 'dark' }),
      NOW
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.summary.sessions).toBe(1);
    expect(result.state.history[0].id).toBe('ok');
    expect(result.warnings).toEqual(['1 séance illisible ignorée.']);
  });

  it('rejette un export legacy reconnu mais vide de données récupérables', () => {
    const corrupted = {
      ok: false,
      error: 'Aucune donnée exploitable dans cet export : il est corrompu.',
    };
    expect(parsePwaExport('{"v":1,"history":["x"],"theme":"dark"}', NOW)).toEqual(corrupted);
    expect(parsePwaExport('{"v":1,"history":["x"]}', NOW)).toEqual(corrupted);
    expect(parsePwaExport('{"v":1,"history":"pas un tableau"}', NOW)).toEqual(corrupted);
    expect(parsePwaExport('{"v":1,"active":{"session":"Z"},"history":[]}', NOW)).toEqual(corrupted);
    expect(parsePwaExport('{"v":1,"theme":"neon"}', NOW)).toEqual(corrupted);
    expect(parsePwaExport('{"history":["x"]}', NOW)).toEqual(corrupted);
  });

  it('signale un export legacy sans aucune séance ni séance en cours', () => {
    const result = parsePwaExport('{"v":1,"history":[],"theme":"dark","soundOn":true}', NOW);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.summary.sessions).toBe(0);
    expect(result.warnings).toEqual(['Cet export ne contient aucune séance ni séance en cours.']);
  });

  it('rejette strictement un état v2 incomplet ou invalide', () => {
    const invalid = {
      ok: false,
      error: 'Export v2 invalide ou incomplet : il est corrompu.',
    };
    expect(parsePwaExport('{"schemaVersion":2,"settings":{}}', NOW)).toEqual(invalid);
    expect(
      parsePwaExport(
        JSON.stringify({
          schemaVersion: 2,
          selectedSession: 'A',
          active: null,
          history: [{ id: 'corrompu' }],
          settings: { theme: 'auto', sound: true },
        }),
        NOW
      )
    ).toEqual(invalid);
    expect(
      parsePwaExport(
        JSON.stringify({
          schemaVersion: 2,
          selectedSession: 'Z',
          active: null,
          history: [],
          settings: { theme: 'auto', sound: true },
        }),
        NOW
      )
    ).toEqual(invalid);
  });

  it('rejette un JSON corrompu', () => {
    const result = parsePwaExport('{"v":1,"history":[', NOW);
    expect(result).toEqual({
      ok: false,
      error: 'JSON invalide : vérifie que tu as collé tout le fichier.',
    });
  });

  it('rejette une chaîne vide ou un objet vide', () => {
    expect(parsePwaExport('', NOW)).toEqual({ ok: false, error: 'L’export est vide.' });
    expect(parsePwaExport('   \n\t ', NOW)).toEqual({ ok: false, error: 'L’export est vide.' });
    expect(parsePwaExport('{}', NOW)).toEqual({ ok: false, error: 'L’export est vide.' });
  });

  it('rejette un format inconnu, une version future ou un tableau', () => {
    const unrecognized = {
      ok: false,
      error: 'Format non reconnu : ce fichier ne vient pas de Soma.',
    };
    expect(parsePwaExport('{"foo":"bar"}', NOW)).toEqual(unrecognized);
    expect(parsePwaExport('{"schemaVersion":4,"history":[]}', NOW)).toEqual(unrecognized);
    expect(parsePwaExport('[1,2,3]', NOW)).toEqual(unrecognized);
    expect(parsePwaExport('"texte"', NOW)).toEqual(unrecognized);
    expect(parsePwaExport('null', NOW)).toEqual(unrecognized);
  });

  it('neutralise une tentative de pollution de prototype', () => {
    const payload =
      '{"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}},"history":[]}';
    const result = parsePwaExport(payload, NOW);

    expect(result).toEqual({
      ok: false,
      error: 'Format non reconnu : ce fichier ne vient pas de Soma.',
    });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('refuse une entrée démesurée au-delà de 2 Mo', () => {
    const result = parsePwaExport('x'.repeat(MAX_EXPORT_LENGTH + 1), NOW);
    expect(result).toEqual({
      ok: false,
      error: 'Export trop volumineux (2 Mo maximum).',
    });
  });

  it('ne lève pas d’exception pour une entrée non textuelle', () => {
    const result = parsePwaExport(undefined as unknown as string, NOW);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.length).toBeGreaterThan(0);
  });

  it('conserve les programmes personnalisés et la sélection actuels pour un export sans programmes', () => {
    const currentProgram = {
      id: 'prog-perso',
      name: 'Maison',
      sessions: [
        {
          id: 'session-1',
          name: 'Séance A',
          exercises: [{ id: 'ex-1', exerciseId: 'pompes', sets: 3, reps: '10', rest: 60 }],
        },
      ],
      createdAt: NOW - 1000,
      updatedAt: NOW - 1000,
    };
    const result = parsePwaExport(
      JSON.stringify({ v: 1, history: [makeLegacyLog({ id: 'legacy' })], theme: 'dark' }),
      NOW,
      {
        programs: [currentProgram],
        selectedProgramId: 'prog-perso',
        selectedProgramSessionId: 'session-1',
      }
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.summary).toMatchObject({ programs: 0, programsMode: 'kept' });
    expect(result.state.programs).toEqual([currentProgram]);
    expect(result.state.selectedProgramId).toBe('prog-perso');
    expect(result.state.selectedProgramSessionId).toBe('session-1');
    expect(result.state.history.map((log) => log.id)).toEqual(['legacy']);
    expect(appStateSchema.safeParse(result.state).success).toBe(true);
  });

  it('réconcilie la sélection conservée avec une séance active importée prédéfinie', () => {
    const currentProgram = {
      id: 'prog-perso',
      name: 'Maison',
      sessions: [{ id: 'session-1', name: 'Séance A', exercises: [] }],
      createdAt: NOW - 1000,
      updatedAt: NOW - 1000,
    };
    const result = parsePwaExport(
      JSON.stringify({ v: 1, active: makeAgentActive('B'), history: [] }),
      NOW,
      {
        programs: [currentProgram],
        selectedProgramId: 'prog-perso',
        selectedProgramSessionId: 'session-1',
      }
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.programs).toEqual([currentProgram]);
    expect(result.state.selectedProgramId).toBe(PRESET_PROGRAM_ID);
    expect(result.state.selectedProgramSessionId).toBeNull();
    expect(result.state.active?.session).toBe('B');
    expect(appStateSchema.safeParse(result.state).success).toBe(true);
  });

  it('remplace les programmes personnalisés actuels quand l’export v3 en contient', () => {
    const exportedProgram = {
      id: 'prog-export',
      name: 'Export',
      sessions: [{ id: 'session-1', name: 'Séance Export', exercises: [] }],
      createdAt: NOW - 2000,
      updatedAt: NOW - 2000,
    };
    const currentProgram = {
      id: 'prog-perso',
      name: 'Maison',
      sessions: [{ id: 'session-1', name: 'Séance A', exercises: [] }],
      createdAt: NOW - 1000,
      updatedAt: NOW - 1000,
    };
    const result = parsePwaExport(
      JSON.stringify({
        schemaVersion: SCHEMA_VERSION,
        selectedSession: 'A',
        active: null,
        history: [],
        settings: { theme: 'light', sound: true },
        programs: [exportedProgram],
        selectedProgramId: 'prog-export',
        selectedProgramSessionId: 'session-1',
      }),
      NOW,
      {
        programs: [currentProgram],
        selectedProgramId: 'prog-perso',
        selectedProgramSessionId: 'session-1',
      }
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.summary).toMatchObject({ programs: 1, programsMode: 'replaced' });
    expect(result.state.programs).toEqual([exportedProgram]);
    expect(result.state.selectedProgramId).toBe('prog-export');
    expect(result.state.selectedProgramSessionId).toBe('session-1');
    expect(appStateSchema.safeParse(result.state).success).toBe(true);
  });
});
