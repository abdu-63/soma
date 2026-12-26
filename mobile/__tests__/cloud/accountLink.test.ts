import {
  ACCOUNT_CLOUD_ERRORS,
  ACCOUNT_LINK_STORAGE_KEY,
  deleteOwnAccountOnServer,
  formatLinkDate,
  getLocalLinkSummary,
  linkLocalDataToAccount,
  loadLocalLinkRecord,
  loadLocalLinkRecords,
  localLinkStatusLabel,
  mapCloudError,
  parseLocalLinkRecord,
  parseLocalLinkRecords,
  saveLocalLinkRecord,
} from '@/cloud';
import {
  PROGRAM,
  defaultAppState,
  type ActiveWorkout,
  type AppState,
  type CustomProgram,
  type WorkoutLog,
} from '@/domain';
import { STORAGE_KEY } from '@/storage';

import { createFakeAccountCloud, createMemoryStorage } from '../../test-utils/cloud';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
  },
}));

const NOW = 1_700_000_000_000;

const customProgram: CustomProgram = {
  id: 'prog-local-1',
  name: '  Mon programme  ',
  sessions: [
    {
      id: 'session-1',
      name: 'Séance A',
      exercises: [
        { id: 'ex-1', exerciseId: 'squat', sets: 4, reps: '8', rest: 120 },
        { id: 'ex-2', exerciseId: 'pompes', sets: 3, reps: ' 10-12 ', rest: 60 },
      ],
    },
    {
      id: 'session-2',
      name: 'Séance B',
      exercises: [{ id: 'ex-1', exerciseId: 'fentes', sets: 3, reps: '12', rest: 90 }],
    },
  ],
  createdAt: 100,
  updatedAt: 200,
};

const presetLog: WorkoutLog = {
  id: 's1000',
  programId: 'full-body-maison',
  programName: 'Full body maison',
  session: 'A',
  sessionName: 'Séance A',
  startedAt: 1_000_000,
  finishedAt: 1_900_000,
  durationSec: 900,
  setsDone: 12,
  setsTotal: 14,
  exercisesDone: 4,
  exercisesTotal: 5,
  skipped: 1,
};

const customLog: WorkoutLog = {
  id: 's2000',
  programId: 'prog-local-1',
  programName: 'Mon programme',
  session: 'session-1',
  sessionName: 'Séance A',
  startedAt: 2_000_000,
  finishedAt: 2_905_600,
  durationSec: 905.6,
  setsDone: 7,
  setsTotal: 7,
  exercisesDone: 2,
  exercisesTotal: 2,
  skipped: 0,
};

const activeWorkout: ActiveWorkout = {
  programId: 'full-body-maison',
  programName: 'Full body maison',
  session: 'A',
  sessionName: 'Séance A',
  exercises: [PROGRAM.A.exercises[0]],
  startedAt: 5_000,
  currentIndex: 0,
  done: [[false, false, false, false]],
  skipped: [false],
  rest: null,
  hold: null,
};

function richState(overrides: Partial<AppState> = {}): AppState {
  return {
    ...defaultAppState(),
    settings: { theme: 'light', sound: false },
    programs: [customProgram],
    history: [presetLog, customLog],
    active: activeWorkout,
    ...overrides,
  };
}

