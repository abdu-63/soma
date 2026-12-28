import { parsePwaExport } from '@/transfer';

import {
  PRESET_PROGRAM_ID,
  SCHEMA_VERSION,
  adjustReminderTime,
  appStateSchema,
  defaultAppState,
  defaultReminderSettings,
  describeReminderSchedule,
  mergeImportedPrograms,
  normalizeReminderDays,
  normalizeReminderSettings,
  parseAppState,
  reconcileReminderTarget,
  validateReminderSettings,
} from '@/domain';
import type { AppState, CustomProgram, ReminderSettings } from '@/domain';

const NOW = Date.UTC(2026, 11, 26, 10, 0, 0);

const program: CustomProgram = {
  id: 'prog-1',
  name: 'Maison',
  sessions: [
    {
      id: 'session-1',
      name: 'Haut',
      exercises: [{ id: 'ex-1', exerciseId: 'pompes', sets: 3, reps: '10', rest: 60 }],
    },
    { id: 'session-2', name: 'Bas', exercises: [] },
  ],
  createdAt: 1,
  updatedAt: 1,
};

function enabledReminders(overrides: Partial<ReminderSettings> = {}): ReminderSettings {
  return {
    enabled: true,
    days: [0, 2, 4],
    time: '18:30',
    timezone: 'Europe/Paris',
    programId: null,
    sessionId: null,
    ...overrides,
  };
}

