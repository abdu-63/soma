import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as Notifications from 'expo-notifications';
import { AppState as RuntimeAppState, Linking } from 'react-native';

import { defaultAppState, detectDeviceTimeZone } from '@/domain';
import type { AppState, CustomProgram, ReminderSettings } from '@/domain';
import {
  CALENDAR_DELETE_PERMISSION_MESSAGE,
  CALENDAR_PERMISSION_DENIED_MESSAGE,
  CALENDAR_PERMISSION_UNDETERMINED_MESSAGE,
  CALENDAR_REMINDERS_OFF_MESSAGE,
  CALENDAR_UNAVAILABLE_MESSAGE,
  REMINDER_CALENDAR_STORAGE_KEY,
  getReminderReplanStatus,
  replanReminders,
  resetReminderCalendarStatus,
  resetReminderReplanStatus,
  setReminderCalendarEnabled,
  waitForReminderCalendarReplans,
  waitForReminderReplans,
  type ReminderCalendarGateway,
} from '@/reminders';
import { RemindersSection } from '@/screens';
import { stateStore } from '@/storage';
import { ThemeProvider } from '@/theme';

import { createFakeReminderCalendarGateway } from '../../test-utils/calendar';

const mockAsyncStorage = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (key: string) => mockAsyncStorage.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: string) => {
      mockAsyncStorage.set(key, value);
    }),
    removeItem: jest.fn(async (key: string) => {
      mockAsyncStorage.delete(key);
    }),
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

function renderSection(calendarGateway?: ReminderCalendarGateway) {
  return render(
    <ThemeProvider>
      <RemindersSection
        calendarGateway={calendarGateway}
        deviceTimeZone={() => 'Europe/Paris'}
        now={() => Date.UTC(2027, 0, 4, 9)}
      />
    </ThemeProvider>
  );
}

function setState(overrides: Partial<AppState>) {
  stateStore.setState({ ...defaultAppState(), ...overrides });
}