describe('getLocalLinkSummary', () => {
  it('retourne un état vide clair pour un état par défaut', () => {
    const summary = getLocalLinkSummary(defaultAppState(), { record: null, userId: 'user-1' });
    expect(summary.counts).toEqual({ sessions: 0, programs: 0 });
    expect(summary.hasData).toBe(false);
    expect(summary.status).toBe('unlinked');
    expect(summary.linkedAt).toBeNull();
    expect(localLinkStatusLabel(summary)).toBe('Non importées');
  });

  it('compte les séances de l’historique et les programmes personnalisés', () => {
    const summary = getLocalLinkSummary(richState(), { record: null, userId: 'user-1' });
    expect(summary.counts).toEqual({ sessions: 2, programs: 1 });
    expect(summary.hasData).toBe(true);
  });

  it('distingue lié, à mettre à jour et autre compte', () => {
    const state = richState();
    const record = {
      userId: 'user-1',
      linkedAt: NOW,
      counts: { sessions: 2, programs: 1 },
      fingerprint: getLocalLinkSummary(state, { userId: 'user-1' }).fingerprint,
    };

    const linked = getLocalLinkSummary(state, { record, userId: 'user-1' });
    expect(linked.status).toBe('linked');
    expect(linked.linkedAt).toBe(NOW);
    expect(localLinkStatusLabel(linked)).toBe(`Importées le ${formatLinkDate(NOW)}`);

    const updated = getLocalLinkSummary(
      { ...state, history: [...state.history, customLog] },
      { record, userId: 'user-1' }
    );
    expect(updated.status).toBe('outdated');
    expect(localLinkStatusLabel(updated)).toBe('À mettre à jour');

    const otherUser = getLocalLinkSummary(state, { record, userId: 'user-2' });
    expect(otherUser.status).toBe('unlinked');
    expect(otherUser.linkedAt).toBeNull();
  });

  it('ignore un enregistrement de liaison corrompu', () => {
    expect(parseLocalLinkRecord('pas-json')).toBeNull();
    expect(parseLocalLinkRecord(JSON.stringify({ userId: 'u', linkedAt: NOW }))).toBeNull();
    expect(
      parseLocalLinkRecord(
        JSON.stringify({
          userId: 'u',
          linkedAt: NOW,
          counts: { sessions: -1, programs: 0 },
          fingerprint: 'abc',
        })
      )
    ).toBeNull();
  });
});

describe('mapCloudError', () => {
  it('classe un PostgrestError sans status par son code (jamais réseau par défaut)', () => {
    expect(
      mapCloudError(
        {
          code: '42501',
          message: 'new row violates row-level security policy for table "programs"',
        },
        'link'
      )
    ).toBe(ACCOUNT_CLOUD_ERRORS.permission);
    expect(
      mapCloudError({ code: '42501', message: 'permission denied for table programs' }, 'delete')
    ).toBe(ACCOUNT_CLOUD_ERRORS.permission);
    expect(mapCloudError({ status: 401, message: 'JWT expired' }, 'delete')).toBe(
      ACCOUNT_CLOUD_ERRORS.permission
    );
    expect(
      mapCloudError(
        { code: 'PGRST202', message: 'Could not find the function public.delete_own_account' },
        'delete'
      )
    ).toBe(ACCOUNT_CLOUD_ERRORS.functionMissing);
    expect(
      mapCloudError(
        { code: '23514', message: 'new row for relation "programs" violates check constraint' },
        'link'
      )
    ).toBe(ACCOUNT_CLOUD_ERRORS.linkFailed);
    expect(mapCloudError({ code: 'XX000', message: 'timeout' }, 'link')).toBe(
      ACCOUNT_CLOUD_ERRORS.linkFailed
    );
  });

  it('ne classe réseau que les erreurs sans code avec status 0 ou message réseau', () => {
    expect(mapCloudError({ status: 0, message: 'Network request failed' }, 'link')).toBe(
      ACCOUNT_CLOUD_ERRORS.network
    );
    expect(mapCloudError(new Error('Network request failed'), 'link')).toBe(
      ACCOUNT_CLOUD_ERRORS.network
    );
    expect(mapCloudError({ message: 'Failed to fetch' }, 'delete')).toBe(
      ACCOUNT_CLOUD_ERRORS.network
    );
    expect(mapCloudError(new Error('boom inattendu'), 'delete')).toBe(
      ACCOUNT_CLOUD_ERRORS.deleteFailed
    );
  });
});