describe('modèle des rappels (P3.1)', () => {
  it('définit des rappels neutres par défaut (désactivés, aucun jour)', () => {
    expect(defaultReminderSettings()).toEqual({
      enabled: false,
      days: [],
      time: '18:00',
      timezone: null,
      programId: null,
      sessionId: null,
    });
    expect(defaultAppState().reminders).toEqual(defaultReminderSettings());
  });

  it('valide heure, jours, fuseau et cible avant activation', () => {
    expect(validateReminderSettings(enabledReminders())).toEqual({
      ok: true,
      reminders: enabledReminders(),
    });
    expect(validateReminderSettings(enabledReminders({ days: [4, 0, 2, 0] }))).toEqual({
      ok: true,
      reminders: enabledReminders({ days: [0, 2, 4] }),
    });
    expect(validateReminderSettings(enabledReminders({ enabled: false, days: [] })).ok).toBe(true);
    expect(validateReminderSettings(enabledReminders({ days: [] }))).toEqual({
      ok: false,
      error: 'Choisis au moins un jour pour activer les rappels.',
    });
    expect(validateReminderSettings(enabledReminders({ time: '25:00' }))).toEqual({
      ok: false,
      error: 'Choisis une heure valide au format HH:MM.',
    });
    expect(validateReminderSettings(enabledReminders({ time: '18:5' })).ok).toBe(false);
    expect(validateReminderSettings(enabledReminders({ days: [7] })).ok).toBe(false);
    expect(validateReminderSettings(enabledReminders({ days: [1.5] })).ok).toBe(false);
    expect(validateReminderSettings(enabledReminders({ timezone: 'Mars/Olympus' })).ok).toBe(false);
    expect(
      validateReminderSettings(enabledReminders({ programId: PRESET_PROGRAM_ID, sessionId: 'Z' }))
        .ok
    ).toBe(false);
    expect(
      validateReminderSettings(enabledReminders({ programId: PRESET_PROGRAM_ID, sessionId: 'C' }))
        .ok
    ).toBe(true);
    expect(
      validateReminderSettings(enabledReminders({ programId: 'inconnu', sessionId: null }), [
        program,
      ])
    ).toEqual({ ok: false, error: 'Programme de rappel introuvable.' });
    expect(
      validateReminderSettings(enabledReminders({ programId: 'prog-1', sessionId: 'nope' }), [
        program,
      ])
    ).toEqual({ ok: false, error: 'Séance de rappel introuvable.' });
    expect(
      validateReminderSettings(enabledReminders({ programId: 'prog-1', sessionId: 'session-2' }), [
        program,
      ])
    ).toEqual({
      ok: true,
      reminders: enabledReminders({ programId: 'prog-1', sessionId: 'session-2' }),
    });
    expect(validateReminderSettings(enabledReminders({ sessionId: 'A' })).ok).toBe(true);
    expect(validateReminderSettings(enabledReminders({ programId: null, sessionId: 'A' })).ok).toBe(
      true
    );
    const normalized = validateReminderSettings(
      enabledReminders({ programId: null, sessionId: 'A' })
    );
    expect(normalized.ok && normalized.reminders.sessionId).toBeNull();
  });

  it('normalise les jours et décale l’heure avec bouclage minuit', () => {
    expect(normalizeReminderDays([6, 0, 6, 9, -1, '1'])).toEqual([0, 6]);
    expect(normalizeReminderDays('nope')).toEqual([]);
    expect(adjustReminderTime('23:50', 0, 20)).toBe('00:10');
    expect(adjustReminderTime('00:05', 0, -10)).toBe('23:55');
    expect(adjustReminderTime('18:30', 1, 0)).toBe('19:30');
    expect(adjustReminderTime('18:30', 0, 5)).toBe('18:35');
    expect(adjustReminderTime('invalide', 0, 0)).toBe('18:00');
  });

  it('décrit le résumé en français', () => {
    expect(describeReminderSchedule(defaultReminderSettings())).toBe('Rappels désactivés');
    expect(describeReminderSchedule(enabledReminders())).toBe(
      'Rappels : lundi, mercredi, vendredi à 18:30'
    );
    expect(describeReminderSchedule(enabledReminders({ days: [6] }))).toBe(
      'Rappels : dimanche à 18:30'
    );
  });

  it('normalise les champs invalides sans jamais activer sans jour', () => {
    expect(
      normalizeReminderSettings(
        {
          enabled: true,
          days: [],
          time: '99:99',
          timezone: 'Invalid/Zone',
          programId: 'prog-1',
          sessionId: 'session-1',
        },
        [program]
      )
    ).toEqual({
      enabled: false,
      days: [],
      time: '18:00',
      timezone: null,
      programId: 'prog-1',
      sessionId: 'session-1',
    });
    expect(
      normalizeReminderSettings(
        {
          enabled: true,
          days: [4, 4, 0, 8],
          time: '07:15',
          timezone: 'Europe/Paris',
          programId: 'disparu',
          sessionId: 'session-1',
        },
        [program]
      )
    ).toEqual({
      enabled: true,
      days: [0, 4],
      time: '07:15',
      timezone: 'Europe/Paris',
      programId: null,
      sessionId: null,
    });
    expect(
      normalizeReminderSettings(
        {
          enabled: true,
          days: [1],
          time: '12:00',
          timezone: null,
          programId: 'prog-1',
          sessionId: 'session-supprimee',
        },
        [program]
      )
    ).toEqual({
      enabled: true,
      days: [1],
      time: '12:00',
      timezone: null,
      programId: 'prog-1',
      sessionId: null,
    });
    expect(normalizeReminderSettings(null)).toEqual(defaultReminderSettings());
  });

  it('réconcilie la cible quand un programme ou une séance disparaît', () => {
    expect(
      reconcileReminderTarget(enabledReminders({ programId: 'prog-1', sessionId: 'session-2' }), [
        program,
      ])
    ).toEqual(enabledReminders({ programId: 'prog-1', sessionId: 'session-2' }));
    expect(
      reconcileReminderTarget(enabledReminders({ programId: 'prog-1', sessionId: 'session-2' }), [])
    ).toEqual(enabledReminders({ programId: null, sessionId: null }));
    expect(
      reconcileReminderTarget(enabledReminders({ programId: 'prog-1', sessionId: 'disparue' }), [
        program,
      ])
    ).toEqual(enabledReminders({ programId: 'prog-1', sessionId: null }));
  });
});

