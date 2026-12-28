import {
  LEGACY_STORAGE_KEY,
  MAX_HOLD_MS,
  MAX_HISTORY,
  PRESET_PROGRAM_ID,
  PRESET_PROGRAM_NAME,
  PROGRAM,
  SCHEMA_VERSION,
  STORAGE_KEY,
  appStateSchema,
  defaultAppState,
  holdElapsedMs,
  migrateLegacyState,
  parseAppState,
  parseStoredAppState,
  workoutLogSchema,
} from '../../src/domain';
import type { LegacySessionId, SessionId } from '../../src/domain/types';

const NOW = Date.UTC(2026, 11, 25, 18, 0, 0);

function doneArrays(session: SessionId): boolean[][] {
  return PROGRAM[session as LegacySessionId].exercises.map((exercise) =>
    Array<boolean>(exercise.sets).fill(false)
  );
}

function makeLog(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 's1700000000000',
    session: 'A',
    startedAt: NOW - 2 * 24 * 60 * 60 * 1000 - 2_760_000,
    finishedAt: NOW - 2 * 24 * 60 * 60 * 1000,
    durationSec: 2760,
    setsDone: 28,
    setsTotal: 32,
    exercisesDone: 9,
    exercisesTotal: 10,
    skipped: 1,
    ...overrides,
  };
}

function makeActive(
  session: SessionId,
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    session,
    startedAt: NOW - 15 * 60 * 1000,
    currentIndex: 2,
    done: doneArrays(session),
    skipped: PROGRAM[session as LegacySessionId].exercises.map(() => false),
    rest: null,
    hold: null,
    ...overrides,
  };
}

