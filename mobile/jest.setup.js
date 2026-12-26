/* eslint-env jest */

// Polyfills globaux pour l'environnement de test Jest (ex. Node.js < 22 en CI)
if (typeof globalThis.WebSocket === 'undefined') {
  globalThis.WebSocket = class WebSocket {};
}

// Métriques safe area déterministes pour les écrans rendus hors Expo Router.
jest.mock(
  'react-native-safe-area-context',
  () => require('react-native-safe-area-context/jest/mock').default
);

// Modules natifs P0.7 (audio, haptique, écran allumé) : stubs inertes et espionnables.
jest.mock('expo-audio', () => ({
  createAudioPlayer: jest.fn(() => ({
    volume: 1,
    currentTime: 0,
    playing: false,
    play: jest.fn(),
    pause: jest.fn(),
    seekTo: jest.fn(async () => {}),
    remove: jest.fn(),
  })),
  setAudioModeAsync: jest.fn(async () => {}),
  setIsAudioActiveAsync: jest.fn(async () => {}),
}));

jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(async () => {}),
  notificationAsync: jest.fn(async () => {}),
  selectionAsync: jest.fn(async () => {}),
  performAndroidHapticsAsync: jest.fn(async () => {}),
  ImpactFeedbackStyle: {
    Light: 'light',
    Medium: 'medium',
    Heavy: 'heavy',
    Soft: 'soft',
    Rigid: 'rigid',
  },
  NotificationFeedbackType: {
    Success: 'success',
    Warning: 'warning',
    Error: 'error',
  },
}));

jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: jest.fn(async () => {}),
  deactivateKeepAwake: jest.fn(async () => {}),
  isAvailableAsync: jest.fn(async () => true),
  useKeepAwake: jest.fn(),
}));

// Notifications locales (rappels P3.2) : stub contrôlable, aucun module natif requis.
jest.mock('expo-notifications', () => ({
  SchedulableTriggerInputTypes: {
    DATE: 'date',
    TIME_INTERVAL: 'timeInterval',
    CALENDAR: 'calendar',
    DAILY: 'daily',
    WEEKLY: 'weekly',
    MONTHLY: 'monthly',
    YEARLY: 'yearly',
  },
  AndroidImportance: {
    UNKNOWN: 0,
    UNSPECIFIED: 1,
    NONE: 2,
    MIN: 3,
    LOW: 4,
    DEFAULT: 5,
    HIGH: 6,
    MAX: 7,
  },
  IosAuthorizationStatus: {
    NOT_DETERMINED: 0,
    DENIED: 1,
    AUTHORIZED: 2,
    PROVISIONAL: 3,
    EPHEMERAL: 4,
  },
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(async (id, config) => ({ id, ...config })),
  getPermissionsAsync: jest.fn(async () => ({
    status: 'granted',
    granted: true,
    canAskAgain: true,
    expires: 'never',
  })),
  requestPermissionsAsync: jest.fn(async () => ({
    status: 'granted',
    granted: true,
    canAskAgain: true,
    expires: 'never',
  })),
  scheduleNotificationAsync: jest.fn(async (request) => request?.identifier ?? 'notification-id'),
  cancelScheduledNotificationAsync: jest.fn(async () => {}),
  cancelAllScheduledNotificationsAsync: jest.fn(async () => {}),
  getAllScheduledNotificationsAsync: jest.fn(async () => []),
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  getLastNotificationResponse: jest.fn(() => null),
  clearLastNotificationResponse: jest.fn(),
}));

// Calendrier système (rappels P3.3) : stub contrôlable, aucun module natif requis.
jest.mock('expo-calendar', () => ({
  EntityTypes: { EVENT: 'event', REMINDER: 'reminder' },
  CalendarAccessLevel: { OWNER: 'owner' },
  SourceType: { LOCAL: 'local' },
  getCalendarPermissions: jest.fn(async () => ({
    status: 'granted',
    granted: true,
    canAskAgain: true,
    expires: 'never',
  })),
  requestCalendarPermissions: jest.fn(async () => ({
    status: 'granted',
    granted: true,
    canAskAgain: true,
    expires: 'never',
  })),
  getCalendars: jest.fn(async () => []),
  createCalendar: jest.fn(async (details) => ({
    id: 'soma-calendar-id',
    title: details?.title ?? 'Soma',
    allowsModifications: true,
  })),
  getDefaultCalendarSync: jest.fn(() => ({ id: 'ios-default-calendar' })),
  ExpoCalendar: {
    get: jest.fn(async (id) => ({
      id,
      createEvent: jest.fn(async () => ({ id: 'soma-event-id' })),
    })),
  },
  ExpoCalendarEvent: {
    get: jest.fn(async (id) => ({
      id,
      delete: jest.fn(async () => {}),
    })),
  },
}));

// Presse-papiers (copie du JSON d'export) : mémoire volatile, espionnable.
jest.mock('expo-clipboard', () => ({
  setStringAsync: jest.fn(async () => true),
  getStringAsync: jest.fn(async () => ''),
}));

// Stockage chiffré de la session Supabase : mémoire volatile, sans accès Keychain/Keystore.
jest.mock('expo-secure-store', () => {
  const values = new Map();
  return {
    AFTER_FIRST_UNLOCK: 'AFTER_FIRST_UNLOCK',
    WHEN_UNLOCKED: 'WHEN_UNLOCKED',
    getItemAsync: jest.fn(async (key) => (values.has(key) ? values.get(key) : null)),
    setItemAsync: jest.fn(async (key, value) => {
      values.set(key, value);
    }),
    deleteItemAsync: jest.fn(async (key) => {
      values.delete(key);
    }),
  };
});
