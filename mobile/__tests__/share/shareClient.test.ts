import type { Session, SupabaseClient } from '@supabase/supabase-js';

import { createSupabaseShareClient } from '@/cloud';

import { SAMPLE_PAYLOAD } from '../../test-utils/share';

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

function createFakeBuilder(outcome: QueryOutcome) {
  const calls: { method: string; args: unknown[] }[] = [];
  const builder: Record<string, unknown> = {};
  for (const method of ['select', 'eq', 'order', 'maybeSingle']) {
    builder[method] = jest.fn((...args: unknown[]) => {
      calls.push({ method, args });
      return builder;
    });
  }
  builder.then = (
    onFulfilled?: (value: QueryOutcome) => unknown,
    onRejected?: (reason: unknown) => unknown
  ) => Promise.resolve(outcome).then(onFulfilled, onRejected);
  return { builder, calls };
}

function createFakeSupabase(options: {
  tables?: Record<string, ReturnType<typeof createFakeBuilder>>;
  rpc?: (fn: string, args?: Record<string, unknown>) => QueryOutcome | Promise<QueryOutcome>;
}) {
  const from = jest.fn((table: string) => {
    const builder = options.tables?.[table];
    if (!builder) throw new Error(`Table inattendue : ${table}`);
    return builder.builder;
  });
  const rpc = jest.fn(async (fn: string, args?: Record<string, unknown>) =>
    options.rpc ? options.rpc(fn, args) : { data: null, error: null }
  );
  const getSession = jest.fn(async () => ({
    data: { session: { user: { id: 'user-1' } } as unknown as Session },
    error: null,
  }));
  const supabase = { from, rpc, auth: { getSession } } as unknown as SupabaseClient;
  return { supabase, from, rpc, getSession };
}