describe('migration fullbody.v1 réaliste', () => {
  it('migre historique, séance en cours avec repos, réglages et ignore les champs inconnus', () => {
    const done = doneArrays('B');
    done[0] = done[0].map(() => true);
    done[1][0] = true;
    const raw = {
      v: 1,
      selectedSession: 'A',
      active: makeActive('B', {
        currentIndex: 2,
        done,
        rest: { endsAt: NOW + 45_000, totalMs: 60_000, origin: 2, advanceTo: 2 },
      }),
      history: [
        makeLog({ id: 's2', session: 'B', finishedAt: NOW - 86_400_000, setsDone: 30 }),
        makeLog({ id: 's1', session: 'A' }),
      ],
      theme: 'dark',
      soundOn: false,
      inconnu: { ancien: true },
    };

    const parsed = parseAppState(raw, NOW);

    expect(parsed.schemaVersion).toBe(SCHEMA_VERSION);
    expect(parsed.selectedSession).toBe('B');
    expect(parsed.settings).toEqual({ theme: 'dark', sound: false });
    expect(parsed.history).toHaveLength(2);
    expect(parsed.history[0].id).toBe('s2');
    expect(parsed.history[0].setsDone).toBe(30);
    expect(parsed.history[0]).toMatchObject({
      programId: PRESET_PROGRAM_ID,
      programName: PRESET_PROGRAM_NAME,
      session: 'B',
      sessionName: 'Pull A',
    });
    expect(parsed.active).toEqual({
      programId: PRESET_PROGRAM_ID,
      programName: PRESET_PROGRAM_NAME,
      session: 'B',
      sessionName: 'Pull A',
      exercises: PROGRAM.B.exercises,
      startedAt: NOW - 15 * 60 * 1000,
      currentIndex: 2,
      done,
      skipped: PROGRAM.B.exercises.map(() => false),
      rest: { endsAt: NOW + 45_000, totalMs: 60_000, origin: 2, advanceTo: 2 },
      hold: null,
    });
    expect(parsed).not.toHaveProperty('theme');
    expect(parsed).not.toHaveProperty('soundOn');
    expect(parsed).not.toHaveProperty('v');
    expect(parsed).not.toHaveProperty('inconnu');
    expect(appStateSchema.parse(parsed)).toEqual(parsed);
    expect(parseAppState(parsed, NOW)).toEqual(parsed);
  });

  it('conserve un chrono de gainage en cours et un état en pause', () => {
    const running = parseAppState(
      {
        v: 1,
        active: makeActive('C', {
          currentIndex: 6,
          hold: { elapsedMs: 12_000, running: true, startedAt: NOW - 2000 },
        }),
        history: [],
        theme: 'light',
        soundOn: true,
      },
      NOW
    );
    expect(running.active?.currentIndex).toBe(6);
    expect(running.active?.hold).toEqual({
      elapsedMs: 12_000,
      running: true,
      startedAt: NOW - 2000,
    });
    expect(holdElapsedMs(running.active, NOW)).toBe(14_000);
    expect(running.settings).toEqual({ theme: 'light', sound: true });

    const paused = parseAppState(
      {
        v: 1,
        active: makeActive('C', {
          currentIndex: 6,
          hold: { elapsedMs: 5_000, running: false, startedAt: NOW - 1000 },
        }),
      },
      NOW
    );
    expect(paused.active?.hold).toEqual({ elapsedMs: 5_000, running: false, startedAt: 0 });
  });

  it('nettoie un chrono de tenue sur un exercice non chronométré', () => {
    const parsed = parseAppState(
      {
        v: 1,
        active: makeActive('A', {
          currentIndex: 0,
          hold: { elapsedMs: 5_000, running: true, startedAt: NOW - 1000 },
        }),
      },
      NOW
    );
    expect(parsed.active?.hold).toBeNull();
  });

  it('déduit la séance sélectionnée depuis l’historique ou la séance active', () => {
    expect(
      parseAppState({ v: 1, history: [makeLog({ session: 'A', finishedAt: NOW })] }, NOW)
        .selectedSession
    ).toBe('B');
    expect(
      parseAppState({ v: 1, history: [makeLog({ session: 'B', finishedAt: NOW })] }, NOW)
        .selectedSession
    ).toBe('C');
    expect(parseAppState({ v: 1, history: [] }, NOW).selectedSession).toBe('A');
    expect(parseAppState({ v: 1, selectedSession: 'Z', history: [] }, NOW).selectedSession).toBe(
      'A'
    );
    expect(
      parseAppState(
        { v: 1, selectedSession: 'A', active: makeActive('B', { currentIndex: 0 }), history: [] },
        NOW
      ).selectedSession
    ).toBe('B');
  });

  it('avance proprement un repos expiré pendant que l’app était fermée', () => {
    const done = doneArrays('A');
    done[0] = done[0].map(() => true);
    const parsed = parseAppState(
      {
        v: 1,
        active: makeActive('A', {
          currentIndex: 0,
          done,
          rest: { endsAt: NOW - 1_000, totalMs: 90_000, origin: 0, advanceTo: 1 },
        }),
      },
      NOW
    );
    expect(parsed.active?.currentIndex).toBe(1);
    expect(parsed.active?.rest).toBeNull();
  });

  it('efface le repos expiré sans avancer si l’exercice d’origine n’est pas courant', () => {
    const parsed = parseAppState(
      {
        v: 1,
        active: makeActive('A', {
          currentIndex: 2,
          rest: { endsAt: NOW - 1_000, totalMs: 90_000, origin: 0, advanceTo: 1 },
        }),
      },
      NOW
    );
    expect(parsed.active?.currentIndex).toBe(2);
    expect(parsed.active?.rest).toBeNull();
  });

  it('clôture une séance terminée et avance un exercice fini hors repos', () => {
    const allDone = doneArrays('A').map((sets) => sets.map(() => true));
    expect(
      parseAppState({ v: 1, active: makeActive('A', { currentIndex: 0, done: allDone }) }, NOW)
        .active
    ).toBeNull();

    const firstDone = doneArrays('A');
    firstDone[0] = firstDone[0].map(() => true);
    const advanced = parseAppState(
      {
        v: 1,
        active: makeActive('A', { currentIndex: 0, done: firstDone, rest: null }),
      },
      NOW
    );
    expect(advanced.active?.currentIndex).toBe(1);

    const allSkipped = makeActive('A', {
      currentIndex: 0,
      skipped: PROGRAM.A.exercises.map(() => true),
    });
    expect(parseAppState({ v: 1, active: allSkipped }, NOW).active).toBeNull();
  });

  it('complète les exercices manquants d’une séance ancienne', () => {
    const partialDone = doneArrays('A').slice(0, 2);
    const parsed = parseAppState(
      {
        v: 1,
        active: makeActive('A', {
          currentIndex: 5,
          done: partialDone,
          skipped: undefined,
          rest: null,
          hold: null,
        }),
      },
      NOW
    );
    expect(parsed.active?.done).toHaveLength(7);
    expect(parsed.active?.done[0]).toHaveLength(4);
    expect(parsed.active?.done[2]).toEqual(Array(3).fill(false));
    expect(parsed.active?.skipped).toEqual(Array(7).fill(false));
    expect(parsed.active?.currentIndex).toBe(5);
  });

  it('retombe sur les réglages par défaut si les anciens champs sont invalides', () => {
    const parsed = parseAppState({ v: 1, theme: 'neon', soundOn: undefined }, NOW);
    expect(parsed.settings).toEqual({ theme: 'auto', sound: true });
    expect(parseAppState({ v: 1, soundOn: false }, NOW).settings.sound).toBe(false);
    expect(parseAppState({ v: 1, theme: 'light' }, NOW).settings.theme).toBe('light');
  });

  it('ignore le champ legacy v absent ou inattendu et migre le reste', () => {
    const withoutV = parseAppState({ history: [makeLog({ id: 'sans-v' })], theme: 'light' }, NOW);
    expect(withoutV.history.map((log) => log.id)).toEqual(['sans-v']);
    expect(withoutV.settings.theme).toBe('light');

    const v2 = parseAppState({ v: 2, history: [makeLog({ id: 'v2' })], soundOn: false }, NOW);
    expect(v2.history.map((log) => log.id)).toEqual(['v2']);
    expect(v2.settings.sound).toBe(false);

    const vString = parseAppState({ v: '1', history: [makeLog({ id: 'v-str' })] }, NOW);
    expect(vString.history.map((log) => log.id)).toEqual(['v-str']);
  });
});

