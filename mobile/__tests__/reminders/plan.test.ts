import { PRESET_PROGRAM_ID, defaultAppState, defaultReminderSettings } from '@/domain';
import type { AppState, CustomProgram, WorkoutLog } from '@/domain';
import {
  REMINDER_MAX_SCHEDULED,
  applyReminderSelection,
  buildReminderDeepLink,
  buildReminderPlan,
  parseReminderDeepLink,
  parseReminderNotificationData,
  reminderBodyForSession,
  reminderTitleForSession,
  resolveReminderTarget,
} from '@/reminders';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
  },
}));

const NOW = Date.UTC(2027, 0, 4, 9, 0, 0); // lundi 10:00 CET à Paris

const customProgram: CustomProgram = {
  id: 'prog-1',
  name: 'Maison',
  sessions: [
    {
      id: 'session-1',
      name: 'Haut du corps',
      exercises: [{ id: 'ex-1', exerciseId: 'pompes', sets: 3, reps: '10', rest: 60 }],
    },
    {
      id: 'session-2',
      name: 'Bas du corps',
      exercises: [{ id: 'ex-2', exerciseId: 'squat', sets: 4, reps: '8', rest: 90 }],
    },
  ],
  createdAt: 1,
  updatedAt: 1,
};

function log(overrides: Partial<WorkoutLog>): WorkoutLog {
  return {
    id: `log-${overrides.finishedAt ?? 1}-${Math.random()}`,
    programId: PRESET_PROGRAM_ID,
    programName: 'Full body maison',
    session: 'A',
    sessionName: 'Séance A',
    startedAt: 1,
    finishedAt: 2,
    durationSec: 600,
    setsDone: 10,
    setsTotal: 10,
    exercisesDone: 5,
    exercisesTotal: 5,
    skipped: 0,
    ...overrides,
  };
}

function stateWith(overrides: Partial<AppState> = {}): AppState {
  return { ...defaultAppState(), ...overrides };
}