describe('suivi de liaison par utilisateur', () => {
  it('conserve la rétrocompatibilité du format v1 mono-utilisateur', () => {
    const legacy = JSON.stringify({
      userId: 'user-1',
      linkedAt: NOW,
      counts: { sessions: 1, programs: 0 },
      fingerprint: 'abc',
    });
    expect(parseLocalLinkRecords(legacy)).toEqual({
      'user-1': {
        userId: 'user-1',
        linkedAt: NOW,
        counts: { sessions: 1, programs: 0 },
        fingerprint: 'abc',
      },
    });
  });

  it('mémorise une liaison par compte sans écraser le premier', async () => {
    const storage = createMemoryStorage();
    const recordA = {
      userId: 'user-1',
      linkedAt: NOW,
      counts: { sessions: 1, programs: 0 },
      fingerprint: 'fp-a',
    };
    const recordB = {
      userId: 'user-2',
      linkedAt: NOW + 1_000,
      counts: { sessions: 2, programs: 1 },
      fingerprint: 'fp-b',
    };

    await saveLocalLinkRecord(recordA, storage);
    await saveLocalLinkRecord(recordB, storage);

    await expect(loadLocalLinkRecords(storage)).resolves.toEqual({
      'user-1': recordA,
      'user-2': recordB,
    });
    await expect(loadLocalLinkRecord('user-1', storage)).resolves.toEqual(recordA);
    await expect(loadLocalLinkRecord('user-2', storage)).resolves.toEqual(recordB);
    await expect(loadLocalLinkRecord('user-3', storage)).resolves.toBeNull();
  });

  it('tolère un stockage de liaison illisible', async () => {
    const failingStorage = {
      getItem: jest.fn(async () => {
        throw new Error('storage indisponible');
      }),
      setItem: jest.fn(async () => undefined),
      removeItem: jest.fn(async () => undefined),
    };
    await expect(loadLocalLinkRecords(failingStorage)).resolves.toEqual({});
    await expect(loadLocalLinkRecord('user-1', failingStorage)).resolves.toBeNull();
    expect(parseLocalLinkRecords('{invalide')).toEqual({});
    expect(parseLocalLinkRecord('{invalide')).toBeNull();
  });
});