describe('neutralisation des champs corrompus', () => {
  it('filtre les entrées d’historique invalides et répare les entrées minimales valides', () => {
    const minimal = {
      session: 'B',
      finishedAt: NOW - 1_000,
      durationSec: 600,
      setsDone: 5,
      setsTotal: 32,
    };
    const parsed = parseAppState(
      {
        v: 1,
        history: [
          makeLog({ id: 'ok' }),
          minimal,
          null,
          'texte',
          42,
          [],
          {},
          makeLog({ session: 'Z' }),
          makeLog({ finishedAt: Number.NaN }),
          makeLog({ finishedAt: 8.64e15 + 1 }),
          makeLog({ finishedAt: '1700000000000' }),
          makeLog({ setsDone: -1 }),
          makeLog({ setsDone: 33 }),
          makeLog({ setsDone: 1.5 }),
          makeLog({ setsTotal: 0 }),
          makeLog({ setsTotal: 32.5 }),
          makeLog({ durationSec: -5 }),
          makeLog({ durationSec: Number.POSITIVE_INFINITY }),
          makeLog({ setsDone: Number.NaN }),
        ],
      },
      NOW
    );

    expect(parsed.history).toEqual([
      {
        id: 'ok',
        programId: PRESET_PROGRAM_ID,
        programName: PRESET_PROGRAM_NAME,
        session: 'A',
        sessionName: 'Push A',
        startedAt: NOW - 2 * 24 * 60 * 60 * 1000 - 2_760_000,
        finishedAt: NOW - 2 * 24 * 60 * 60 * 1000,
        durationSec: 2760,
        setsDone: 28,
        setsTotal: 32,
        exercisesDone: 9,
        exercisesTotal: 10,
        skipped: 1,
      },
      {
        id: `s${NOW - 1_000}`,
        programId: PRESET_PROGRAM_ID,
        programName: PRESET_PROGRAM_NAME,
        session: 'B',
        sessionName: 'Pull A',
        startedAt: NOW - 1_000 - 600_000,
        finishedAt: NOW - 1_000,
        durationSec: 600,
        setsDone: 5,
        setsTotal: 32,
        exercisesDone: 0,
        exercisesTotal: 7,
        skipped: 0,
      },
    ]);
    parsed.history.forEach((log) => {
      expect(workoutLogSchema.safeParse(log).success).toBe(true);
    });
  });

  it('neutralise un historique non tableau et borne l’historique à 100 séances', () => {
    expect(parseAppState({ v: 1, history: 'pas un tableau' }, NOW).history).toEqual([]);
    const logs = Array.from({ length: MAX_HISTORY + 5 }, (_, index) =>
      makeLog({ id: `log-${index}`, finishedAt: NOW - index * 1000 })
    );
    const parsed = parseAppState({ v: 1, history: logs }, NOW);
    expect(parsed.history).toHaveLength(MAX_HISTORY);
    expect(parsed.history[0].id).toBe('log-0');
    expect(parsed.history[MAX_HISTORY - 1].id).toBe(`log-${MAX_HISTORY - 1}`);
  });

  it('rejette une séance active structurellement invalide', () => {
    const cases: Record<string, unknown>[] = [
      makeActive('A', { session: 'Z' }),
      makeActive('A', { done: [] }),
      makeActive('A', { done: [...doneArrays('A'), Array(3).fill(false)] }),
      makeActive('A', {
        done: doneArrays('A').map((sets, index) => (index === 0 ? [true] : sets)),
      }),
      makeActive('A', { done: 'invalide' }),
      makeActive('A', { done: undefined }),
      { session: 'A' },
    ];
    cases.forEach((active) => {
      expect(parseAppState({ v: 1, active }, NOW).active).toBeNull();
    });
    expect(parseAppState({ v: 1, active: 'invalide' }, NOW).active).toBeNull();
    expect(parseAppState({ v: 1, active: null }, NOW).active).toBeNull();
  });

  it('normalise les booléens, l’index courant et les champs optionnels de la séance active', () => {
    const done = doneArrays('A');
    const truthyDone = done.map((sets) => sets.map(() => 0));
    truthyDone[0][0] = 1 as unknown as number;
    const parsed = parseAppState(
      {
        v: 1,
        active: makeActive('A', {
          currentIndex: 99,
          done: truthyDone,
          skipped: { 1: true },
          startedAt: 'hier',
        }),
      },
      NOW
    );
    expect(parsed.active?.currentIndex).toBe(0);
    expect(parsed.active?.done[0][0]).toBe(true);
    expect(parsed.active?.done[0][1]).toBe(false);
    expect(parsed.active?.skipped[1]).toBe(true);
    expect(parsed.active?.skipped[0]).toBe(false);
    expect(parsed.active?.startedAt).toBe(NOW);

    const fractionalIndex = parseAppState(
      { v: 1, active: makeActive('A', { currentIndex: 1.5, startedAt: -10 }) },
      NOW
    );
    expect(fractionalIndex.active?.currentIndex).toBe(0);
    expect(fractionalIndex.active?.startedAt).toBe(NOW);
  });

  it('neutralise un repos invalide, borne sa durée et complète origine/avance', () => {
    const invalid = [
      { endsAt: Number.NaN, totalMs: 60_000, origin: 2, advanceTo: 2 },
      { endsAt: NOW + 1000, totalMs: Number.POSITIVE_INFINITY, origin: 2, advanceTo: 2 },
      { endsAt: NOW + 1000, totalMs: 60_000, origin: 99, advanceTo: 2 },
      { endsAt: NOW + 1000, totalMs: 60_000, origin: 2, advanceTo: -1 },
    ];
    invalid.forEach((rest) => {
      expect(
        parseAppState({ v: 1, active: makeActive('A', { rest }) }, NOW).active?.rest
      ).toBeNull();
    });

    const clamped = parseAppState(
      {
        v: 1,
        active: makeActive('A', {
          currentIndex: 2,
          rest: { endsAt: NOW + 60_000, totalMs: 10 },
        }),
      },
      NOW
    );
    expect(clamped.active?.rest).toEqual({
      endsAt: NOW + 60_000,
      totalMs: 1000,
      origin: 2,
      advanceTo: 2,
    });
  });

  it('neutralise un chrono de tenue invalide ou trop long', () => {
    expect(
      parseAppState(
        {
          v: 1,
          active: makeActive('C', {
            currentIndex: 6,
            hold: { elapsedMs: -1, running: true, startedAt: NOW },
          }),
        },
        NOW
      ).active?.hold
    ).toBeNull();

    const clamped = parseAppState(
      {
        v: 1,
        active: makeActive('C', {
          currentIndex: 6,
          hold: { elapsedMs: 99 * 60 * 60 * 1000, running: true, startedAt: 0 },
        }),
      },
      NOW
    );
    expect(clamped.active?.hold).toEqual({
      elapsedMs: MAX_HOLD_MS,
      running: false,
      startedAt: 0,
    });
  });
});