describe('cible et contenu des rappels', () => {
  it('propose le cycle des séances selon l’historique et la séance suivante cyclique d’un programme personnalisé', () => {
    expect(resolveReminderTarget(stateWith(), defaultReminderSettings())).toEqual({
      programId: PRESET_PROGRAM_ID,
      sessionId: 'A',
    });
    expect(
      resolveReminderTarget(
        stateWith({ history: [log({ session: 'A', finishedAt: 10 })] }),
        defaultReminderSettings()
      )
    ).toEqual({ programId: PRESET_PROGRAM_ID, sessionId: 'B' });
    expect(
      resolveReminderTarget(
        stateWith({ history: [log({ session: 'B', finishedAt: 10 })] }),
        defaultReminderSettings()
      )
    ).toEqual({ programId: PRESET_PROGRAM_ID, sessionId: 'C' });
    expect(
      resolveReminderTarget(
        stateWith({ history: [log({ session: 'D', finishedAt: 10 })] }),
        defaultReminderSettings()
      )
    ).toEqual({ programId: PRESET_PROGRAM_ID, sessionId: 'A' });

    const logs = [
      log({
        programId: 'prog-1',
        programName: 'Maison',
        session: 'session-1',
        sessionName: 'Haut du corps',
        finishedAt: 20,
      }),
    ];
    expect(
      resolveReminderTarget(
        stateWith({ programs: [customProgram], history: logs }),
        defaultReminderSettings()
      )
    ).toEqual({ programId: 'prog-1', sessionId: 'session-2' });

    const lastSessionLogs = [
      log({
        programId: 'prog-1',
        programName: 'Maison',
        session: 'session-2',
        sessionName: 'Bas du corps',
        finishedAt: 30,
      }),
    ];
    expect(
      resolveReminderTarget(
        stateWith({ programs: [customProgram], history: lastSessionLogs }),
        defaultReminderSettings()
      )
    ).toEqual({ programId: 'prog-1', sessionId: 'session-1' });
  });

  it('respecte un programme/séance explicite et retombe sur la suggestion si la cible a disparu', () => {
    const state = stateWith({
      programs: [customProgram],
      history: [log({ session: 'A', finishedAt: 10 })],
    });
    expect(
      resolveReminderTarget(state, {
        ...defaultReminderSettings(),
        programId: PRESET_PROGRAM_ID,
        sessionId: 'A',
      })
    ).toEqual({ programId: PRESET_PROGRAM_ID, sessionId: 'A' });
    expect(
      resolveReminderTarget(state, {
        ...defaultReminderSettings(),
        programId: 'prog-1',
        sessionId: 'session-1',
      })
    ).toEqual({ programId: 'prog-1', sessionId: 'session-1' });
    expect(
      resolveReminderTarget(state, {
        ...defaultReminderSettings(),
        programId: 'prog-1',
        sessionId: null,
      })
    ).toEqual({ programId: 'prog-1', sessionId: 'session-1' });
    expect(
      resolveReminderTarget(state, {
        ...defaultReminderSettings(),
        programId: 'supprime',
        sessionId: 'session-1',
      })
    ).toEqual({ programId: PRESET_PROGRAM_ID, sessionId: 'B' });
  });

  it('construit un titre/corps français clair et des deep links valides', () => {
    expect(reminderTitleForSession(PRESET_PROGRAM_ID, 'A', 'Push A')).toBe(
      "C'est l'heure de ta séance Push A"
    );
    expect(reminderTitleForSession('prog-1', 'session-1', 'Haut du corps')).toBe(
      "C'est l'heure de ta séance Haut du corps"
    );
    expect(reminderTitleForSession('prog-1', 'session-1', 'Séance Haut')).toBe(
      "C'est l'heure de ta séance Haut"
    );
    expect(reminderBodyForSession('Push / Pull maison', 7, 40)).toBe(
      "« Push / Pull maison » t'attend : 7 exercices · ~40 min. Ouvre Soma pour t'entraîner."
    );
    expect(reminderBodyForSession('Maison', 0, 0)).toContain('séance à compléter');

    const url = buildReminderDeepLink('prog-1', 'session-1');
    expect(url).toBe('soma://player?programId=prog-1&session=session-1');
    expect(parseReminderDeepLink(url)).toEqual({
      programId: 'prog-1',
      sessionId: 'session-1',
    });
    expect(parseReminderDeepLink('soma://player?session=B')).toEqual({
      programId: PRESET_PROGRAM_ID,
      sessionId: 'B',
    });
    expect(parseReminderDeepLink('https://example.fr')).toBeNull();
    expect(parseReminderDeepLink('soma://player?programId=prog-1')).toBeNull();
    expect(
      parseReminderNotificationData({
        url,
        programId: 'prog-1',
        sessionId: 'session-1',
      })
    ).toEqual({ programId: 'prog-1', sessionId: 'session-1' });
    expect(parseReminderNotificationData({ url })).toEqual({
      programId: 'prog-1',
      sessionId: 'session-1',
    });
    expect(parseReminderNotificationData({ url: 'nope' })).toBeNull();
    expect(parseReminderNotificationData(null)).toBeNull();
  });
});

