import type { Session, SupabaseClient } from '@supabase/supabase-js';

import { createSupabaseSyncClient, type SyncWorkoutLogInsert } from '@/cloud';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
  },
}));

interface QueryOutcome {
  data: unknown;
  error: unknown;
}

type OutcomeInput = QueryOutcome | QueryOutcome[] | (() => QueryOutcome | Promise<QueryOutcome>);

interface BuilderCall {
  method: string;
  args: unknown[];
}

function createFakeBuilder(outcome: OutcomeInput) {
  const calls: BuilderCall[] = [];
  const mocks: Record<string, jest.Mock> = {};
  const builder: Record<string, unknown> = {};
  for (const method of [
    'select',
    'eq',
    'in',
    'is',
    'gt',
    'insert',
    'upsert',
    'update',
    'order',
    'limit',
    'single',
    'maybeSingle',
  ]) {
    const mock = jest.fn((...args: unknown[]) => {
      calls.push({ method, args });
      return builder;
    });
    mocks[method] = mock;
    builder[method] = mock;
  }
  builder.then = (
    onFulfilled?: (value: QueryOutcome) => unknown,
    onRejected?: (reason: unknown) => unknown
  ) => {
    const resolveOutcome = () => {
      if (typeof outcome === 'function') return outcome();
      if (Array.isArray(outcome)) {
        const next = outcome.length > 1 ? outcome.shift() : outcome[0];
        return next ?? { data: null, error: null };
      }
      return outcome;
    };
    return Promise.resolve().then(resolveOutcome).then(onFulfilled, onRejected);
  };
  return { builder, calls, mocks };
}

function createFakeSupabase(options: {
  tables?: Record<string, ReturnType<typeof createFakeBuilder>>;
  rpcOutcome?: QueryOutcome;
  sessionOutcome?: { data: { session: Session | null }; error: unknown };
  throwOnFrom?: Error;
}) {
  const from = jest.fn((table: string) => {
    if (options.throwOnFrom) throw options.throwOnFrom;
    const tableBuilder = options.tables?.[table];
    if (!tableBuilder) throw new Error(`Table inattendue : ${table}`);
    return tableBuilder.builder;
  });
  const rpc = jest.fn(
    async (_fn: string, _args?: unknown) => options.rpcOutcome ?? { data: null, error: null }
  );
  const getSession = jest.fn(
    async () =>
      options.sessionOutcome ?? {
        data: { session: null },
        error: null,
      }
  );
  const supabase = {
    from,
    rpc,
    auth: { getSession },
  } as unknown as SupabaseClient;
  return { supabase, from, rpc, getSession };
}

const baseSettingsRow = {
  user_id: 'user-1',
  theme: 'dark' as const,
  sound: true,
  timezone: null,
  reminders_enabled: false,
  reminder_days: [],
  reminder_time: '18:00',
  reminder_program_id: null,
  reminder_session_id: null,
  deleted_at: null,
};

const logRow: SyncWorkoutLogInsert = {
  user_id: 'user-1',
  client_key: 's1',
  program_id: 'full-body-maison',
  program_name: 'Full body maison',
  session: 'A',
  session_name: 'Séance A',
  started_at: new Date(1_000).toISOString(),
  finished_at: new Date(2_000).toISOString(),
  duration_sec: 1,
  sets_done: 1,
  sets_total: 1,
  exercises_done: 1,
  exercises_total: 1,
  skipped: 0,
  exercises: null,
};