describe('linkLocalDataToAccount', () => {
  it('mappe réglages, programmes, séances, exercices et logs vers les tables du compte', async () => {
    const fake = createFakeAccountCloud();
    const storage = createMemoryStorage();
    const state = richState();
    const snapshot = JSON.stringify(state);

    const result = await linkLocalDataToAccount(state, {
      client: fake.client,
      storage,
      now: NOW,
    });

    expect(result).toMatchObject({
      ok: true,
      imported: { settings: 1, sessions: 2, programs: 1, logs: 2 },
      alreadyLinked: false,
      linkedAt: NOW,
      counts: { sessions: 2, programs: 1 },
    });
    expect(JSON.stringify(state)).toBe(snapshot);

    expect(fake.state.settings).toEqual([{ user_id: 'user-1', theme: 'light', sound: false }]);

    expect(fake.state.programs).toHaveLength(1);
    expect(fake.state.programs[0]).toMatchObject({
      user_id: 'user-1',
      client_key: 'prog-local-1',
      name: 'Mon programme',
      position: 0,
    });
    expect(typeof fake.state.programs[0]?.id).toBe('string');

    const programId = fake.state.programs[0]?.id;
    expect(fake.state.sessions).toHaveLength(2);
    expect(fake.state.sessions[0]).toMatchObject({
      program_id: programId,
      name: 'Séance A',
      position: 0,
    });
    expect(fake.state.sessions[1]).toMatchObject({
      program_id: programId,
      name: 'Séance B',
      position: 1,
    });
    const sessionAId = fake.state.sessions[0]?.id;
    const sessionBId = fake.state.sessions[1]?.id;

    expect(fake.state.exercises).toHaveLength(3);
    expect(fake.state.exercises[0]).toEqual({
      session_id: sessionAId,
      exercise_id: 'squat',
      sets: 4,
      reps: '8',
      rest: 120,
      position: 0,
    });
    expect(fake.state.exercises[1]).toEqual({
      session_id: sessionAId,
      exercise_id: 'pompes',
      sets: 3,
      reps: '10-12',
      rest: 60,
      position: 1,
    });
    expect(fake.state.exercises[2]).toEqual({
      session_id: sessionBId,
      exercise_id: 'fentes',
      sets: 3,
      reps: '12',
      rest: 90,
      position: 0,
    });

    expect(fake.state.logs).toHaveLength(2);
    expect(fake.state.logs[0]).toEqual({
      user_id: 'user-1',
      client_key: 's1000',
      program_id: 'full-body-maison',
      program_name: 'Full body maison',
      session: 'A',
      session_name: 'Séance A',
      started_at: new Date(1_000_000).toISOString(),
      finished_at: new Date(1_900_000).toISOString(),
      duration_sec: 900,
      sets_done: 12,
      sets_total: 14,
      exercises_done: 4,
      exercises_total: 5,
      skipped: 1,
      exercises: null,
    });
    expect(fake.state.logs[1]).toMatchObject({
      client_key: 's2000',
      program_id: 'prog-local-1',
      duration_sec: 906,
      started_at: new Date(2_000_000).toISOString(),
      finished_at: new Date(2_905_600).toISOString(),
    });

    // La séance active n'est jamais importée et l'état métier local reste intact.
    expect(JSON.stringify(state)).toBe(snapshot);
    expect(storage.values.has(STORAGE_KEY)).toBe(false);

    const record = parseLocalLinkRecords(storage.values.get(ACCOUNT_LINK_STORAGE_KEY) ?? null)[
      'user-1'
    ];
    expect(record).toEqual(result.ok ? result.record : null);
    expect(record).toMatchObject({
      userId: 'user-1',
      linkedAt: NOW,
      counts: { sessions: 2, programs: 1 },
    });
    const summary = getLocalLinkSummary(state, { record, userId: 'user-1' });
    expect(summary.status).toBe('linked');
  });

  it('est idempotent : un second appel ne duplique rien et indique déjà lié', async () => {
    const fake = createFakeAccountCloud();
    const storage = createMemoryStorage();
    const state = richState();

    const first = await linkLocalDataToAccount(state, {
      client: fake.client,
      storage,
      now: NOW,
    });
    const second = await linkLocalDataToAccount(state, {
      client: fake.client,
      storage,
      now: NOW + 5_000,
    });

    expect(first.ok).toBe(true);
    expect(second).toMatchObject({
      ok: true,
      imported: { settings: 0, sessions: 0, programs: 0, logs: 0 },
      alreadyLinked: true,
      linkedAt: NOW + 5_000,
    });
    expect(fake.state.programs).toHaveLength(1);
    expect(fake.state.sessions).toHaveLength(2);
    expect(fake.state.exercises).toHaveLength(3);
    expect(fake.state.logs).toHaveLength(2);
    expect(fake.state.settings).toHaveLength(1);
    expect(fake.mocks.insertProgram).toHaveBeenCalledTimes(1);
    expect(fake.mocks.insertProgramSession).toHaveBeenCalledTimes(2);
    expect(fake.mocks.insertWorkoutLogs).toHaveBeenCalledTimes(1);
    expect(fake.mocks.upsertUserSettings).toHaveBeenCalledTimes(1);

    const record = parseLocalLinkRecords(storage.values.get(ACCOUNT_LINK_STORAGE_KEY) ?? null)[
      'user-1'
    ];
    expect(record?.linkedAt).toBe(NOW + 5_000);
    expect(getLocalLinkSummary(state, { record, userId: 'user-1' }).status).toBe('linked');
  });

  it('passe « à mettre à jour » après une nouvelle donnée et n’importe que le nouveau log', async () => {
    const fake = createFakeAccountCloud();
    const storage = createMemoryStorage();
    const state = richState();

    const first = await linkLocalDataToAccount(state, {
      client: fake.client,
      storage,
      now: NOW,
    });
    expect(first.ok).toBe(true);
    const recordAfterFirst = parseLocalLinkRecords(
      storage.values.get(ACCOUNT_LINK_STORAGE_KEY) ?? null
    )['user-1'];

    const extraLog: WorkoutLog = {
      ...presetLog,
      id: 's3000',
      startedAt: 3_000_000,
      finishedAt: 3_600_000,
    };
    const updatedState: AppState = { ...state, history: [...state.history, extraLog] };
    expect(
      getLocalLinkSummary(updatedState, { record: recordAfterFirst, userId: 'user-1' }).status
    ).toBe('outdated');

    const second = await linkLocalDataToAccount(updatedState, {
      client: fake.client,
      storage,
      now: NOW + 10_000,
    });

    expect(second).toMatchObject({
      ok: true,
      imported: { settings: 0, sessions: 0, programs: 0, logs: 1 },
      alreadyLinked: false,
    });
    expect(fake.state.logs).toHaveLength(3);
    expect(fake.state.logs[2]?.client_key).toBe('s3000');
    expect(fake.mocks.insertWorkoutLogs).toHaveBeenCalledTimes(2);
  });

  it('échoue proprement en cas d’erreur réseau sans modifier les données locales', async () => {
    const fake = createFakeAccountCloud();
    const storage = createMemoryStorage();
    const state = richState();
    const snapshot = JSON.stringify(state);
    fake.mocks.upsertUserSettings.mockResolvedValueOnce({
      data: null,
      error: { status: 0, message: 'Network request failed' },
    });

    const result = await linkLocalDataToAccount(state, {
      client: fake.client,
      storage,
      now: NOW,
    });

    expect(result).toEqual({ ok: false, error: ACCOUNT_CLOUD_ERRORS.network });
    expect(JSON.stringify(state)).toBe(snapshot);
    expect(storage.values.size).toBe(0);
  });

  it('signale une erreur RLS en français et conserve l’état local', async () => {
    const fake = createFakeAccountCloud();
    const storage = createMemoryStorage();
    const state = richState();
    fake.mocks.insertWorkoutLogs.mockResolvedValueOnce({
      data: null,
      error: {
        code: '42501',
        message: 'new row violates row-level security policy for table "workout_logs"',
      },
    });

    const result = await linkLocalDataToAccount(state, {
      client: fake.client,
      storage,
      now: NOW,
    });

    expect(result).toEqual({ ok: false, error: ACCOUNT_CLOUD_ERRORS.permission });
    expect(storage.values.size).toBe(0);
  });

  it('reprend un import partiel sans dupliquer programme, séances ni exercices', async () => {
    const fake = createFakeAccountCloud();
    const storage = createMemoryStorage();
    const state = richState();
    fake.mocks.insertProgramExercises.mockResolvedValueOnce({
      data: null,
      error: { status: 0, message: 'Network request failed' },
    });

    const failed = await linkLocalDataToAccount(state, {
      client: fake.client,
      storage,
      now: NOW,
    });
    expect(failed.ok).toBe(false);
    expect(storage.values.size).toBe(0);

    const retried = await linkLocalDataToAccount(state, {
      client: fake.client,
      storage,
      now: NOW + 1_000,
    });
    expect(retried).toMatchObject({
      ok: true,
      imported: { settings: 0, sessions: 1, programs: 0, logs: 2 },
    });
    expect(fake.state.programs).toHaveLength(1);
    expect(fake.state.sessions).toHaveLength(2);
    expect(fake.state.exercises).toHaveLength(3);
    expect(fake.state.logs).toHaveLength(2);
  });

  it('gère l’absence de client, de session ou une lecture de session en échec', async () => {
    const storage = createMemoryStorage();
    const state = richState();

    await expect(linkLocalDataToAccount(state, { client: null, storage })).resolves.toEqual({
      ok: false,
      error: ACCOUNT_CLOUD_ERRORS.unconfigured,
    });

    const noSession = createFakeAccountCloud({ userId: null });
    await expect(
      linkLocalDataToAccount(state, { client: noSession.client, storage })
    ).resolves.toEqual({ ok: false, error: ACCOUNT_CLOUD_ERRORS.sessionMissing });

    const failing = createFakeAccountCloud();
    failing.mocks.getSession.mockRejectedValueOnce(new Error('Network request failed'));
    await expect(
      linkLocalDataToAccount(state, { client: failing.client, storage })
    ).resolves.toEqual({ ok: false, error: ACCOUNT_CLOUD_ERRORS.network });
  });

  it('compte l’import de réglages seuls lorsqu’ils changent', async () => {
    const fake = createFakeAccountCloud();
    const storage = createMemoryStorage();
    const state = richState();
    await linkLocalDataToAccount(state, { client: fake.client, storage, now: NOW });

    const updatedState: AppState = {
      ...state,
      settings: { theme: 'dark', sound: true },
    };
    expect(
      getLocalLinkSummary(updatedState, {
        record: parseLocalLinkRecords(storage.values.get(ACCOUNT_LINK_STORAGE_KEY) ?? null)[
          'user-1'
        ],
        userId: 'user-1',
      }).status
    ).toBe('outdated');

    const result = await linkLocalDataToAccount(updatedState, {
      client: fake.client,
      storage,
      now: NOW + 2_000,
    });
    expect(result).toMatchObject({
      ok: true,
      imported: { settings: 1, sessions: 0, programs: 0, logs: 0 },
      alreadyLinked: false,
    });
    expect(fake.state.settings).toEqual([{ user_id: 'user-1', theme: 'dark', sound: true }]);
    expect(fake.mocks.upsertUserSettings).toHaveBeenCalledTimes(2);
  });

  it('refuse explicitement une date de log invalide avant toute écriture', async () => {
    const fake = createFakeAccountCloud();
    const storage = createMemoryStorage();
    const state = richState({
      history: [{ ...presetLog, startedAt: Number.NaN }],
    });
    const snapshot = JSON.stringify(state);

    const result = await linkLocalDataToAccount(state, {
      client: fake.client,
      storage,
      now: NOW,
    });

    expect(result).toEqual({ ok: false, error: ACCOUNT_CLOUD_ERRORS.invalidLogDate });
    expect(fake.mocks.getUserSettings).not.toHaveBeenCalled();
    expect(fake.mocks.upsertUserSettings).not.toHaveBeenCalled();
    expect(fake.state.logs).toHaveLength(0);
    expect(storage.values.size).toBe(0);
    expect(JSON.stringify(state)).toBe(snapshot);
  });

  it('refuse explicitement un client_key trop long ou un doublon de programme', async () => {
    const fake = createFakeAccountCloud();
    const storage = createMemoryStorage();
    const tooLong = 'x'.repeat(65);

    const invalidLogState = richState({
      programs: [],
      history: [{ ...presetLog, id: tooLong }],
    });
    await expect(
      linkLocalDataToAccount(invalidLogState, { client: fake.client, storage, now: NOW })
    ).resolves.toEqual({ ok: false, error: ACCOUNT_CLOUD_ERRORS.invalidLogKey });

    const duplicateProgramState = richState({
      programs: [
        { ...customProgram, id: ' prog-local-1 ' },
        { ...customProgram, id: 'prog-local-1' },
      ],
      history: [],
    });
    await expect(
      linkLocalDataToAccount(duplicateProgramState, { client: fake.client, storage, now: NOW })
    ).resolves.toEqual({ ok: false, error: ACCOUNT_CLOUD_ERRORS.duplicateProgramKey });

    const invalidProgramState = richState({
      programs: [{ ...customProgram, id: tooLong }],
      history: [],
    });
    await expect(
      linkLocalDataToAccount(invalidProgramState, { client: fake.client, storage, now: NOW })
    ).resolves.toEqual({ ok: false, error: ACCOUNT_CLOUD_ERRORS.invalidProgramKey });

    expect(fake.mocks.getUserSettings).not.toHaveBeenCalled();
    expect(storage.values.size).toBe(0);
  });

  it('normalise les client_key et déduplique les logs avant envoi', async () => {
    const fake = createFakeAccountCloud();
    const storage = createMemoryStorage();
    const state = richState({
      programs: [{ ...customProgram, id: '  prog-local-1  ' }],
      history: [
        { ...presetLog, id: ' s1000 ' },
        { ...presetLog, id: 's1000', startedAt: 9_000_000, finishedAt: 9_900_000 },
        { ...customLog, id: '  s2000' },
      ],
    });

    const result = await linkLocalDataToAccount(state, {
      client: fake.client,
      storage,
      now: NOW,
    });

    expect(result).toMatchObject({
      ok: true,
      imported: { settings: 1, sessions: 2, programs: 1, logs: 2 },
    });
    expect(fake.state.programs[0]?.client_key).toBe('prog-local-1');
    expect(fake.state.logs.map((log) => log.client_key)).toEqual(['s1000', 's2000']);
    expect(fake.state.logs[0]?.started_at).toBe(new Date(1_000_000).toISOString());
  });

  it('convertit une exception inattendue en erreur française sans bloquer', async () => {
    const fake = createFakeAccountCloud();
    const storage = createMemoryStorage();
    const state = richState();
    const snapshot = JSON.stringify(state);
    fake.mocks.insertProgram.mockRejectedValueOnce(new Error('boom inattendu'));

    const result = await linkLocalDataToAccount(state, {
      client: fake.client,
      storage,
      now: NOW,
    });

    expect(result).toEqual({ ok: false, error: ACCOUNT_CLOUD_ERRORS.linkFailed });
    expect(JSON.stringify(state)).toBe(snapshot);
    expect(storage.values.size).toBe(0);
  });
});