describe('plan de notifications locales', () => {
  it('planifie les 8 prochaines semaines pour les jours choisis (≤ 56 notifications)', () => {
    const state = stateWith({
      programs: [customProgram],
      reminders: {
        enabled: true,
        days: [0, 2, 4],
        time: '18:30',
        timezone: 'Europe/Paris',
        programId: null,
        sessionId: null,
      },
    });
    const plan = buildReminderPlan(state, NOW);
    expect(plan.items).toHaveLength(24);
    expect(plan.timeZone).toBe('Europe/Paris');
    expect(plan.target).toEqual({ programId: PRESET_PROGRAM_ID, sessionId: 'A' });
    expect(plan.items[0]).toMatchObject({
      identifier: `soma-reminder-${Date.UTC(2027, 0, 4, 17, 30)}`,
      date: Date.UTC(2027, 0, 4, 17, 30),
      content: {
        title: "C'est l'heure de ta séance Push A",
        body: expect.stringContaining('Push / Pull maison'),
        data: {
          kind: 'soma-reminder',
          url: 'soma://player?programId=full-body-maison&session=A',
          programId: 'full-body-maison',
          sessionId: 'A',
        },
      },
    });
    expect(plan.items[1]?.date).toBe(Date.UTC(2027, 0, 6, 17, 30));
    expect(plan.items[2]?.date).toBe(Date.UTC(2027, 0, 8, 17, 30));
    expect(new Set(plan.items.map((item) => item.identifier)).size).toBe(24);

    const allDays = buildReminderPlan(
      { ...state, reminders: { ...state.reminders, days: [0, 1, 2, 3, 4, 5, 6] } },
      NOW
    );
    expect(allDays.items).toHaveLength(REMINDER_MAX_SCHEDULED);
    expect(REMINDER_MAX_SCHEDULED).toBe(56);
  });

  it('respecte la cible personnalisée et la signature stable', () => {
    const state = stateWith({
      programs: [customProgram],
      reminders: {
        enabled: true,
        days: [1],
        time: '07:15',
        timezone: 'Europe/Paris',
        programId: 'prog-1',
        sessionId: 'session-2',
      },
    });
    const plan = buildReminderPlan(state, NOW);
    expect(plan.items).toHaveLength(8);
    expect(plan.target).toEqual({ programId: 'prog-1', sessionId: 'session-2' });
    expect(plan.items[0]?.content.title).toBe("C'est l'heure de ta séance Bas du corps");
    expect(plan.items[0]?.content.data.url).toBe(
      'soma://player?programId=prog-1&session=session-2'
    );
    expect(buildReminderPlan(state, NOW).signature).toBe(plan.signature);
    expect(
      buildReminderPlan({ ...state, reminders: { ...state.reminders, time: '07:20' } }, NOW)
        .signature
    ).not.toBe(plan.signature);
    const followCustomState = stateWith({
      programs: [customProgram],
      reminders: {
        enabled: true,
        days: [1],
        time: '07:15',
        timezone: 'Europe/Paris',
        programId: 'prog-1',
        sessionId: null,
      },
      history: [
        log({
          programId: 'prog-1',
          programName: 'Maison',
          session: 'session-2',
          sessionName: 'Bas du corps',
          finishedAt: NOW,
        }),
      ],
    });
    const followPlan = buildReminderPlan(followCustomState, NOW);
    expect(followPlan.target).toEqual({ programId: 'prog-1', sessionId: 'session-1' });
    expect(
      buildReminderPlan(
        {
          ...followCustomState,
          history: [
            log({
              programId: 'prog-1',
              programName: 'Maison',
              session: 'session-1',
              sessionName: 'Haut du corps',
              finishedAt: NOW,
            }),
          ],
        },
        NOW
      ).signature
    ).not.toBe(followPlan.signature);
    expect(
      buildReminderPlan({ ...state, history: [log({ session: 'B', finishedAt: NOW })] }, NOW)
        .signature
    ).toBe(plan.signature);
  });

  it('ne planifie rien si désactivé ou sans jour', () => {
    expect(buildReminderPlan(stateWith(), NOW).items).toEqual([]);
    expect(buildReminderPlan(stateWith(), NOW).signature).toBe('disabled');
    const noDays = stateWith({
      reminders: { ...defaultReminderSettings(), enabled: true, days: [] },
    });
    expect(buildReminderPlan(noDays, NOW).items).toEqual([]);
  });

  it('applique la séance proposée à la sélection sans démarrer de séance', () => {
    const state = stateWith();
    const selectedPreset = applyReminderSelection(state, {
      programId: PRESET_PROGRAM_ID,
      sessionId: 'B',
    });
    expect(selectedPreset.selectedSession).toBe('B');
    expect(selectedPreset.active).toBeNull();
    const customState = stateWith({ programs: [customProgram] });
    const selectedCustom = applyReminderSelection(customState, {
      programId: 'prog-1',
      sessionId: 'session-1',
    });
    expect(selectedCustom.selectedProgramId).toBe('prog-1');
    expect(selectedCustom.selectedProgramSessionId).toBe('session-1');
    expect(selectedCustom.active).toBeNull();
    expect(applyReminderSelection(customState, { programId: 'prog-1', sessionId: 'autre' })).toBe(
      customState
    );
    const activeState = stateWith({
      active: {
        programId: PRESET_PROGRAM_ID,
        programName: 'Full body maison',
        session: 'A',
        sessionName: 'Séance A',
        exercises: [],
        startedAt: 1,
        currentIndex: 0,
        done: [],
        skipped: [],
        rest: null,
        hold: null,
      },
    });
    expect(
      applyReminderSelection(activeState, { programId: PRESET_PROGRAM_ID, sessionId: 'B' })
    ).toBe(activeState);
  });
});
