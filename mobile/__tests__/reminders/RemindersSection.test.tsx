import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as Notifications from 'expo-notifications';
import { AppState as RuntimeAppState, Linking } from 'react-native';

import { defaultAppState, detectDeviceTimeZone } from '@/domain';
import type { AppState, CustomProgram, ReminderSettings } from '@/domain';
import {
  getReminderReplanStatus,
  replanReminders,
  resetReminderReplanStatus,
  waitForReminderReplans,
} from '@/reminders';
import { RemindersSection } from '@/screens';
import { stateStore } from '@/storage';
import { ThemeProvider } from '@/theme';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
  },
}));

jest.mock('react-native-gesture-handler', () => {
  const React = jest.requireActual('react') as typeof import('react');
  return {
    GestureHandlerRootView: ({ children }: { children?: React.ReactNode }) =>
      React.createElement(React.Fragment, null, children),
    GestureDetector: ({ children }: { children?: React.ReactNode }) =>
      React.createElement(React.Fragment, null, children),
    usePanGesture: () => ({}),
  };
});

jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({
  __esModule: true,
  default: jest.fn(() => 'light'),
}));

const customProgram: CustomProgram = {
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

function permission(
  status: 'granted' | 'denied' | 'undetermined',
  canAskAgain = true
): Notifications.NotificationPermissionsStatus {
  return {
    status,
    granted: status === 'granted',
    canAskAgain,
    expires: 'never',
  } as unknown as Notifications.NotificationPermissionsStatus;
}

function reminders(overrides: Partial<ReminderSettings> = {}): ReminderSettings {
  return {
    enabled: false,
    days: [0, 2, 4],
    time: '18:30',
    timezone: 'Europe/Paris',
    programId: null,
    sessionId: null,
    ...overrides,
  };
}

function renderSection() {
  return render(
    <ThemeProvider>
      <RemindersSection deviceTimeZone={() => 'Europe/Paris'} now={() => Date.UTC(2027, 0, 4, 9)} />
    </ThemeProvider>
  );
}

function setState(overrides: Partial<AppState>) {
  stateStore.setState({ ...defaultAppState(), ...overrides });
}

describe('Réglages des rappels (écran Progrès)', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    resetReminderReplanStatus();
    jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue(permission('granted'));
    jest.mocked(Notifications.requestPermissionsAsync).mockResolvedValue(permission('granted'));
    jest
      .mocked(Notifications.scheduleNotificationAsync)
      .mockImplementation(
        async (request: { identifier?: string }) => request.identifier ?? 'notification-id'
      );
    jest.mocked(Notifications.getAllScheduledNotificationsAsync).mockResolvedValue([]);
    stateStore.setState(defaultAppState());
    await stateStore.flush();
  });

  afterEach(async () => {
    await waitForReminderReplans();
    jest.restoreAllMocks();
  });

  it('affiche l’état par défaut neutre et permet de choisir jours et heure', async () => {
    await renderSection();
    expect(screen.getByText('Rappels de séance')).toBeOnTheScreen();
    expect(screen.getByTestId('reminders-summary')).toHaveTextContent('Rappels désactivés');
    const toggle = screen.getByRole('switch', { name: 'Rappels de séance' });
    expect(toggle.props.accessibilityState).toEqual({ checked: false, disabled: false });
    const monday = screen.getByRole('button', { name: 'Lundi' });
    expect(monday.props.accessibilityState).toEqual({ selected: false });
    ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'].forEach((day) => {
      expect(screen.getByRole('button', { name: day })).toBeOnTheScreen();
    });
    expect(screen.getByTestId('reminders-time')).toHaveTextContent('18:00');

    await fireEvent.press(screen.getByTestId('reminder-day-0'));
    await fireEvent.press(screen.getByTestId('reminder-day-2'));
    await fireEvent.press(screen.getByTestId('reminder-day-4'));
    expect(stateStore.getState().reminders.days).toEqual([0, 2, 4]);
    expect(screen.getByRole('button', { name: 'Lundi' }).props.accessibilityState).toEqual({
      selected: true,
    });
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();

    for (let index = 0; index < 6; index += 1) {
      await fireEvent.press(screen.getByTestId('reminder-minute-plus'));
    }
    expect(stateStore.getState().reminders.time).toBe('18:30');
    expect(screen.getByTestId('reminders-time')).toHaveTextContent('18:30');
    for (let index = 0; index < 12; index += 1) {
      await fireEvent.press(screen.getByTestId('reminder-hour-minus'));
    }
    expect(stateStore.getState().reminders.time).toBe('06:30');
    for (let index = 0; index < 12; index += 1) {
      await fireEvent.press(screen.getByTestId('reminder-hour-plus'));
    }
    expect(stateStore.getState().reminders.time).toBe('18:30');
  });

  it('refuse d’activer sans jour sélectionné et affiche un message', async () => {
    setState({ reminders: reminders({ days: [] }) });
    await renderSection();
    await fireEvent.press(screen.getByRole('switch', { name: 'Rappels de séance' }));
    await waitFor(() => {
      expect(screen.getByTestId('reminders-validation-error')).toHaveTextContent(
        'Choisis au moins un jour pour activer les rappels.'
      );
    });
    expect(stateStore.getState().reminders.enabled).toBe(false);
    expect(Notifications.getPermissionsAsync).not.toHaveBeenCalled();
    expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
  });

  it('active directement si la permission est déjà accordée puis planifie', async () => {
    setState({ reminders: reminders({ enabled: false }) });
    await renderSection();
    await fireEvent.press(screen.getByRole('switch', { name: 'Rappels de séance' }));
    await waitFor(() => {
      expect(stateStore.getState().reminders.enabled).toBe(true);
    });
    expect(screen.getByTestId('reminders-summary')).toHaveTextContent(
      'Rappels : lundi, mercredi, vendredi à 18:30'
    );
    expect(
      screen.getByRole('switch', { name: 'Rappels de séance' }).props.accessibilityState
    ).toEqual({ checked: true, disabled: false });
    expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(24);
    });
  });

  it('affiche l’explication avant la demande de permission puis active après accord', async () => {
    setState({ reminders: reminders({ enabled: false, days: [0], time: '18:30' }) });
    jest
      .mocked(Notifications.getPermissionsAsync)
      .mockResolvedValueOnce(permission('undetermined'));
    jest.mocked(Notifications.requestPermissionsAsync).mockResolvedValue(permission('granted'));
    await renderSection();
    await fireEvent.press(screen.getByRole('switch', { name: 'Rappels de séance' }));
    await waitFor(() => {
      expect(screen.getByText('Activer les rappels de séance ?')).toBeOnTheScreen();
    });
    expect(screen.getByText(/Aucune donnée n’est envoyée/)).toBeOnTheScreen();
    expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
    expect(stateStore.getState().reminders.enabled).toBe(false);

    await fireEvent.press(screen.getByTestId('reminders-permission-dialog-confirm'));
    await waitFor(() => {
      expect(stateStore.getState().reminders.enabled).toBe(true);
    });
    expect(Notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('reminders-summary')).toHaveTextContent('Rappels : lundi à 18:30');
    await waitFor(() => {
      expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(8);
    });
  });

  it('gère le refus de permission avec message et accès aux réglages système', async () => {
    setState({ reminders: reminders({ enabled: false, days: [0] }) });
    jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue(permission('undetermined'));
    jest
      .mocked(Notifications.requestPermissionsAsync)
      .mockResolvedValue(permission('denied', false));
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    await renderSection();
    await fireEvent.press(screen.getByRole('switch', { name: 'Rappels de séance' }));
    await waitFor(() => {
      expect(screen.getByTestId('reminders-permission-dialog-confirm')).toBeOnTheScreen();
    });
    await fireEvent.press(screen.getByTestId('reminders-permission-dialog-confirm'));
    await waitFor(() => {
      expect(screen.getByTestId('reminders-permission-error')).toHaveTextContent(
        /Notifications refusées\./
      );
    });
    expect(stateStore.getState().reminders.enabled).toBe(false);
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
    const openButton = screen.getByTestId('reminders-open-settings');
    expect(openButton).toBeOnTheScreen();
    await fireEvent.press(openButton);
    expect(openSettings).toHaveBeenCalledTimes(1);
  });

  it('désactive les rappels au changement de l’interrupteur', async () => {
    setState({ reminders: reminders({ enabled: true, days: [0], time: '18:30' }) });
    await renderSection();
    await fireEvent.press(screen.getByRole('switch', { name: 'Rappels de séance' }));
    expect(stateStore.getState().reminders.enabled).toBe(false);
    expect(screen.getByTestId('reminders-summary')).toHaveTextContent('Rappels désactivés');
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('choisit un programme/séance facultatif et bascule le fuseau automatique/fixé', async () => {
    setState({ programs: [customProgram], reminders: reminders({ enabled: false }) });
    await renderSection();
    expect(screen.getByTestId('reminders-timezone-mode')).toHaveTextContent('Fuseau fixé');
    await fireEvent.press(screen.getByTestId('reminder-timezone-toggle'));
    expect(stateStore.getState().reminders.timezone).toBeNull();
    expect(screen.getByTestId('reminders-timezone-mode')).toHaveTextContent(
      'Suit le fuseau de l’appareil'
    );
    await fireEvent.press(screen.getByTestId('reminder-timezone-toggle'));
    expect(stateStore.getState().reminders.timezone).toBe(detectDeviceTimeZone());

    await fireEvent.press(screen.getByTestId('reminder-program-prog-1'));
    expect(stateStore.getState().reminders.programId).toBe('prog-1');
    expect(stateStore.getState().reminders.sessionId).toBeNull();
    expect(screen.getByLabelText('Séance Bas')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('reminder-session-session-2'));
    expect(stateStore.getState().reminders.sessionId).toBe('session-2');
    await fireEvent.press(screen.getByTestId('reminder-program-auto'));
    expect(stateStore.getState().reminders.programId).toBeNull();
    expect(stateStore.getState().reminders.sessionId).toBeNull();

    await fireEvent.press(screen.getByTestId('reminder-program-full-body-maison'));
    expect(screen.getByLabelText('Séance A')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Séance Séance A')).toBeNull();
  });

  it('affiche un encart quand les rappels sont activés sans permission et permet d’autoriser', async () => {
    jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue(permission('denied', false));
    setState({ reminders: reminders({ enabled: true, days: [0], time: '18:30' }) });
    await replanReminders({
      state: stateStore.getState(),
      now: Date.UTC(2027, 0, 4, 9),
      deviceTimeZone: 'Europe/Paris',
    });
    expect(getReminderReplanStatus()).toMatchObject({ state: 'permission' });
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();

    await renderSection();
    expect(screen.getByTestId('reminders-replan-banner')).toBeOnTheScreen();
    expect(screen.getByTestId('reminders-replan-message')).toHaveTextContent(
      /pas autorisées sur cet appareil/
    );
    expect(screen.getByTestId('reminders-replan-authorize')).toBeOnTheScreen();
    expect(screen.getByTestId('reminders-replan-open-settings')).toBeOnTheScreen();

    jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue(permission('granted'));
    await fireEvent.press(screen.getByTestId('reminders-replan-authorize'));
    await waitFor(() => {
      expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(8);
    });
    await waitFor(() => {
      expect(screen.queryByTestId('reminders-replan-banner')).toBeNull();
    });
  });

  it('refuse sans dialogue quand canAskAgain=false et efface le message au retour au premier plan', async () => {
    setState({ reminders: reminders({ enabled: false, days: [0] }) });
    jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue(permission('denied', false));
    const appStateListeners: ((next: string) => void)[] = [];
    jest.spyOn(RuntimeAppState, 'addEventListener').mockImplementation((_type, handler) => {
      appStateListeners.push(handler as unknown as (next: string) => void);
      return {
        remove: jest.fn(),
      } as unknown as ReturnType<typeof RuntimeAppState.addEventListener>;
    });
    await renderSection();
    await fireEvent.press(screen.getByRole('switch', { name: 'Rappels de séance' }));
    await waitFor(() => {
      expect(screen.getByTestId('reminders-permission-error')).toHaveTextContent(
        /Notifications refusées/
      );
    });
    expect(screen.queryByText('Activer les rappels de séance ?')).toBeNull();
    expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
    expect(screen.getByTestId('reminders-open-settings')).toBeOnTheScreen();
    expect(stateStore.getState().reminders.enabled).toBe(false);

    jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue(permission('granted'));
    appStateListeners.forEach((listener) => listener('active'));
    await waitFor(() => {
      expect(screen.queryByTestId('reminders-permission-error')).toBeNull();
    });
  });

  it('refuse de retirer le dernier jour quand les rappels sont activés', async () => {
    setState({ reminders: reminders({ enabled: true, days: [0] }) });
    await renderSection();
    await fireEvent.press(screen.getByTestId('reminder-day-0'));
    expect(screen.getByTestId('reminders-validation-error')).toHaveTextContent(
      'Choisis au moins un jour pour activer les rappels.'
    );
    expect(stateStore.getState().reminders.days).toEqual([0]);
    expect(stateStore.getState().reminders.enabled).toBe(true);
  });
});
