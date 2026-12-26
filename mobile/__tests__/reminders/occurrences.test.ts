import { detectDeviceTimeZone, isValidTimeZone, type ReminderSettings } from '@/domain';
import {
  nextReminderOccurrence,
  nextReminderOccurrences,
  resolveReminderTimezone,
  zonedDateTimeToEpochMs,
} from '@/reminders';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
  },
}));

function utc(year: number, month: number, day: number, hour: number, minute: number): number {
  return Date.UTC(year, month - 1, day, hour, minute, 0, 0);
}

function reminders(overrides: Partial<ReminderSettings> = {}): ReminderSettings {
  return {
    enabled: true,
    days: [0],
    time: '18:30',
    timezone: 'Europe/Paris',
    programId: null,
    sessionId: null,
    ...overrides,
  };
}

describe('calcul des prochaines occurrences de rappel', () => {
  it('renvoie une occurrence le jour sélectionné à l’heure locale dans le fuseau choisi', () => {
    const from = utc(2027, 1, 4, 9, 0); // lundi 10:00 à Paris (CET)
    expect(nextReminderOccurrences(reminders(), { from, count: 1 })).toEqual([
      utc(2027, 1, 4, 17, 30),
    ]);
  });

  it('gère plusieurs jours, l’ordre et les doublons des jours', () => {
    const from = utc(2027, 1, 4, 9, 0);
    const result = nextReminderOccurrences(reminders({ days: [4, 0, 2, 0] }), { from, count: 4 });
    expect(result).toEqual([
      utc(2027, 1, 4, 17, 30), // lundi
      utc(2027, 1, 6, 17, 30), // mercredi
      utc(2027, 1, 8, 17, 30), // vendredi
      utc(2027, 1, 11, 17, 30), // lundi suivant
    ]);
  });

  it('passe à la semaine suivante après la dernière occurrence du jour', () => {
    const from = utc(2027, 1, 4, 17, 30); // pile à l'heure du rappel du lundi
    expect(nextReminderOccurrences(reminders(), { from, count: 2 })).toEqual([
      utc(2027, 1, 11, 17, 30),
      utc(2027, 1, 18, 17, 30),
    ]);
  });

  it('jour unique (dimanche) : première occurrence dans la semaine courante', () => {
    const from = utc(2027, 1, 4, 9, 0); // lundi
    expect(nextReminderOccurrences(reminders({ days: [6] }), { from, count: 2 })).toEqual([
      utc(2027, 1, 10, 17, 30),
      utc(2027, 1, 17, 17, 30),
    ]);
  });

  it('respecte le fuseau fixé ou le fuseau de l’appareil quand timezone est null', () => {
    const from = utc(2027, 1, 4, 8, 0);
    const newYork = nextReminderOccurrences(reminders({ timezone: 'America/New_York' }), {
      from,
      count: 1,
    });
    expect(newYork).toEqual([utc(2027, 1, 4, 23, 30)]);

    const tokyoDevice = nextReminderOccurrences(reminders({ timezone: null }), {
      from,
      count: 1,
      deviceTimeZone: 'Asia/Tokyo',
    });
    expect(tokyoDevice).toEqual([utc(2027, 1, 4, 9, 30)]);
    expect(resolveReminderTimezone(reminders({ timezone: null }), 'Asia/Tokyo')).toBe('Asia/Tokyo');
    expect(resolveReminderTimezone(reminders({ timezone: 'Europe/Paris' }), 'Asia/Tokyo')).toBe(
      'Europe/Paris'
    );
  });

  it('gère l’heure d’été : l’heure locale reste constante, l’UTC s’ajuste', () => {
    const from = utc(2027, 3, 20, 0, 0);
    expect(nextReminderOccurrences(reminders({ days: [6] }), { from, count: 2 })).toEqual([
      utc(2027, 3, 21, 17, 30), // dimanche 18:30 CET (UTC+1)
      utc(2027, 3, 28, 16, 30), // dimanche 18:30 CEST (UTC+2, heure d'été)
    ]);
  });

  it('retient une occurrence unique et déterministe pour une heure locale ambiguë (recul DST)', () => {
    // Europe/Paris : 02:30 le 31/10/2027 existe deux fois ; l'algorithme retient la seconde (CET, UTC+1).
    expect(zonedDateTimeToEpochMs(2027, 10, 31, 2, 30, 'Europe/Paris')).toBe(
      utc(2027, 10, 31, 1, 30)
    );
    expect(
      nextReminderOccurrences(reminders({ days: [6], time: '02:30', timezone: 'Europe/Paris' }), {
        from: utc(2027, 10, 30, 0, 0),
        count: 1,
      })
    ).toEqual([utc(2027, 10, 31, 1, 30)]);

    // America/New_York : 01:30 le 07/11/2027 existe deux fois ; l'algorithme retient la première (EDT, UTC-4).
    expect(zonedDateTimeToEpochMs(2027, 11, 7, 1, 30, 'America/New_York')).toBe(
      utc(2027, 11, 7, 5, 30)
    );
    expect(
      nextReminderOccurrences(
        reminders({ days: [6], time: '01:30', timezone: 'America/New_York' }),
        { from: utc(2027, 11, 6, 0, 0), count: 1 }
      )
    ).toEqual([utc(2027, 11, 7, 5, 30)]);
  });

  it('ignore une heure locale inexistante le jour du passage à l’heure d’été', () => {
    expect(zonedDateTimeToEpochMs(2027, 3, 28, 2, 30, 'Europe/Paris')).toBeNull();
    const from = utc(2027, 3, 27, 0, 0);
    expect(
      nextReminderOccurrences(reminders({ days: [6], time: '02:30', timezone: 'Europe/Paris' }), {
        from,
        count: 1,
      })
    ).toEqual([utc(2027, 4, 4, 0, 30)]); // dimanche suivant 02:30 CEST (UTC+2)
  });

  it('gère le passage de minuit (occurrence le lendemain très tôt)', () => {
    const from = utc(2027, 1, 4, 22, 50); // lundi 23:50 à Paris
    expect(
      nextReminderOccurrences(reminders({ days: [1], time: '00:15', timezone: 'Europe/Paris' }), {
        from,
        count: 1,
      })
    ).toEqual([utc(2027, 1, 4, 23, 15)]); // mardi 5 janvier 00:15 CET
  });

  it('renvoie aucun résultat si désactivé, aucun jour ou heure invalide', () => {
    const from = utc(2027, 1, 4, 9, 0);
    expect(nextReminderOccurrences(reminders({ enabled: false }), { from, count: 5 })).toEqual([]);
    expect(nextReminderOccurrences(reminders({ days: [] }), { from, count: 5 })).toEqual([]);
    expect(nextReminderOccurrences(reminders({ time: '25:00' }), { from, count: 5 })).toEqual([]);
    expect(nextReminderOccurrence(reminders({ enabled: false }), { from })).toBeNull();
    expect(nextReminderOccurrences(reminders(), { from, count: 0 })).toEqual([]);
  });

  it('expose la détection de fuseau et la validation IANA', () => {
    expect(isValidTimeZone('Europe/Paris')).toBe(true);
    expect(isValidTimeZone('Mars/Olympus')).toBe(false);
    expect(isValidTimeZone('')).toBe(false);
    expect(isValidTimeZone(detectDeviceTimeZone())).toBe(true);
  });
});
