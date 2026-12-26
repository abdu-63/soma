import type { Session, SupabaseClient } from '@supabase/supabase-js';

import { createSupabaseAccountClient, type WorkoutLogRow } from '@/cloud';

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

interface BuilderCall {
  method: string;
  args: unknown[];
}

type OutcomeInput = QueryOutcome | (() => QueryOutcome | Promise<QueryOutcome>);

function createFakeBuilder(outcome: OutcomeInput) {
  const calls: BuilderCall[] = [];
  const mocks: Record<string, jest.Mock> = {};
  const builder: Record<string, unknown> = {};
  for (const method of ['select', 'eq', 'in', 'is', 'insert', 'upsert', 'single', 'maybeSingle']) {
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
  ) =>
    Promise.resolve()
      .then(() => (typeof outcome === 'function' ? outcome() : outcome))
      .then(onFulfilled, onRejected);
  return { builder, calls, mocks };
}

function createFakeSupabase(options: {
  tables?: Record<string, ReturnType<typeof createFakeBuilder>>;
  rpcOutcome?: QueryOutcome;
  sessionOutcome?: { data: { session: Session | null }; error: unknown };
  throwOnFrom?: Error;
  throwOnRpc?: Error;
}) {
  const from = jest.fn((table: string) => {
    if (options.throwOnFrom) throw options.throwOnFrom;
    const tableBuilder = options.tables?.[table];
    if (!tableBuilder) throw new Error(`Table inattendue : ${table}`);
    return tableBuilder.builder;
  });
  const rpc = jest.fn(async (_fn: string, _args?: unknown) => {
    if (options.throwOnRpc) throw options.throwOnRpc;
    return options.rpcOutcome ?? { data: null, error: null };
  });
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

const logRow: WorkoutLogRow = {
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

describe('createSupabaseAccountClient', () => {
  it('upsert user_settings sur onConflict user_id et lit les réglages existants', async () => {
    const settingsBuilder = createFakeBuilder({
      data: { theme: 'light', sound: false },
      error: null,
    });
    const { supabase, from } = createFakeSupabase({
      tables: { user_settings: settingsBuilder },
    });
    const client = createSupabaseAccountClient(supabase);

    const read = await client.getUserSettings('user-1');
    expect(read).toEqual({ data: { theme: 'light', sound: false }, error: null });
    expect(from).toHaveBeenCalledWith('user_settings');
    expect(settingsBuilder.mocks.select).toHaveBeenCalledWith('theme, sound');
    expect(settingsBuilder.mocks.eq).toHaveBeenCalledWith('user_id', 'user-1');
    expect(settingsBuilder.mocks.maybeSingle).toHaveBeenCalled();

    const row = { user_id: 'user-1', theme: 'dark' as const, sound: true };
    const write = await client.upsertUserSettings(row);
    expect(write).toEqual({ data: null, error: null });
    expect(settingsBuilder.mocks.upsert).toHaveBeenCalledWith(row, {
      onConflict: 'user_id',
    });
  });

  it('liste les programmes par client_key avec filtre deleted_at null', async () => {
    const programsBuilder = createFakeBuilder({
      data: [
        { id: 'p1', client_key: 'prog-1' },
        { id: 'p2', client_key: null },
        { id: 3, client_key: 'prog-3' },
      ],
      error: null,
    });
    const { supabase } = createFakeSupabase({
      tables: { programs: programsBuilder },
    });
    const client = createSupabaseAccountClient(supabase);

    await expect(client.listProgramsByClientKeys('user-1', ['prog-1'])).resolves.toEqual({
      data: [{ id: 'p1', client_key: 'prog-1' }],
      error: null,
    });
    expect(programsBuilder.calls).toEqual([
      { method: 'select', args: ['id, client_key'] },
      { method: 'eq', args: ['user_id', 'user-1'] },
      { method: 'in', args: ['client_key', ['prog-1']] },
      { method: 'is', args: ['deleted_at', null] },
    ]);
  });

  it('insère programmes et séances en renvoyant l’id serveur', async () => {
    const programsBuilder = createFakeBuilder({ data: { id: 'p1' }, error: null });
    const sessionsBuilder = createFakeBuilder({ data: { id: 's1' }, error: null });
    const { supabase } = createFakeSupabase({
      tables: { programs: programsBuilder, program_sessions: sessionsBuilder },
    });
    const client = createSupabaseAccountClient(supabase);

    const programRow = { user_id: 'user-1', client_key: 'prog-1', name: 'P', position: 0 };
    await expect(client.insertProgram(programRow)).resolves.toEqual({
      data: { id: 'p1' },
      error: null,
    });
    expect(programsBuilder.mocks.insert).toHaveBeenCalledWith(programRow);
    expect(programsBuilder.mocks.select).toHaveBeenCalledWith('id');
    expect(programsBuilder.mocks.single).toHaveBeenCalled();

    const sessionRow = { program_id: 'p1', name: 'Séance A', position: 0 };
    await expect(client.insertProgramSession(sessionRow)).resolves.toEqual({
      data: { id: 's1' },
      error: null,
    });
    expect(sessionsBuilder.mocks.insert).toHaveBeenCalledWith(sessionRow);
    expect(sessionsBuilder.mocks.select).toHaveBeenCalledWith('id');
  });

  it('liste séances et exercices actifs avec deleted_at null puis insère les exercices', async () => {
    const sessionsBuilder = createFakeBuilder({
      data: [{ id: 's1', name: 'Séance A' }],
      error: null,
    });
    const exercisesBuilder = createFakeBuilder({
      data: [{ exercise_id: 'squat' }, { exercise_id: null }],
      error: null,
    });
    const { supabase } = createFakeSupabase({
      tables: {
        program_sessions: sessionsBuilder,
        program_exercises: exercisesBuilder,
      },
    });
    const client = createSupabaseAccountClient(supabase);

    await expect(client.listProgramSessions('p1')).resolves.toEqual({
      data: [{ id: 's1', name: 'Séance A' }],
      error: null,
    });
    expect(sessionsBuilder.calls).toEqual([
      { method: 'select', args: ['id, name'] },
      { method: 'eq', args: ['program_id', 'p1'] },
      { method: 'is', args: ['deleted_at', null] },
    ]);

    await expect(client.listProgramExerciseIds('s1')).resolves.toEqual({
      data: ['squat'],
      error: null,
    });
    expect(exercisesBuilder.calls).toEqual([
      { method: 'select', args: ['exercise_id'] },
      { method: 'eq', args: ['session_id', 's1'] },
      { method: 'is', args: ['deleted_at', null] },
    ]);

    const rows = [
      {
        session_id: 's1',
        exercise_id: 'squat',
        sets: 4,
        reps: '8',
        rest: 120,
        position: 0,
      },
    ];
    await expect(client.insertProgramExercises(rows)).resolves.toEqual({
      data: null,
      error: null,
    });
    expect(exercisesBuilder.mocks.insert).toHaveBeenCalledWith(rows);
  });

  it('liste les logs par client_key avec deleted_at null puis insère les logs', async () => {
    const logsBuilder = createFakeBuilder({
      data: [{ client_key: 's1' }, { client_key: null }],
      error: null,
    });
    const { supabase } = createFakeSupabase({
      tables: { workout_logs: logsBuilder },
    });
    const client = createSupabaseAccountClient(supabase);

    await expect(client.listWorkoutLogClientKeys('user-1', ['s1'])).resolves.toEqual({
      data: ['s1'],
      error: null,
    });
    expect(logsBuilder.calls).toEqual([
      { method: 'select', args: ['client_key'] },
      { method: 'eq', args: ['user_id', 'user-1'] },
      { method: 'in', args: ['client_key', ['s1']] },
      { method: 'is', args: ['deleted_at', null] },
    ]);

    await expect(client.insertWorkoutLogs([logRow])).resolves.toEqual({
      data: null,
      error: null,
    });
    expect(logsBuilder.mocks.insert).toHaveBeenCalledWith([logRow]);
  });

  it('appelle la RPC delete_own_account et lit la session', async () => {
    const session = { user: { id: 'user-1' } } as unknown as Session;
    const { supabase, rpc } = createFakeSupabase({
      rpcOutcome: { data: null, error: null },
      sessionOutcome: { data: { session }, error: null },
    });
    const client = createSupabaseAccountClient(supabase);

    await expect(client.deleteOwnAccount()).resolves.toEqual({ data: null, error: null });
    expect(rpc).toHaveBeenCalledWith('delete_own_account');
    await expect(client.auth.getSession()).resolves.toEqual({
      data: { session },
      error: null,
    });
  });

  it('normalise les erreurs PostgREST et les exceptions sans jamais laisser rejeter', async () => {
    const errorBuilder = createFakeBuilder({
      data: null,
      error: { code: '42501', message: 'permission denied' },
    });
    const { supabase } = createFakeSupabase({
      tables: { user_settings: errorBuilder },
      rpcOutcome: { data: null, error: { code: 'PGRST202', message: 'missing' } },
    });
    const client = createSupabaseAccountClient(supabase);

    await expect(
      client.upsertUserSettings({ user_id: 'user-1', theme: 'dark', sound: true })
    ).resolves.toEqual({
      data: null,
      error: {
        status: undefined,
        code: '42501',
        name: undefined,
        message: 'permission denied',
        details: undefined,
        hint: undefined,
      },
    });
    await expect(client.deleteOwnAccount()).resolves.toMatchObject({
      data: null,
      error: { code: 'PGRST202' },
    });

    const throwing = createFakeSupabase({ throwOnFrom: new Error('Network request failed') });
    const throwingClient = createSupabaseAccountClient(throwing.supabase);
    await expect(throwingClient.insertWorkoutLogs([logRow])).resolves.toMatchObject({
      data: null,
      error: { message: 'Network request failed' },
    });
    const sessionFailure = createFakeSupabase({});
    sessionFailure.getSession.mockRejectedValueOnce(new Error('offline'));
    await expect(
      createSupabaseAccountClient(sessionFailure.supabase).auth.getSession()
    ).resolves.toMatchObject({ data: { session: null }, error: { message: 'offline' } });
  });
});
