import {
  createCustomProgram,
  deleteCustomProgram,
  updateReminderSettings,
} from '@/screens/appState';
import { clearAllData } from '@/screens/appState';
import { defaultAppState } from '@/domain';
import { stateStore } from '@/storage';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
  },
}));

describe('actions de réglages des rappels', () => {
  beforeEach(async () => {
    stateStore.setState(defaultAppState());
    await stateStore.flush();
  });

  it('refuse une heure invalide ou une activation sans jour sans modifier l’état', () => {
    expect(updateReminderSettings({ time: '25:00' })).toEqual({
      ok: false,
      error: 'Choisis une heure valide au format HH:MM.',
    });
    expect(updateReminderSettings({ enabled: true })).toEqual({
      ok: false,
      error: 'Choisis au moins un jour pour activer les rappels.',
    });
    expect(stateStore.getState().reminders).toEqual(defaultAppState().reminders);
    expect(updateReminderSettings({ timezone: 'Mars/Olympus' }).ok).toBe(false);

    const success = updateReminderSettings({
      enabled: true,
      days: [4, 0, 2],
      time: '18:30',
      timezone: 'Europe/Paris',
    });
    expect(success.ok).toBe(true);
    expect(stateStore.getState().reminders).toEqual({
      enabled: true,
      days: [0, 2, 4],
      time: '18:30',
      timezone: 'Europe/Paris',
      programId: null,
      sessionId: null,
    });
  });

  it('réconcilie la cible quand le programme personnalisé visé est supprimé', () => {
    const created = createCustomProgram('Maison', 100);
    if (!created.ok || !created.program) throw new Error('création attendue');
    const programId = created.program.id;
    const sessionId = created.program.sessions[0]?.id;
    if (!sessionId) throw new Error('séance attendue');
    expect(
      updateReminderSettings({
        enabled: true,
        days: [0],
        programId,
        sessionId,
      }).ok
    ).toBe(true);
    expect(deleteCustomProgram(programId).ok).toBe(true);
    expect(stateStore.getState().reminders).toMatchObject({
      enabled: true,
      days: [0],
      programId: null,
      sessionId: null,
    });
  });

  it('réinitialise les rappels lors de l’effacement des données locales', async () => {
    updateReminderSettings({ enabled: true, days: [0], time: '19:00' });
    stateStore.setState((current) => ({
      ...current,
      settings: { theme: 'light', sound: false },
    }));
    await clearAllData();
    expect(stateStore.getState().reminders).toEqual(defaultAppState().reminders);
    expect(stateStore.getState().settings).toEqual({ theme: 'light', sound: false });
  });
});