describe('Réglages des rappels (écran Progrès)', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    mockAsyncStorage.clear();
    resetReminderReplanStatus();
    resetReminderCalendarStatus();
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
    await waitForReminderCalendarReplans();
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
    expect(screen.getByLabelText('Séance Push A')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Séance Séance Push A')).toBeNull();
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

  it('affiche l’option calendrier sans demander de permission au montage', async () => {
    const calendar = createFakeReminderCalendarGateway();
    setState({ reminders: reminders({ enabled: true, days: [0] }) });
    await renderSection(calendar.gateway);
    const toggle = screen.getByRole('switch', {
      name: 'Ajouter mes séances à mon calendrier',
    });
    expect(toggle.props.accessibilityState).toEqual({ checked: false, disabled: false });
    expect(screen.getByTestId('reminder-calendar-summary')).toHaveTextContent(
      'Séances non ajoutées au calendrier'
    );
    expect(
      screen.getByText(/expo-calendar ne permet pas de les supprimer automatiquement/)
    ).toBeOnTheScreen();
    await waitFor(() => {
      expect(calendar.mocks.getPermissions).not.toHaveBeenCalled();
      expect(calendar.mocks.requestPermissions).not.toHaveBeenCalled();
    });
  });

  it('refuse l’option calendrier sans jour sélectionné sans demander de permission', async () => {
    const calendar = createFakeReminderCalendarGateway();
    setState({ reminders: reminders({ enabled: false, days: [] }) });
    await renderSection(calendar.gateway);
    await fireEvent.press(
      screen.getByRole('switch', { name: 'Ajouter mes séances à mon calendrier' })
    );
    await waitFor(() => {
      expect(screen.getByTestId('reminder-calendar-error')).toHaveTextContent(
        'Choisis au moins un jour pour ajouter tes séances au calendrier.'
      );
    });
    expect(calendar.mocks.getPermissions).not.toHaveBeenCalled();
    expect(calendar.mocks.requestPermissions).not.toHaveBeenCalled();
    expect(
      screen.getByRole('switch', { name: 'Ajouter mes séances à mon calendrier' }).props
        .accessibilityState
    ).toEqual({ checked: false, disabled: false });
  });

  it('explique avant la permission calendrier puis ajoute les séances après accord', async () => {
    const calendar = createFakeReminderCalendarGateway({
      permission: { status: 'undetermined', canAskAgain: true },
      requestResult: { status: 'granted', canAskAgain: true },
    });
    setState({ reminders: reminders({ enabled: true, days: [0], time: '18:30' }) });
    await renderSection(calendar.gateway);
    await fireEvent.press(
      screen.getByRole('switch', { name: 'Ajouter mes séances à mon calendrier' })
    );
    await waitFor(() => {
      expect(screen.getByText('Ajouter tes séances à ton calendrier ?')).toBeOnTheScreen();
    });
    expect(screen.getByText(/Soma ajoutera les prochaines séances planifiées/)).toBeOnTheScreen();
    expect(screen.getByText(/désactiver l’option retire les séances ajoutées/)).toBeOnTheScreen();
    expect(screen.getByText(/tu pourras les retirer dans Calendrier/)).toBeOnTheScreen();
    expect(calendar.mocks.requestPermissions).not.toHaveBeenCalled();
    expect(calendar.mocks.createEvent).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId('reminder-calendar-dialog-confirm'));
    await waitFor(() => {
      expect(screen.getByTestId('reminder-calendar-summary')).toHaveTextContent(
        '8 séances ajoutées à ton calendrier'
      );
    });
    expect(calendar.mocks.requestPermissions).toHaveBeenCalledTimes(1);
    expect(calendar.mocks.createEvent).toHaveBeenCalledTimes(8);
    expect(
      screen.getByRole('switch', { name: 'Ajouter mes séances à mon calendrier' }).props
        .accessibilityState
    ).toEqual({ checked: true, disabled: false });
    expect(mockAsyncStorage.has(REMINDER_CALENDAR_STORAGE_KEY)).toBe(true);
  });

  it('ajoute directement les séances quand la permission calendrier est déjà accordée', async () => {
    const calendar = createFakeReminderCalendarGateway();
    setState({ reminders: reminders({ enabled: true, days: [0] }) });
    await renderSection(calendar.gateway);
    await fireEvent.press(
      screen.getByRole('switch', { name: 'Ajouter mes séances à mon calendrier' })
    );
    await waitFor(() => {
      expect(screen.getByTestId('reminder-calendar-summary')).toHaveTextContent(
        '8 séances ajoutées à ton calendrier'
      );
    });
    expect(screen.queryByText('Ajouter tes séances à ton calendrier ?')).toBeNull();
    expect(calendar.mocks.requestPermissions).not.toHaveBeenCalled();
    expect(calendar.mocks.createEvent).toHaveBeenCalledTimes(8);
  });

  it('gère le refus de permission calendrier sans écriture avec accès aux réglages', async () => {
    const calendar = createFakeReminderCalendarGateway({
      permission: { status: 'undetermined', canAskAgain: true },
      requestResult: { status: 'denied', canAskAgain: false },
    });
    setState({ reminders: reminders({ enabled: true, days: [0] }) });
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    await renderSection(calendar.gateway);
    await fireEvent.press(
      screen.getByRole('switch', { name: 'Ajouter mes séances à mon calendrier' })
    );
    await waitFor(() => {
      expect(screen.getByTestId('reminder-calendar-dialog-confirm')).toBeOnTheScreen();
    });
    await fireEvent.press(screen.getByTestId('reminder-calendar-dialog-confirm'));
    await waitFor(() => {
      expect(screen.getByTestId('reminder-calendar-error')).toHaveTextContent(
        CALENDAR_PERMISSION_DENIED_MESSAGE
      );
    });
    expect(calendar.mocks.createEvent).not.toHaveBeenCalled();
    expect(
      screen.getByRole('switch', { name: 'Ajouter mes séances à mon calendrier' }).props
        .accessibilityState
    ).toEqual({ checked: false, disabled: false });
    await fireEvent.press(screen.getByTestId('reminder-calendar-open-settings'));
    expect(openSettings).toHaveBeenCalledTimes(1);
  });

  it('désactive l’option calendrier et retire uniquement les séances Soma', async () => {
    const calendar = createFakeReminderCalendarGateway();
    const settings = reminders({ enabled: true, days: [0], time: '18:30' });
    setState({ reminders: settings });
    calendar.addExternalEvent('evenement-tiers');
    await setReminderCalendarEnabled(true, {
      state: stateStore.getState(),
      now: Date.UTC(2027, 0, 4, 9),
      gateway: calendar.gateway,
    });
    expect(calendar.mocks.createEvent).toHaveBeenCalledTimes(8);
    calendar.mocks.createEvent.mockClear();
    calendar.mocks.deleteEvent.mockClear();

    await renderSection(calendar.gateway);
    await waitFor(() => {
      expect(screen.getByTestId('reminder-calendar-summary')).toHaveTextContent(
        '8 séances ajoutées à ton calendrier'
      );
    });
    await fireEvent.press(
      screen.getByRole('switch', { name: 'Ajouter mes séances à mon calendrier' })
    );
    await waitFor(() => {
      expect(screen.getByTestId('reminder-calendar-summary')).toHaveTextContent(
        'Séances non ajoutées au calendrier'
      );
    });
    expect(calendar.mocks.deleteEvent).toHaveBeenCalledTimes(8);
    expect(calendar.mocks.createEvent).not.toHaveBeenCalled();
    expect(calendar.events.has('evenement-tiers')).toBe(true);
    expect(calendar.events.size).toBe(1);
  });

  it('affiche l’échec de création calendrier et permet de réessayer', async () => {
    const calendar = createFakeReminderCalendarGateway();
    calendar.mocks.createEvent.mockRejectedValueOnce(new Error('échec OS'));
    setState({ reminders: reminders({ enabled: true, days: [0] }) });
    await renderSection(calendar.gateway);
    await fireEvent.press(
      screen.getByRole('switch', { name: 'Ajouter mes séances à mon calendrier' })
    );
    await waitFor(() => {
      expect(screen.getByTestId('reminder-calendar-error')).toHaveTextContent('échec OS');
    });
    expect(screen.getByTestId('reminder-calendar-summary')).toHaveTextContent(
      'Erreur d’ajout au calendrier'
    );
    expect(screen.getAllByTestId('reminder-calendar-error')).toHaveLength(1);
    expect(screen.getByTestId('reminder-calendar-retry')).toBeOnTheScreen();
    expect(screen.queryByTestId('reminder-calendar-open-settings')).toBeNull();
    await fireEvent.press(screen.getByTestId('reminder-calendar-retry'));
    await waitFor(() => {
      expect(screen.getByTestId('reminder-calendar-summary')).toHaveTextContent(
        '8 séances ajoutées à ton calendrier'
      );
    });
    expect(screen.queryByTestId('reminder-calendar-error')).toBeNull();
    expect(calendar.mocks.createEvent).toHaveBeenCalledTimes(9);
  });

  it('indique d’activer les rappels quand l’option calendrier est activée sans rappel actif', async () => {
    const calendar = createFakeReminderCalendarGateway();
    setState({ reminders: reminders({ enabled: false, days: [0] }) });
    await renderSection(calendar.gateway);
    await fireEvent.press(
      screen.getByRole('switch', { name: 'Ajouter mes séances à mon calendrier' })
    );
    await waitFor(() => {
      expect(screen.getByTestId('reminder-calendar-summary')).toHaveTextContent(
        CALENDAR_REMINDERS_OFF_MESSAGE
      );
    });
    expect(calendar.mocks.createEvent).not.toHaveBeenCalled();
    expect(
      screen.getByRole('switch', { name: 'Ajouter mes séances à mon calendrier' }).props
        .accessibilityState
    ).toEqual({ checked: true, disabled: false });
  });

  it('demande la permission calendrier dès l’activation même sans rappel actif puis ajoute à l’activation des rappels', async () => {
    const calendar = createFakeReminderCalendarGateway({
      permission: { status: 'undetermined', canAskAgain: true },
      requestResult: { status: 'granted', canAskAgain: true },
    });
    setState({ reminders: reminders({ enabled: false, days: [0] }) });
    await renderSection(calendar.gateway);
    await fireEvent.press(
      screen.getByRole('switch', { name: 'Ajouter mes séances à mon calendrier' })
    );
    await waitFor(() => {
      expect(screen.getByTestId('reminder-calendar-dialog-confirm')).toBeOnTheScreen();
    });
    expect(calendar.mocks.requestPermissions).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('reminder-calendar-dialog-confirm'));
    await waitFor(() => {
      expect(screen.getByTestId('reminder-calendar-summary')).toHaveTextContent(
        CALENDAR_REMINDERS_OFF_MESSAGE
      );
    });
    expect(calendar.mocks.requestPermissions).toHaveBeenCalledTimes(1);
    expect(calendar.mocks.createEvent).not.toHaveBeenCalled();
    expect(calendar.mocks.ensureCalendar).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('switch', { name: 'Rappels de séance' }));
    await waitFor(() => {
      expect(screen.getByTestId('reminder-calendar-summary')).toHaveTextContent(
        '8 séances ajoutées à ton calendrier'
      );
    });
    expect(calendar.mocks.requestPermissions).toHaveBeenCalledTimes(1);
    expect(calendar.mocks.createEvent).toHaveBeenCalledTimes(8);
  });

  it('affiche « Autoriser » pour une permission indéterminée puis rouvre le dialogue', async () => {
    const calendar = createFakeReminderCalendarGateway({
      permission: { status: 'undetermined', canAskAgain: true },
      requestResult: { status: 'undetermined', canAskAgain: true },
    });
    setState({ reminders: reminders({ enabled: true, days: [0] }) });
    await renderSection(calendar.gateway);
    await fireEvent.press(
      screen.getByRole('switch', { name: 'Ajouter mes séances à mon calendrier' })
    );
    await waitFor(() => {
      expect(screen.getByTestId('reminder-calendar-dialog-confirm')).toBeOnTheScreen();
    });
    await fireEvent.press(screen.getByTestId('reminder-calendar-dialog-confirm'));
    await waitFor(() => {
      expect(screen.getByTestId('reminder-calendar-error')).toHaveTextContent(
        CALENDAR_PERMISSION_UNDETERMINED_MESSAGE
      );
    });
    expect(screen.getByTestId('reminder-calendar-authorize')).toBeOnTheScreen();
    expect(screen.queryByTestId('reminder-calendar-open-settings')).toBeNull();
    expect(screen.getByTestId('reminder-calendar-summary')).toHaveTextContent(
      'Erreur d’ajout au calendrier'
    );

    calendar.setRequestResult({ status: 'granted', canAskAgain: true });
    await fireEvent.press(screen.getByTestId('reminder-calendar-authorize'));
    await waitFor(() => {
      expect(screen.getByTestId('reminder-calendar-dialog-confirm')).toBeOnTheScreen();
    });
    await fireEvent.press(screen.getByTestId('reminder-calendar-dialog-confirm'));
    await waitFor(() => {
      expect(screen.getByTestId('reminder-calendar-summary')).toHaveTextContent(
        '8 séances ajoutées à ton calendrier'
      );
    });
  });

  it('désactive l’option et affiche la récupération quand la suppression est interdite', async () => {
    const calendar = createFakeReminderCalendarGateway();
    const settings = reminders({ enabled: true, days: [0], time: '18:30' });
    setState({ reminders: settings });
    await setReminderCalendarEnabled(true, {
      state: stateStore.getState(),
      now: Date.UTC(2027, 0, 4, 9),
      gateway: calendar.gateway,
    });
    calendar.setForbidDeletes(true);
    calendar.mocks.createEvent.mockClear();
    await renderSection(calendar.gateway);
    await waitFor(() => {
      expect(screen.getByTestId('reminder-calendar-summary')).toHaveTextContent(
        '8 séances ajoutées à ton calendrier'
      );
    });
    await fireEvent.press(
      screen.getByRole('switch', { name: 'Ajouter mes séances à mon calendrier' })
    );
    await waitFor(() => {
      expect(screen.getByTestId('reminder-calendar-error')).toHaveTextContent(
        CALENDAR_DELETE_PERMISSION_MESSAGE
      );
    });
    expect(screen.getByTestId('reminder-calendar-summary')).toHaveTextContent(
      'Erreur d’ajout au calendrier'
    );
    expect(
      screen.getByRole('button', { name: "J'ai supprimé les séances dans Calendrier" })
    ).toBeOnTheScreen();
    expect(screen.queryByTestId('reminder-calendar-open-settings')).toBeNull();
    expect(screen.queryByTestId('reminder-calendar-retry')).toBeNull();
    expect(
      screen.getByRole('switch', { name: 'Ajouter mes séances à mon calendrier' }).props
        .accessibilityState
    ).toEqual({ checked: false, disabled: false });

    // L'utilisateur supprime les séances dans Calendrier puis confirme.
    calendar.events.clear();
    await fireEvent.press(screen.getByTestId('reminder-calendar-recovery'));
    await waitFor(() => {
      expect(screen.queryByTestId('reminder-calendar-error')).toBeNull();
    });
    expect(screen.getByTestId('reminder-calendar-summary')).toHaveTextContent(
      'Séances non ajoutées au calendrier'
    );
    expect(calendar.mocks.createEvent).not.toHaveBeenCalled();

    calendar.setForbidDeletes(false);
    await fireEvent.press(
      screen.getByRole('switch', { name: 'Ajouter mes séances à mon calendrier' })
    );
    await waitFor(() => {
      expect(screen.getByTestId('reminder-calendar-summary')).toHaveTextContent(
        '8 séances ajoutées à ton calendrier'
      );
    });
    expect(calendar.events.size).toBe(8);
  });

  it('signale le module indisponible (Expo Go) et désactive l’option sans accès aux réglages', async () => {
    const calendar = createFakeReminderCalendarGateway({
      permission: { status: 'unavailable', canAskAgain: false },
    });
    setState({ reminders: reminders({ enabled: true, days: [0] }) });
    await renderSection(calendar.gateway);
    await fireEvent.press(
      screen.getByRole('switch', { name: 'Ajouter mes séances à mon calendrier' })
    );
    await waitFor(() => {
      expect(screen.getByTestId('reminder-calendar-summary')).toHaveTextContent(
        CALENDAR_UNAVAILABLE_MESSAGE
      );
    });
    const toggle = screen.getByRole('switch', {
      name: 'Ajouter mes séances à mon calendrier',
    });
    expect(toggle.props.accessibilityState).toEqual({ checked: false, disabled: true });
    expect(screen.queryByTestId('reminder-calendar-error')).toBeNull();
    expect(screen.queryByTestId('reminder-calendar-open-settings')).toBeNull();
    expect(screen.queryByTestId('reminder-calendar-retry')).toBeNull();
    expect(calendar.mocks.requestPermissions).not.toHaveBeenCalled();
    expect(calendar.mocks.createEvent).not.toHaveBeenCalled();
  });
});