describe('deleteOwnAccountOnServer', () => {
  it('gère l’absence de client sans rien supprimer', async () => {
    const storage = createMemoryStorage();
    await expect(deleteOwnAccountOnServer({ client: null, storage })).resolves.toEqual({
      ok: false,
      error: ACCOUNT_CLOUD_ERRORS.unconfigured,
    });
  });

  it('ne retourne un succès que si le serveur a validé et purge le suivi de liaison', async () => {
    const fake = createFakeAccountCloud();
    const storage = createMemoryStorage({
      [ACCOUNT_LINK_STORAGE_KEY]: JSON.stringify({
        userId: 'user-1',
        linkedAt: NOW,
        counts: { sessions: 1, programs: 0 },
        fingerprint: 'abc',
      }),
    });

    await expect(deleteOwnAccountOnServer({ client: fake.client, storage })).resolves.toEqual({
      ok: true,
    });
    expect(fake.mocks.deleteOwnAccount).toHaveBeenCalledTimes(1);
    expect(storage.values.has(ACCOUNT_LINK_STORAGE_KEY)).toBe(false);
  });

  it('conserve le suivi local et renvoie un message clair si la RPC échoue', async () => {
    const fake = createFakeAccountCloud();
    const initial = JSON.stringify({
      userId: 'user-1',
      linkedAt: NOW,
      counts: { sessions: 1, programs: 0 },
      fingerprint: 'abc',
    });
    const storage = createMemoryStorage({ [ACCOUNT_LINK_STORAGE_KEY]: initial });

    fake.mocks.deleteOwnAccount.mockResolvedValueOnce({
      data: null,
      error: { status: 0, message: 'Network request failed' },
    });
    await expect(deleteOwnAccountOnServer({ client: fake.client, storage })).resolves.toEqual({
      ok: false,
      error: ACCOUNT_CLOUD_ERRORS.network,
    });
    expect(storage.values.get(ACCOUNT_LINK_STORAGE_KEY)).toBe(initial);

    fake.mocks.deleteOwnAccount.mockResolvedValueOnce({
      data: null,
      error: {
        code: 'PGRST202',
        message: 'Could not find the function public.delete_own_account',
      },
    });
    await expect(deleteOwnAccountOnServer({ client: fake.client, storage })).resolves.toEqual({
      ok: false,
      error: ACCOUNT_CLOUD_ERRORS.functionMissing,
    });
    expect(storage.values.get(ACCOUNT_LINK_STORAGE_KEY)).toBe(initial);

    fake.mocks.deleteOwnAccount.mockRejectedValueOnce(new Error('Network request failed'));
    await expect(deleteOwnAccountOnServer({ client: fake.client, storage })).resolves.toEqual({
      ok: false,
      error: ACCOUNT_CLOUD_ERRORS.network,
    });
    expect(storage.values.get(ACCOUNT_LINK_STORAGE_KEY)).toBe(initial);
  });

  it('classe les erreurs 42501/401 sans status et ne purge que le compte supprimé', async () => {
    const fake = createFakeAccountCloud();
    const storage = createMemoryStorage();
    const recordA = {
      userId: 'user-1',
      linkedAt: NOW,
      counts: { sessions: 1, programs: 0 },
      fingerprint: 'fp-a',
    };
    const recordB = {
      userId: 'user-2',
      linkedAt: NOW,
      counts: { sessions: 2, programs: 1 },
      fingerprint: 'fp-b',
    };
    await saveLocalLinkRecord(recordA, storage);
    await saveLocalLinkRecord(recordB, storage);

    fake.mocks.deleteOwnAccount.mockResolvedValueOnce({
      data: null,
      error: { code: '42501', message: 'permission denied for table profiles' },
    });
    await expect(deleteOwnAccountOnServer({ client: fake.client, storage })).resolves.toEqual({
      ok: false,
      error: ACCOUNT_CLOUD_ERRORS.permission,
    });
    expect(parseLocalLinkRecords(storage.values.get(ACCOUNT_LINK_STORAGE_KEY) ?? null)).toEqual({
      'user-1': recordA,
      'user-2': recordB,
    });

    fake.mocks.deleteOwnAccount.mockResolvedValueOnce({
      data: null,
      error: { status: 401, message: 'JWT expired' },
    });
    await expect(deleteOwnAccountOnServer({ client: fake.client, storage })).resolves.toEqual({
      ok: false,
      error: ACCOUNT_CLOUD_ERRORS.permission,
    });

    await expect(deleteOwnAccountOnServer({ client: fake.client, storage })).resolves.toEqual({
      ok: true,
    });
    expect(parseLocalLinkRecords(storage.values.get(ACCOUNT_LINK_STORAGE_KEY) ?? null)).toEqual({
      'user-2': recordB,
    });
  });
});