describe('createSupabaseShareClient — P4', () => {
  it('envoie soma_create_share avec le payload, l’expiration et la clé programme', async () => {
    const { supabase, rpc } = createFakeSupabase({
      rpc: () => ({
        data: {
          share_id: 'share-1',
          token: '0123456789abcdef0123456789abcdef',
          program_name: 'Programme partagé',
          program_key: 'prog-1',
          created_at: '2026-12-26T12:00:00.000Z',
          expires_at: '2027-01-25T12:00:00.000Z',
        },
        error: null,
      }),
    });
    const client = createSupabaseShareClient(supabase);
    const result = await client.createShare({
      payload: SAMPLE_PAYLOAD,
      expiresAt: '2027-01-25T12:00:00.000Z',
      programKey: 'prog-1',
    });
    expect(rpc).toHaveBeenCalledWith('soma_create_share', {
      p_payload: SAMPLE_PAYLOAD,
      p_expires_at: '2027-01-25T12:00:00.000Z',
      p_program_key: 'prog-1',
    });
    expect(result.error).toBeNull();
    expect(result.data).toEqual({
      shareId: 'share-1',
      token: '0123456789abcdef0123456789abcdef',
      programName: 'Programme partagé',
      programKey: 'prog-1',
      createdAt: '2026-12-26T12:00:00.000Z',
      expiresAt: '2027-01-25T12:00:00.000Z',
    });
  });

  it('résout, révoque et enregistre un import via les RPC soma_*', async () => {
    const { supabase, rpc } = createFakeSupabase({
      rpc: (fn) => {
        if (fn === 'soma_resolve_share') {
          return {
            data: {
              share_id: 'share-1',
              program_name: 'Programme partagé',
              payload: SAMPLE_PAYLOAD,
              created_at: '2026-12-26T12:00:00.000Z',
              expires_at: null,
            },
            error: null,
          };
        }
        if (fn === 'soma_revoke_share') return { data: true, error: null };
        if (fn === 'soma_record_share_import') {
          return {
            data: { share_id: 'share-1', imported_at: '2026-12-26T12:05:00.000Z' },
            error: null,
          };
        }
        return { data: null, error: { code: 'PGRST202', message: 'unknown rpc' } };
      },
    });
    const client = createSupabaseShareClient(supabase);

    const resolved = await client.resolveShare('0123456789abcdef0123456789abcdef');
    expect(rpc).toHaveBeenCalledWith('soma_resolve_share', {
      p_token: '0123456789abcdef0123456789abcdef',
    });
    expect(resolved.data?.shareId).toBe('share-1');
    expect(resolved.data?.payload).toEqual(SAMPLE_PAYLOAD);

    const revoked = await client.revokeShare('share-1');
    expect(rpc).toHaveBeenCalledWith('soma_revoke_share', { p_share_id: 'share-1' });
    expect(revoked).toEqual({ data: true, error: null });

    const imported = await client.recordShareImport('0123456789abcdef0123456789abcdef');
    expect(rpc).toHaveBeenCalledWith('soma_record_share_import', {
      p_token: '0123456789abcdef0123456789abcdef',
    });
    expect(imported.data).toEqual({
      shareId: 'share-1',
      importedAt: '2026-12-26T12:05:00.000Z',
    });
  });

  it('liste les partages du propriétaire (filtrés par program_key si fourni)', async () => {
    const shares = createFakeBuilder({
      data: [
        {
          id: 'share-1',
          program_key: 'prog-1',
          program_name: 'Programme partagé',
          created_at: '2026-12-26T12:00:00.000Z',
          expires_at: '2027-01-25T12:00:00.000Z',
          revoked_at: null,
        },
        { id: 'invalide' },
      ],
      error: null,
    });
    const { supabase } = createFakeSupabase({ tables: { shares } });
    const client = createSupabaseShareClient(supabase);

    const all = await client.listOwnShares();
    const selectCall = shares.calls.find((call) => call.method === 'select');
    expect(selectCall?.args[0]).toBe(
      'id, program_key, program_name, created_at, expires_at, revoked_at'
    );
    expect(shares.calls.some((call) => call.method === 'order')).toBe(true);
    expect(all.data).toEqual([
      {
        id: 'share-1',
        program_key: 'prog-1',
        program_name: 'Programme partagé',
        created_at: '2026-12-26T12:00:00.000Z',
        expires_at: '2027-01-25T12:00:00.000Z',
        revoked_at: null,
      },
    ]);

    await client.listOwnShares('prog-1');
    expect(
      shares.calls.some((call) => call.method === 'eq' && call.args[0] === 'program_key')
    ).toBe(true);
  });

  it('lit la trace d’import du compte courant', async () => {
    const shareImports = createFakeBuilder({
      data: { share_id: 'share-1', imported_at: '2026-12-26T12:05:00.000Z' },
      error: null,
    });
    const { supabase } = createFakeSupabase({ tables: { share_imports: shareImports } });
    const client = createSupabaseShareClient(supabase);
    expect(await client.getShareImport('share-1')).toEqual({
      data: { shareId: 'share-1', importedAt: '2026-12-26T12:05:00.000Z' },
      error: null,
    });
    expect(shareImports.calls.some((call) => call.method === 'maybeSingle')).toBe(true);

    const empty = createFakeBuilder({ data: null, error: null });
    const second = createSupabaseShareClient(
      createFakeSupabase({ tables: { share_imports: empty } }).supabase
    );
    expect(await second.getShareImport('share-1')).toEqual({ data: null, error: null });
  });

  it('normalise les erreurs et exceptions réseau en CloudResult', async () => {
    const { supabase } = createFakeSupabase({
      rpc: () => {
        throw new Error('Network request failed');
      },
    });
    const client = createSupabaseShareClient(supabase);
    const result = await client.resolveShare('0123456789abcdef0123456789abcdef');
    expect(result.data).toBeNull();
    expect(result.error?.message).toMatch(/Network request failed/);

    const errorFake = createFakeSupabase({
      rpc: () => ({
        data: null,
        error: { code: '22023', message: 'Lien de partage introuvable, expiré ou révoqué' },
      }),
    });
    const second = createSupabaseShareClient(errorFake.supabase);
    const failed = await second.resolveShare('0123456789abcdef0123456789abcdef');
    expect(failed.data).toBeNull();
    expect(failed.error?.code).toBe('22023');
  });

  it('expose la session via auth.getSession', async () => {
    const { supabase } = createFakeSupabase({});
    const client = createSupabaseShareClient(supabase);
    const session = await client.auth.getSession();
    expect(session.data.session?.user.id).toBe('user-1');
    expect(session.error).toBeNull();
  });

  it('purge les partages anciens via soma_purge_shares (rétention 30 j)', async () => {
    const { supabase, rpc } = createFakeSupabase({
      rpc: () => ({ data: 3, error: null }),
    });
    const client = createSupabaseShareClient(supabase);
    const result = await client.purgeShares();
    expect(rpc).toHaveBeenCalledWith('soma_purge_shares', { p_retention_days: 30 });
    expect(result).toEqual({ data: 3, error: null });

    const invalid = createFakeSupabase({ rpc: () => ({ data: 'x', error: null }) });
    expect(await createSupabaseShareClient(invalid.supabase).purgeShares()).toEqual({
      data: 0,
      error: null,
    });
  });

  it('renvoie une erreur réseau normalisée (status 0) si l’exception n’est pas exploitable', async () => {
    const { supabase } = createFakeSupabase({
      rpc: () => {
        throw null;
      },
    });
    const client = createSupabaseShareClient(supabase);
    const result = await client.resolveShare('0123456789abcdef0123456789abcdef');
    expect(result).toEqual({ data: null, error: { status: 0, message: 'Erreur réseau' } });
  });
});