describe('état versionné courant', () => {
  it('valide et reprend tel quel un état v3 sain', () => {
    const current = {
      schemaVersion: SCHEMA_VERSION,
      selectedSession: 'B',
      active: {
        ...makeActive('B', { currentIndex: 0, rest: null }),
        programId: PRESET_PROGRAM_ID,
        programName: PRESET_PROGRAM_NAME,
        sessionName: 'Pull A',
        exercises: PROGRAM.B.exercises,
      },
      history: [
        {
          ...makeLog(),
          programId: PRESET_PROGRAM_ID,
          programName: PRESET_PROGRAM_NAME,
          sessionName: 'Push A',
        },
      ],
      settings: { theme: 'dark', sound: false },
      programs: [],
      selectedProgramId: PRESET_PROGRAM_ID,
      selectedProgramSessionId: null,
      reminders: {
        enabled: false,
        days: [],
        time: '18:00',
        timezone: null,
        programId: null,
        sessionId: null,
      },
    };
    const parsed = parseAppState(current, NOW);
    expect(parsed).toEqual(current as unknown as typeof parsed);
    expect(appStateSchema.safeParse(parsed).success).toBe(true);
  });

  it('normalise la préférence de thème : absent → dark, invalide → auto, valides préservés', () => {
    const base = {
      schemaVersion: SCHEMA_VERSION,
      selectedSession: 'A',
      active: null,
      history: [],
      programs: [],
      selectedProgramId: PRESET_PROGRAM_ID,
      selectedProgramSessionId: null,
    };

    expect(parseAppState(base, NOW).settings.theme).toBe('dark');
    expect(parseAppState({ ...base, settings: { sound: true } }, NOW).settings.theme).toBe('dark');
    expect(
      parseAppState({ ...base, settings: { theme: 'neon', sound: true } }, NOW).settings.theme
    ).toBe('auto');
    (['auto', 'light', 'dark'] as const).forEach((theme) => {
      expect(parseAppState({ ...base, settings: { theme, sound: true } }, NOW).settings.theme).toBe(
        theme
      );
    });

    expect(parseAppState({ v: 1, history: [] }, NOW).settings.theme).toBe('dark');
    expect(parseAppState({ v: 1, theme: 'neon', history: [] }, NOW).settings.theme).toBe('auto');
  });

  it('ignore les champs inconnus et neutralise réglages/historique invalides en v2', () => {
    const parsed = parseAppState(
      {
        schemaVersion: 2,
        selectedSession: 'Z',
        active: null,
        history: [makeLog({ id: 'valide', session: 'B' }), { id: 'casse' }, null],
        settings: { theme: 'neon', sound: 'oui', extra: true },
        extra: 'inconnu',
      },
      NOW
    );
    expect(parsed.selectedSession).toBe('C');
    expect(parsed.history).toHaveLength(1);
    expect(parsed.history[0].id).toBe('valide');
    expect(parsed.settings).toEqual({ theme: 'auto', sound: true });
    expect(parsed).not.toHaveProperty('extra');

    const soundOff = parseAppState(
      {
        schemaVersion: 2,
        selectedSession: 'A',
        active: null,
        history: [],
        settings: { theme: 'light', sound: false },
      },
      NOW
    );
    expect(soundOff.settings).toEqual({ theme: 'light', sound: false });
  });

  it('conserve historique et réglages si la séance active est invalide en v2', () => {
    const parsed = parseAppState(
      {
        schemaVersion: 2,
        selectedSession: 'B',
        active: makeActive('A', { done: [] }),
        history: [makeLog({ id: 'keep', session: 'B' })],
        settings: { theme: 'dark', sound: false },
      },
      NOW
    );
    expect(parsed.active).toBeNull();
    expect(parsed.selectedSession).toBe('B');
    expect(parsed.history.map((log) => log.id)).toEqual(['keep']);
    expect(parsed.settings).toEqual({ theme: 'dark', sound: false });
  });

  it('migre un état v2 sans perte et rejette les versions inconnues', () => {
    const rawV2 = {
      schemaVersion: 2,
      selectedSession: 'B',
      active: null,
      history: [makeLog()],
      settings: { theme: 'dark', sound: false },
    };
    const migrated = parseAppState(rawV2, NOW);
    expect(migrated.schemaVersion).toBe(SCHEMA_VERSION);
    expect(migrated.selectedSession).toBe('B');
    expect(migrated.history[0]).toMatchObject({
      programId: PRESET_PROGRAM_ID,
      programName: PRESET_PROGRAM_NAME,
      sessionName: 'Push A',
    });
    expect(migrated.settings).toEqual({ theme: 'dark', sound: false });
    expect(appStateSchema.safeParse(migrated).success).toBe(true);

    expect(parseAppState({ schemaVersion: 4, history: [] }, NOW)).toEqual(defaultAppState());
    expect(parseAppState({ schemaVersion: 1, history: [] }, NOW)).toEqual(defaultAppState());
    expect(parseAppState({ schemaVersion: '2', history: [] }, NOW)).toEqual(defaultAppState());
    [null, undefined, 'texte', 42, true, []].forEach((raw) => {
      expect(parseAppState(raw, NOW)).toEqual(defaultAppState());
    });
  });

  it('échoue sur une séance active incohérente ou une sélection divergente', () => {
    const base = parseAppState({ v: 1, history: [makeLog({ session: 'B' })] }, NOW);
    const active = parseAppState(
      { v: 1, active: makeActive('A', { currentIndex: 0 }), history: [] },
      NOW
    ).active;
    if (!active) throw new Error('Séance active attendue');
    const valid = { ...base, selectedSession: 'A' as const, active };
    expect(appStateSchema.safeParse(valid).success).toBe(true);

    const badDone = {
      ...valid,
      active: {
        ...active,
        done: active.done.map((sets, index) => (index === 0 ? [true] : sets)),
      },
    };
    expect(appStateSchema.safeParse(badDone).success).toBe(false);

    const mismatch = { ...base, selectedSession: 'B' as const, active };
    expect(appStateSchema.safeParse(mismatch).success).toBe(false);
  });

  it('expose une clé de stockage canonique unique', () => {
    expect(STORAGE_KEY).toBe('fullbody.v1');
    expect(LEGACY_STORAGE_KEY).toBe(STORAGE_KEY);
  });

  it('parse une chaîne stockée avec repli propre sur l’état par défaut', () => {
    const legacy = { v: 1, selectedSession: 'B', history: [makeLog()], theme: 'light' };
    expect(parseStoredAppState(JSON.stringify(legacy), NOW)).toEqual(parseAppState(legacy, NOW));
    expect(parseStoredAppState('{', NOW)).toEqual(defaultAppState());
    expect(parseStoredAppState('', NOW)).toEqual(defaultAppState());
    expect(parseStoredAppState(null, NOW)).toEqual(defaultAppState());
    expect(parseStoredAppState('null', NOW)).toEqual(defaultAppState());
    expect(parseStoredAppState('[]', NOW)).toEqual(defaultAppState());
  });

  it('migrateLegacyState est utilisable directement', () => {
    const migrated = migrateLegacyState({ v: 1, theme: 'dark' }, NOW);
    expect(migrated).toEqual({
      schemaVersion: SCHEMA_VERSION,
      selectedSession: 'A',
      active: null,
      history: [],
      settings: { theme: 'dark', sound: true },
      programs: [],
      selectedProgramId: PRESET_PROGRAM_ID,
      selectedProgramSessionId: null,
      reminders: {
        enabled: false,
        days: [],
        time: '18:00',
        timezone: null,
        programId: null,
        sessionId: null,
      },
    });
    expect(migrateLegacyState(null, NOW)).toEqual(defaultAppState());
  });

  it('defaultAppState renvoie des objets neufs et valides', () => {
    const first = defaultAppState();
    const second = defaultAppState();
    expect(first).toEqual(second);
    expect(first).not.toBe(second);
    const log = parseAppState({ v: 1, history: [makeLog()] }, NOW).history[0];
    first.history.push(log);
    expect(second.history).toEqual([]);
    expect(appStateSchema.safeParse(second).success).toBe(true);
  });
});
