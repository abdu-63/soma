import type { Session, SupabaseClient } from '@supabase/supabase-js';

import { createSupabaseAccountClient } from '@/cloud';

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

type OutcomeInput = QueryOutcome | (() => QueryOutcome | Promise<QueryOutcome>);

function createFakeBuilder(outcome: OutcomeInput) {
  const calls: { method: string; args: unknown[] }[] = [];
  const mocks: Record<string, jest.Mock> = {};
  const builder: Record<string, unknown> = {};
  for (const method of [
    'select',
    'eq',
    'in',
    'is',
    'insert',
    'upsert',
    'order',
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
  ) =>
    Promise.resolve()
      .then(() => (typeof outcome === 'function' ? outcome() : outcome))
      .then(onFulfilled, onRejected);
  return { builder, calls, mocks };
}

function createFakeSupabase(options: {
  tables?: Record<string, ReturnType<typeof createFakeBuilder>>;
  rpc?: (fn: string, args?: unknown) => Promise<QueryOutcome> | QueryOutcome;
  session?: Session | null;
}) {
  const from = jest.fn((table: string) => {
    const tableBuilder = options.tables?.[table];
    if (!tableBuilder) throw new Error(`Table inattendue : ${table}`);
    return tableBuilder.builder;
  });
  const rpc = jest.fn(async (fn: string, args?: unknown) =>
    options.rpc ? options.rpc(fn, args) : { data: null, error: null }
  );
  const getSession = jest.fn(async () => ({
    data: { session: options.session ?? null },
    error: null,
  }));
  const supabase = { from, rpc, auth: { getSession } } as unknown as SupabaseClient;
  return { supabase, from, rpc, getSession };
}

describe('createSupabaseAccountClient — P1.5 consentements et export', () => {
  it('accepte un consentement via la RPC 0006 (upsert contrôlé)', async () => {
    const { supabase, rpc } = createFakeSupabase({
      rpc: () => ({ data: null, error: null }),
    });
    const client = createSupabaseAccountClient(supabase);
    const row = {
      user_id: 'user-1',
      type: 'privacy_policy',
      version: 'v1-2026-12-26',
      granted_at: '2026-12-26T10:00:00.000Z',
      document_url: 'https://soma.example.fr/privacy.html',
    };
    await expect(client.insertConsent(row)).resolves.toEqual({ data: null, error: null });
    expect(rpc).toHaveBeenCalledWith('soma_accept_consent', {
      p_type: row.type,
      p_version: row.version,
      p_document_url: row.document_url,
    });
  });

  it('retombe sur l’insertion directe dans consents si la RPC 0006 est absente (idempotent 23505)', async () => {
    const consentsBuilder = createFakeBuilder({
      data: null,
      error: { code: '23505', message: 'duplicate key' },
    });
    const { supabase, rpc } = createFakeSupabase({
      tables: { consents: consentsBuilder },
      rpc: () => ({ data: null, error: { code: '42883', message: 'function does not exist' } }),
    });
    const client = createSupabaseAccountClient(supabase);
    const row = {
      user_id: 'user-1',
      type: 'privacy_policy',
      version: 'v1-2026-12-26',
      granted_at: '2026-12-26T10:00:00.000Z',
      document_url: null,
    };
    await expect(client.insertConsent(row)).resolves.toEqual({ data: null, error: null });
    expect(rpc).toHaveBeenCalledWith('soma_accept_consent', {
      p_type: row.type,
      p_version: row.version,
      p_document_url: null,
    });
    expect(consentsBuilder.mocks.insert).toHaveBeenCalledWith(row);
  });

  it('ne retombe pas sur insert si l’erreur RPC n’est pas une fonction absente (permission refusée)', async () => {
    const consentsBuilder = createFakeBuilder({ data: null, error: null });
    const { supabase } = createFakeSupabase({
      tables: { consents: consentsBuilder },
      rpc: () => ({
        data: null,
        error: {
          code: '42501',
          message: 'permission denied for function soma_accept_consent',
        },
      }),
    });
    const client = createSupabaseAccountClient(supabase);
    const result = await client.insertConsent({
      user_id: 'user-1',
      type: 'privacy_policy',
      version: 'v1-2026-12-26',
      granted_at: '2026-12-26T10:00:00.000Z',
      document_url: null,
    });
    expect(result.error?.code).toBe('42501');
    expect(consentsBuilder.mocks.insert).not.toHaveBeenCalled();
  });

  it('révoque le consentement via soma_revoke_consent, y compris toutes versions (null)', async () => {
    const { supabase, rpc } = createFakeSupabase({
      rpc: () => ({ data: 2, error: null }),
    });
    const client = createSupabaseAccountClient(supabase);
    await expect(client.revokeConsent('privacy_policy', null)).resolves.toEqual({
      data: { updated: 2 },
      error: null,
    });
    expect(rpc).toHaveBeenCalledWith('soma_revoke_consent', {
      p_type: 'privacy_policy',
      p_version: null,
    });
  });

  it('lit l’état serveur du consentement courant (granted / revoked / missing)', async () => {
    const grantedBuilder = createFakeBuilder({
      data: { revoked_at: null },
      error: null,
    });
    const granted = createSupabaseAccountClient(
      createFakeSupabase({ tables: { consents: grantedBuilder } }).supabase
    );
    await expect(
      granted.getConsentStatus('user-1', 'privacy_policy', 'v1-2026-12-26')
    ).resolves.toEqual({ data: 'granted', error: null });

    const revokedBuilder = createFakeBuilder({
      data: { revoked_at: '2026-12-26T11:00:00.000Z' },
      error: null,
    });
    const revoked = createSupabaseAccountClient(
      createFakeSupabase({ tables: { consents: revokedBuilder } }).supabase
    );
    await expect(
      revoked.getConsentStatus('user-1', 'privacy_policy', 'v1-2026-12-26')
    ).resolves.toEqual({ data: 'revoked', error: null });

    const missingBuilder = createFakeBuilder({ data: null, error: null });
    const missing = createSupabaseAccountClient(
      createFakeSupabase({ tables: { consents: missingBuilder } }).supabase
    );
    await expect(
      missing.getConsentStatus('user-1', 'privacy_policy', 'v1-2026-12-26')
    ).resolves.toEqual({ data: 'missing', error: null });
  });

  it('récupère réglages, programmes agrégés, historique et consentements pour l’export', async () => {
    const settingsBuilder = createFakeBuilder({
      data: {
        theme: 'light',
        sound: false,
        updated_at: '2026-12-26T10:00:00.000Z',
        deleted_at: null,
      },
      error: null,
    });
    const programsBuilder = createFakeBuilder({
      data: [
        {
          id: 'p1',
          client_key: 'prog-1',
          name: 'Programme',
          position: 0,
          created_at: '2026-12-26T10:00:00.000Z',
          updated_at: '2026-12-26T10:00:00.000Z',
          deleted_at: null,
          program_sessions: [
            {
              id: 's1',
              client_key: 'session-1',
              name: 'Séance A',
              position: 0,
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
                  deleted_at: null,
                },
              ],
            },
          ],
        },
      ],
      error: null,
    });
    const logsBuilder = createFakeBuilder({
      data: [
        {
          id: 'l1',
          client_key: 's1000',
          program_id: 'full-body-maison',
          program_name: 'Full body maison',
          session: 'A',
          session_name: 'Séance A',
          started_at: '2026-12-26T10:00:00.000Z',
          finished_at: '2026-12-26T10:30:00.000Z',
          duration_sec: 1800,
          sets_done: 10,
          sets_total: 12,
          exercises_done: 4,
          exercises_total: 5,
          skipped: 1,
          updated_at: '2026-12-26T10:30:00.000Z',
          deleted_at: null,
        },
      ],
      error: null,
    });
    const consentsBuilder = createFakeBuilder({
      data: [
        {
          id: 'c1',
          type: 'privacy_policy',
          version: 'v1-2026-12-26',
          granted_at: '2026-12-26T10:00:00.000Z',
          revoked_at: null,
          document_url: 'https://soma.example.fr/privacy.html',
          created_at: '2026-12-26T10:00:00.000Z',
        },
      ],
      error: null,
    });
    const aiConversationsBuilder = createFakeBuilder({
      data: [
        {
          id: 'conv-1',
          title: 'Conseil squat',
          created_at: '2026-12-26T10:00:00.000Z',
          updated_at: '2026-12-26T10:05:00.000Z',
          deleted_at: null,
        },
      ],
      error: null,
    });
    const aiMessagesBuilder = createFakeBuilder({
      data: [
        {
          id: 'msg-1',
          conversation_id: 'conv-1',
          role: 'assistant',
          content: 'Réponse du coach',
          metadata: { proposal: null },
          created_at: '2026-12-26T10:01:00.000Z',
        },
      ],
      error: null,
    });
    const { supabase, from } = createFakeSupabase({
      tables: {
        user_settings: settingsBuilder,
        programs: programsBuilder,
        workout_logs: logsBuilder,
        consents: consentsBuilder,
        ai_conversations: aiConversationsBuilder,
        ai_messages: aiMessagesBuilder,
      },
    });
    const client = createSupabaseAccountClient(supabase);
    const result = await client.fetchExportData('user-1');
    expect(result.error).toBeNull();
    expect(result.data).toMatchObject({
      settings: { theme: 'light', sound: false },
      consents: [{ version: 'v1-2026-12-26', revoked_at: null }],
    });
    expect(result.data?.programs[0]?.sessions[0]?.exercises[0]?.exercise_id).toBe('squat');
    expect(result.data?.workoutLogs[0]?.duration_sec).toBe(1800);
    expect(result.data?.aiConversations).toEqual([
      {
        id: 'conv-1',
        title: 'Conseil squat',
        created_at: '2026-12-26T10:00:00.000Z',
        updated_at: '2026-12-26T10:05:00.000Z',
        deleted_at: null,
      },
    ]);
    expect(result.data?.aiMessages).toEqual([
      {
        id: 'msg-1',
        conversation_id: 'conv-1',
        role: 'assistant',
        content: 'Réponse du coach',
        metadata: { proposal: null },
        created_at: '2026-12-26T10:01:00.000Z',
      },
    ]);
    expect(from).toHaveBeenCalledWith('consents');
    expect(consentsBuilder.mocks.select).toHaveBeenCalledWith('*');
    expect(from).toHaveBeenCalledWith('ai_conversations');
    expect(from).toHaveBeenCalledWith('ai_messages');
    expect(aiConversationsBuilder.mocks.eq).toHaveBeenCalledWith('user_id', 'user-1');
  });

  it('propage une erreur réseau de l’export sans lever', async () => {
    const failing = createFakeBuilder({
      data: null,
      error: { status: 0, message: 'Network request failed' },
    });
    const empty = createFakeBuilder({ data: [], error: null });
    const { supabase } = createFakeSupabase({
      tables: {
        user_settings: failing,
        programs: empty,
        workout_logs: empty,
        consents: empty,
        ai_conversations: empty,
        ai_messages: empty,
      },
    });
    const client = createSupabaseAccountClient(supabase);
    const result = await client.fetchExportData('user-1');
    expect(result.data).toBeNull();
    expect(result.error?.message).toBe('Network request failed');
  });
});