describe('rétrocompatibilité du schéma d’état avec les rappels', () => {
  const legacyV3: Record<string, unknown> = {
    schemaVersion: SCHEMA_VERSION,
    selectedSession: 'A',
    active: null,
    history: [],
    settings: { theme: 'light', sound: false },
    programs: [],
    selectedProgramId: PRESET_PROGRAM_ID,
    selectedProgramSessionId: null,
  };

  it('charge un état v3 existant sans reminders avec les valeurs par défaut', () => {
    const parsed = parseAppState(legacyV3, NOW);
    expect(parsed.reminders).toEqual(defaultReminderSettings());
    expect(parsed.settings).toEqual({ theme: 'light', sound: false });
    expect(appStateSchema.safeParse(parsed).success).toBe(true);
    const parsedSchema = appStateSchema.parse(legacyV3);
    expect(parsedSchema.reminders).toEqual(defaultReminderSettings());
  });

  it('migre un état v2 sans reminders et conserve un état v3 avec rappels', () => {
    expect(parseAppState({ ...legacyV3, schemaVersion: 2 }, NOW).reminders).toEqual(
      defaultReminderSettings()
    );
    const withReminders = { ...legacyV3, reminders: enabledReminders() };
    expect(parseAppState(withReminders, NOW).reminders).toEqual(enabledReminders());
    expect(parseAppState(parseAppState(withReminders, NOW), NOW).reminders).toEqual(
      enabledReminders()
    );
  });

  it('nettoie des rappels corrompus et refuse une activation sans jour dans le schéma', () => {
    const parsed = parseAppState(
      {
        ...legacyV3,
        reminders: { enabled: true, days: [], time: '25:00', timezone: 42, programId: 9 },
      },
      NOW
    );
    expect(parsed.reminders).toEqual(defaultReminderSettings());

    const state: AppState = { ...defaultAppState(), reminders: enabledReminders() };
    expect(appStateSchema.safeParse(state).success).toBe(true);
    expect(
      appStateSchema.safeParse({
        ...state,
        reminders: enabledReminders({ days: [] }),
      }).success
    ).toBe(false);
    expect(
      appStateSchema.safeParse({
        ...state,
        reminders: enabledReminders({ time: '99:00' }),
      }).success
    ).toBe(false);
    expect(
      appStateSchema.safeParse({
        ...state,
        reminders: enabledReminders({ days: [0, 0] }),
      }).success
    ).toBe(false);
    expect(
      appStateSchema.safeParse({
        ...state,
        reminders: enabledReminders({ programId: 'prog-absent' }),
      }).success
    ).toBe(false);
  });

  it('conserve une cible personnalisée valide dans l’état', () => {
    const withProgram: AppState = {
      ...defaultAppState(),
      programs: [program],
      reminders: enabledReminders({ programId: 'prog-1', sessionId: 'session-2' }),
    };
    expect(appStateSchema.safeParse(withProgram).success).toBe(true);
    expect(parseAppState(JSON.parse(JSON.stringify(withProgram)), NOW)).toEqual(withProgram);
  });

  it('réconcilie et revalide les rappels après fusion d’un import sans programmes', () => {
    const imported: AppState = {
      ...defaultAppState(),
      reminders: enabledReminders({ programId: 'prog-1', sessionId: 'session-2' }),
    };
    const merged = mergeImportedPrograms(imported, {
      programs: [program],
      selectedProgramId: PRESET_PROGRAM_ID,
      selectedProgramSessionId: null,
    });
    expect(merged.programs).toEqual([program]);
    expect(merged.reminders).toEqual(
      enabledReminders({ programId: 'prog-1', sessionId: 'session-2' })
    );
    expect(appStateSchema.safeParse(merged).success).toBe(true);

    const mergedMissing = mergeImportedPrograms(
      {
        ...defaultAppState(),
        reminders: enabledReminders({ programId: 'prog-absent', sessionId: 'session-1' }),
      },
      {
        programs: [program],
        selectedProgramId: PRESET_PROGRAM_ID,
        selectedProgramSessionId: null,
      }
    );
    expect(mergedMissing.reminders).toEqual(enabledReminders({ programId: null, sessionId: null }));
    expect(appStateSchema.safeParse(mergedMissing).success).toBe(true);
  });

  it('importe un export v3 sans programmes en conservant la cible d’un programme local', () => {
    const exportPayload = {
      schemaVersion: SCHEMA_VERSION,
      selectedSession: 'A',
      active: null,
      history: [],
      settings: { theme: 'dark', sound: true },
      programs: [],
      selectedProgramId: PRESET_PROGRAM_ID,
      selectedProgramSessionId: null,
      reminders: enabledReminders({ programId: 'prog-1', sessionId: 'session-2' }),
    };
    const result = parsePwaExport(JSON.stringify(exportPayload), NOW, {
      programs: [program],
      selectedProgramId: PRESET_PROGRAM_ID,
      selectedProgramSessionId: null,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.programs).toEqual([program]);
    expect(result.state.reminders).toEqual(
      enabledReminders({ programId: 'prog-1', sessionId: 'session-2' })
    );
    expect(appStateSchema.safeParse(result.state).success).toBe(true);
  });
});