describe('createSupabaseSyncClient', () => {
  it('lit l’horodatage serveur par RPC et valide la réponse', async () => {
    const { supabase, rpc } = createFakeSupabase({
      rpcOutcome: { data: '2026-12-26T10:00:00.000Z', error: null },
    });
    const client = createSupabaseSyncClient(supabase);
    await expect(client.getServerTime()).resolves.toEqual({
      data: '2026-12-26T10:00:00.000Z',
      error: null,
    });
    expect(rpc).toHaveBeenCalledWith('soma_sync_server_time');

    const invalid = createFakeSupabase({ rpcOutcome: { data: 'pas-une-date', error: null } });
    await expect(createSupabaseSyncClient(invalid.supabase).getServerTime()).resolves.toEqual({
      data: null,
      error: null,
    });
  });

  it('pull user_settings sans curseur puis avec gt(updated_at)', async () => {
    const builder = createFakeBuilder([
      {
        data: {
          user_id: 'user-1',
          theme: 'light',
          sound: false,
          revision: 3,
          updated_at: '2026-12-26T10:00:00.000Z',
          deleted_at: null,
        },
        error: null,
      },
      { data: null, error: null },
    ]);
    const { supabase } = createFakeSupabase({ tables: { user_settings: builder } });
    const client = createSupabaseSyncClient(supabase);

    await expect(client.pullUserSettings('user-1', null)).resolves.toEqual({
      data: {
        user_id: 'user-1',
        theme: 'light',
        sound: false,
        timezone: null,
        reminders_enabled: false,
        reminder_days: [],
        reminder_time: '18:00',
        reminder_program_id: null,
        reminder_session_id: null,
        remindersSupported: true,
        revision: 3,
        updated_at: '2026-12-26T10:00:00.000Z',
        deleted_at: null,
      },
      error: null,
    });
    expect(builder.mocks.select).toHaveBeenCalledWith(
      'user_id, theme, sound, timezone, reminders_enabled, reminder_days, reminder_time, ' +
        'reminder_program_id, reminder_session_id, revision, updated_at, deleted_at'
    );
    expect(builder.mocks.gt).not.toHaveBeenCalled();

    await expect(client.pullUserSettings('user-1', '2026-12-26T09:00:00.000Z')).resolves.toEqual({
      data: null,
      error: null,
    });
    expect(builder.mocks.eq).toHaveBeenCalledWith('user_id', 'user-1');
    expect(builder.mocks.gt).toHaveBeenCalledWith('updated_at', '2026-12-26T09:00:00.000Z');
    expect(builder.mocks.maybeSingle).toHaveBeenCalled();
  });

  it('pull programs récupère l’agrégat programme + séances + exercices', async () => {
    const builder = createFakeBuilder({
      data: [
        {
          id: 'p1',
          client_key: 'prog-1',
          name: 'Programme',
          position: 0,
          revision: 2,
          created_at: '2026-12-26T09:00:00.000Z',
          updated_at: '2026-12-26T10:00:00.000Z',
          deleted_at: null,
          program_sessions: [
            {
              id: 's1',
              client_key: 'session-1',
              name: 'Séance A',
              position: 0,
              revision: 1,
              updated_at: '2026-12-26T10:00:00.000Z',
              deleted_at: null,
              program_exercises: [
                {
                  id: 'e1',
                  client_key: 'ex-1',
                  exercise_id: 'squat',
                  sets: 4,
                  reps: '8',
                  rest: 120,
                  position: 0,
                  revision: 1,
                  updated_at: '2026-12-26T10:00:00.000Z',
                  deleted_at: null,
                },
              ],
            },
          ],
        },
        // ligne invalide ignorée
        { id: 12 },
      ],
      error: null,
    });
    const { supabase } = createFakeSupabase({ tables: { programs: builder } });
    const client = createSupabaseSyncClient(supabase);

    await expect(client.pullPrograms('user-1', null)).resolves.toEqual({
      data: [
        {
          id: 'p1',
          client_key: 'prog-1',
          name: 'Programme',
          position: 0,
          revision: 2,
          created_at: '2026-12-26T09:00:00.000Z',
          updated_at: '2026-12-26T10:00:00.000Z',
          deleted_at: null,
          program_sessions: [
            {
              id: 's1',
              client_key: 'session-1',
              name: 'Séance A',
              position: 0,
              revision: 1,
              updated_at: '2026-12-26T10:00:00.000Z',
              deleted_at: null,
              program_exercises: [
                {
                  id: 'e1',
                  client_key: 'ex-1',
                  exercise_id: 'squat',
                  sets: 4,
                  reps: '8',
                  rest: 120,
                  position: 0,
                  revision: 1,
                  updated_at: '2026-12-26T10:00:00.000Z',
                  deleted_at: null,
                },
              ],
            },
          ],
        },
      ],
      error: null,
    });
    expect(builder.mocks.select).toHaveBeenCalledWith(expect.stringContaining('program_sessions('));
    expect(builder.calls.map((call) => call.method)).toEqual(['select', 'eq', 'order']);
  });

  it('pull workout_logs et conversions de lignes', async () => {
    const builder = createFakeBuilder({
      data: [
        {
          ...logRow,
          id: 'srv-1',
          revision: 1,
          updated_at: '2026-12-26T10:00:00.000Z',
          deleted_at: null,
        },
      ],
      error: null,
    });
    const { supabase } = createFakeSupabase({ tables: { workout_logs: builder } });
    const client = createSupabaseSyncClient(supabase);

    const result = await client.pullWorkoutLogs('user-1', '2026-12-26T09:00:00.000Z');
    expect(result.error).toBeNull();
    expect(result.data).toHaveLength(1);
    expect(result.data?.[0]).toMatchObject({
      id: 'srv-1',
      client_key: 's1',
      program_name: 'Full body maison',
      updated_at: '2026-12-26T10:00:00.000Z',
    });
    expect(builder.mocks.gt).toHaveBeenCalledWith('updated_at', '2026-12-26T09:00:00.000Z');
  });

  it('push réglages, recherche par client_key, insert/update programmes, séances, exercices et logs', async () => {
    const updatedAt = '2026-12-26T11:00:00.000Z';
    const settingsBuilder = createFakeBuilder({
      data: { user_id: 'user-1', revision: 1, updated_at: updatedAt },
      error: null,
    });
    const programsBuilder = createFakeBuilder([
      {
        data: {
          id: 'p1',
          deleted_at: null,
          revision: 2,
          updated_at: '2026-12-26T10:00:00.000Z',
        },
        error: null,
      },
      { data: { id: 'p-new' }, error: null },
      { data: { id: 'p1', revision: 3, updated_at: updatedAt }, error: null },
    ]);
    const sessionsBuilder = createFakeBuilder([
      {
        data: [
          {
            id: 's1',
            client_key: 'session-1',
            name: 'Séance A',
            position: 0,
            revision: 1,
            updated_at: '2026-12-26T10:00:00.000Z',
            deleted_at: null,
          },
        ],
        error: null,
      },
      { data: { id: 's-new' }, error: null },
      { data: { id: 's1', revision: 2, updated_at: updatedAt }, error: null },
    ]);
    const exercisesBuilder = createFakeBuilder([
      {
        data: [
          {
            id: 'e1',
            client_key: null,
            exercise_id: 'squat',
            sets: 3,
            reps: '8',
            rest: 90,
            position: 0,
            revision: 1,
            updated_at: '2026-12-26T10:00:00.000Z',
            deleted_at: null,
          },
        ],
        error: null,
      },
      { data: { id: 'e-new' }, error: null },
      { data: { id: 'e1', revision: 2, updated_at: updatedAt }, error: null },
    ]);
    const logsBuilder = createFakeBuilder([
      {
        data: {
          id: 'log-1',
          deleted_at: null,
          revision: 1,
          updated_at: '2026-12-26T10:00:00.000Z',
        },
        error: null,
      },
      { data: { id: 'log-new' }, error: null },
      { data: { id: 'log-1', revision: 2, updated_at: updatedAt }, error: null },
    ]);
    const { supabase, rpc } = createFakeSupabase({
      tables: {
        user_settings: settingsBuilder,
        programs: programsBuilder,
        program_sessions: sessionsBuilder,
        program_exercises: exercisesBuilder,
        workout_logs: logsBuilder,
      },
    });
    const client = createSupabaseSyncClient(supabase);

    await expect(
      client.pushUserSettings(
        {
          user_id: 'user-1',
          theme: 'dark',
          sound: true,
          timezone: null,
          reminders_enabled: false,
          reminder_days: [],
          reminder_time: '18:00',
          reminder_program_id: null,
          reminder_session_id: null,
          deleted_at: null,
        },
        null
      )
    ).resolves.toEqual({
      data: { updated: true, revision: 1, updated_at: updatedAt, remindersSupported: true },
      error: null,
    });
    expect(settingsBuilder.mocks.insert).toHaveBeenCalledWith({
      user_id: 'user-1',
      theme: 'dark',
      sound: true,
      timezone: null,
      reminders_enabled: false,
      reminder_days: [],
      reminder_time: '18:00',
      reminder_program_id: null,
      reminder_session_id: null,
      deleted_at: null,
    });

    await expect(client.findProgramByClientKey('user-1', 'prog-1')).resolves.toEqual({
      data: {
        id: 'p1',
        deleted_at: null,
        revision: 2,
        updated_at: '2026-12-26T10:00:00.000Z',
      },
      error: null,
    });
    expect(programsBuilder.mocks.eq).toHaveBeenCalledWith('client_key', 'prog-1');
    expect(programsBuilder.mocks.limit).toHaveBeenCalledWith(1);
    expect(programsBuilder.mocks.maybeSingle).toHaveBeenCalled();

    await expect(
      client.insertProgram({ user_id: 'user-1', client_key: 'prog-1', name: 'P', position: 0 })
    ).resolves.toEqual({ data: { id: 'p-new' }, error: null });
    await expect(client.updateProgram('p1', { name: 'P2', deleted_at: null }, 2)).resolves.toEqual({
      data: { updated: true, revision: 3, updated_at: updatedAt },
      error: null,
    });
    expect(programsBuilder.mocks.update).toHaveBeenCalledWith({ name: 'P2', deleted_at: null });
    expect(programsBuilder.mocks.eq).toHaveBeenCalledWith('revision', 2);

    await expect(client.listProgramSessions('p1')).resolves.toMatchObject({
      data: [{ id: 's1', client_key: 'session-1', revision: 1 }],
      error: null,
    });
    await expect(
      client.insertProgramSession({
        program_id: 'p1',
        client_key: 'session-2',
        name: 'Séance B',
        position: 1,
      })
    ).resolves.toEqual({ data: { id: 's-new' }, error: null });
    await expect(
      client.updateProgramSession('s1', { deleted_at: '2026-12-26T10:00:00.000Z' }, 1)
    ).resolves.toEqual({
      data: { updated: true, revision: 2, updated_at: updatedAt },
      error: null,
    });

    await expect(client.listProgramExercises('s1')).resolves.toMatchObject({
      data: [{ id: 'e1', exercise_id: 'squat', client_key: null, revision: 1 }],
      error: null,
    });
    await expect(
      client.insertProgramExercise({
        session_id: 's1',
        client_key: 'ex-2',
        exercise_id: 'pompes',
        sets: 3,
        reps: '10',
        rest: 60,
        position: 1,
      })
    ).resolves.toEqual({ data: { id: 'e-new' }, error: null });
    await expect(client.updateProgramExercise('e1', { sets: 4 }, 1)).resolves.toEqual({
      data: { updated: true, revision: 2, updated_at: updatedAt },
      error: null,
    });

    await expect(client.findWorkoutLogByClientKey('user-1', 's1')).resolves.toEqual({
      data: {
        id: 'log-1',
        deleted_at: null,
        revision: 1,
        updated_at: '2026-12-26T10:00:00.000Z',
      },
      error: null,
    });
    await expect(client.insertWorkoutLog(logRow)).resolves.toEqual({
      data: { id: 'log-new' },
      error: null,
    });
    await expect(client.updateWorkoutLog('log-1', { deleted_at: 'x' }, 1)).resolves.toEqual({
      data: { updated: true, revision: 2, updated_at: updatedAt },
      error: null,
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('CAS : mise à jour conditionnelle par revision, conflit 0 ligne/23505 et purge RPC', async () => {
    const updatedAt = '2026-12-26T11:00:00.000Z';
    const settingsUpdate = createFakeBuilder([
      { data: null, error: null },
      {
        data: null,
        error: { code: '23505', message: 'duplicate key value violates unique constraint' },
      },
    ]);
    const programsBuilder = createFakeBuilder([
      { data: null, error: null },
      { data: { id: 'p1', revision: 4, updated_at: updatedAt }, error: null },
    ]);
    const sessionsBuilder = createFakeBuilder([{ data: null, error: null }]);
    const exercisesBuilder = createFakeBuilder([{ data: null, error: null }]);
    const logsBuilder = createFakeBuilder([{ data: null, error: null }]);
    const { supabase, rpc } = createFakeSupabase({
      tables: {
        user_settings: settingsUpdate,
        programs: programsBuilder,
        program_sessions: sessionsBuilder,
        program_exercises: exercisesBuilder,
        workout_logs: logsBuilder,
      },
    });
    const client = createSupabaseSyncClient(supabase);

    await expect(client.pushUserSettings(baseSettingsRow, 2)).resolves.toEqual({
      data: { updated: false, revision: null, updated_at: null },
      error: null,
    });
    expect(settingsUpdate.mocks.eq).toHaveBeenCalledWith('revision', 2);
    await expect(client.pushUserSettings(baseSettingsRow, null)).resolves.toEqual({
      data: { updated: false, revision: null, updated_at: null },
      error: null,
    });

    await expect(client.updateProgram('p1', { name: 'P' }, 3)).resolves.toEqual({
      data: { updated: false, revision: null, updated_at: null },
      error: null,
    });
    await expect(client.updateProgram('p1', { name: 'P' }, 3)).resolves.toEqual({
      data: { updated: true, revision: 4, updated_at: updatedAt },
      error: null,
    });
    await expect(client.updateProgramSession('s1', { name: 'S' }, 1)).resolves.toEqual({
      data: { updated: false, revision: null, updated_at: null },
      error: null,
    });
    await expect(client.updateProgramExercise('e1', { sets: 4 }, 1)).resolves.toEqual({
      data: { updated: false, revision: null, updated_at: null },
      error: null,
    });
    await expect(client.updateWorkoutLog('l1', { skipped: 0 }, 1)).resolves.toEqual({
      data: { updated: false, revision: null, updated_at: null },
      error: null,
    });

    rpc.mockResolvedValueOnce({ data: 3, error: null });
    await expect(client.purgeTombstones(30)).resolves.toEqual({
      data: { deleted: 3 },
      error: null,
    });
    expect(rpc).toHaveBeenCalledWith('soma_purge_tombstones', { p_retention_days: 30 });
  });

  it('normalise les erreurs PostgREST et les exceptions réseau sans rejeter', async () => {
    const errorBuilder = createFakeBuilder({
      data: null,
      error: { code: '42501', message: 'permission denied' },
    });
    const { supabase } = createFakeSupabase({
      tables: {
        programs: errorBuilder,
        program_sessions: createFakeBuilder({
          data: null,
          error: { status: 500, message: 'boom' },
        }),
        user_settings: createFakeBuilder({
          data: null,
          error: { status: 0, message: 'Network request failed' },
        }),
      },
    });
    const client = createSupabaseSyncClient(supabase);

    await expect(client.pullPrograms('user-1', null)).resolves.toMatchObject({
      data: null,
      error: { code: '42501' },
    });
    await expect(client.findProgramByClientKey('user-1', 'x')).resolves.toMatchObject({
      data: null,
      error: { code: '42501' },
    });
    await expect(client.pushUserSettings(baseSettingsRow, null)).resolves.toMatchObject({
      data: null,
      error: { status: 0 },
    });

    const throwing = createFakeSupabase({ throwOnFrom: new Error('Network request failed') });
    const throwingClient = createSupabaseSyncClient(throwing.supabase);
    await expect(throwingClient.insertWorkoutLog(logRow)).resolves.toMatchObject({
      data: null,
      error: { message: 'Network request failed' },
    });
    const sessionFailure = createFakeSupabase({});
    sessionFailure.getSession.mockRejectedValueOnce(new Error('offline'));
    await expect(
      createSupabaseSyncClient(sessionFailure.supabase).auth.getSession()
    ).resolves.toMatchObject({ data: { session: null }, error: { message: 'offline' } });
  });

  it('lit et écrit les colonnes de rappels user_settings (0008) avec repli ancien serveur', async () => {
    const updatedAt = '2026-12-26T12:00:00.000Z';
    const reminderRow = {
      user_id: 'user-1',
      theme: 'light',
      sound: false,
      timezone: 'Europe/Paris',
      reminders_enabled: true,
      reminder_days: [0, 2, 4],
      reminder_time: '18:30',
      reminder_program_id: 'prog-1',
      reminder_session_id: 'session-1',
      remindersSupported: true,
      revision: 2,
      updated_at: updatedAt,
      deleted_at: null,
    };
    const pullBuilder = createFakeBuilder({ data: reminderRow, error: null });
    const { supabase } = createFakeSupabase({ tables: { user_settings: pullBuilder } });
    const client = createSupabaseSyncClient(supabase);
    await expect(client.pullUserSettings('user-1', null)).resolves.toEqual({
      data: reminderRow,
      error: null,
    });

    const fallbackPullBuilder = createFakeBuilder([
      {
        data: null,
        error: { code: '42703', message: 'column "reminders_enabled" does not exist' },
      },
      {
        data: {
          user_id: 'user-1',
          theme: 'light',
          sound: false,
          timezone: 'Europe/Paris',
          revision: 4,
          updated_at: updatedAt,
          deleted_at: null,
        },
        error: null,
      },
    ]);
    const fallbackPull = createSupabaseSyncClient(
      createFakeSupabase({ tables: { user_settings: fallbackPullBuilder } }).supabase
    );
    await expect(fallbackPull.pullUserSettings('user-1', null)).resolves.toEqual({
      data: {
        user_id: 'user-1',
        theme: 'light',
        sound: false,
        timezone: 'Europe/Paris',
        reminders_enabled: false,
        reminder_days: [],
        reminder_time: '18:00',
        reminder_program_id: null,
        reminder_session_id: null,
        remindersSupported: false,
        revision: 4,
        updated_at: updatedAt,
        deleted_at: null,
      },
      error: null,
    });
    expect(fallbackPullBuilder.mocks.select).toHaveBeenNthCalledWith(
      1,
      'user_id, theme, sound, timezone, reminders_enabled, reminder_days, reminder_time, ' +
        'reminder_program_id, reminder_session_id, revision, updated_at, deleted_at'
    );
    expect(fallbackPullBuilder.mocks.select).toHaveBeenNthCalledWith(
      2,
      'user_id, theme, sound, timezone, revision, updated_at, deleted_at'
    );

    const reminderSettingsRow = {
      ...baseSettingsRow,
      reminders_enabled: true,
      reminder_days: [0, 2],
      reminder_time: '07:15',
      timezone: 'Europe/Paris',
      reminder_program_id: 'prog-1',
      reminder_session_id: 'session-1',
    };
    const updateBuilder = createFakeBuilder({
      data: { user_id: 'user-1', revision: 3, updated_at: updatedAt },
      error: null,
    });
    const updateClient = createSupabaseSyncClient(
      createFakeSupabase({ tables: { user_settings: updateBuilder } }).supabase
    );
    await expect(updateClient.pushUserSettings(reminderSettingsRow, 2)).resolves.toEqual({
      data: { updated: true, revision: 3, updated_at: updatedAt, remindersSupported: true },
      error: null,
    });
    expect(updateBuilder.mocks.update).toHaveBeenCalledWith({
      theme: 'dark',
      sound: true,
      timezone: 'Europe/Paris',
      reminders_enabled: true,
      reminder_days: [0, 2],
      reminder_time: '07:15',
      reminder_program_id: 'prog-1',
      reminder_session_id: 'session-1',
      deleted_at: null,
    });

    const insertFallbackBuilder = createFakeBuilder([
      {
        data: null,
        error: {
          code: 'PGRST204',
          message:
            "Could not find the 'reminders_enabled' column of 'user_settings' in the schema cache",
        },
      },
      { data: { user_id: 'user-1', revision: 1, updated_at: updatedAt }, error: null },
    ]);
    const insertFallback = createSupabaseSyncClient(
      createFakeSupabase({ tables: { user_settings: insertFallbackBuilder } }).supabase
    );
    await expect(insertFallback.pushUserSettings(reminderSettingsRow, null)).resolves.toEqual({
      data: { updated: true, revision: 1, updated_at: updatedAt, remindersSupported: false },
      error: null,
    });
    expect(insertFallbackBuilder.mocks.insert).toHaveBeenNthCalledWith(1, reminderSettingsRow);
    expect(insertFallbackBuilder.mocks.insert).toHaveBeenNthCalledWith(2, {
      user_id: 'user-1',
      theme: 'dark',
      sound: true,
      timezone: 'Europe/Paris',
    });
  });
});
