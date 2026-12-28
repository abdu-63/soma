import type { SupabaseClient } from '@supabase/supabase-js';

import { createSupabaseCoachClient } from '@/cloud/coachClient';
import {
  COACH_ERRORS,
  CoachService,
  COACH_CONTEXT_LIMITS,
  COACH_DAILY_MESSAGE_LIMIT,
  buildCoachContext,
  mapCoachError,
  type CoachContext,
} from '@/coach';
import { CONSENT_STORAGE_KEY, saveLocalConsentRecord } from '@/legal';
import { defaultAppState, type AppState, type WorkoutLog } from '@/domain';

import {
  createFakeCoachCloud,
  makeCoachMessage,
  makeCoachSendResponse,
} from '../../test-utils/coach';
import { createMemoryStorage } from '../../test-utils/cloud';
import { makeConsentRecord } from '../../test-utils/legal';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
  },
}));

interface QueryResult {
  data: unknown;
  error: unknown;
}

interface FakeQuery {
  select: jest.Mock;
  eq: jest.Mock;
  is: jest.Mock;
  order: jest.Mock;
  limit: jest.Mock;
  range: jest.Mock;
  delete: jest.Mock;
  maybeSingle: jest.Mock;
  then: (
    resolve: (value: QueryResult) => unknown,
    reject?: (reason: unknown) => unknown
  ) => Promise<unknown>;
}

function makeQuery(result: QueryResult): FakeQuery {
  const query = {} as FakeQuery;
  const chain = () => query;
  for (const method of ['select', 'eq', 'is', 'order', 'limit', 'range', 'delete'] as const) {
    query[method] = jest.fn(chain);
  }
  query.maybeSingle = jest.fn(async () => result);
  query.then = (resolve, reject) => Promise.resolve(result).then(resolve, reject);
  return query;
}

function makeFakeSupabase(
  overrides: {
    invoke?: jest.Mock;
    from?: (table: string) => unknown;
    getSession?: jest.Mock;
  } = {}
) {
  const invoke =
    overrides.invoke ??
    jest.fn(async () => ({
      data: makeCoachSendResponse(),
      error: null,
    }));
  const from = overrides.from ?? (() => makeQuery({ data: [], error: null }));
  const getSession =
    overrides.getSession ??
    jest.fn(async () => ({ data: { session: { user: { id: 'user-1' } } }, error: null }));
  const client = {
    functions: { invoke },
    auth: { getSession },
    from,
  } as unknown as SupabaseClient;
  return { client, invoke, from, getSession };
}

const USABLE_CONTEXT: CoachContext = {
  activeProgramName: 'Push / Pull maison',
  programsSummary: 'Actif : Push / Pull maison',
  historySummary: 'Total séances : 0',
  catalog: [{ id: 'squat', name: 'Squat', muscles: 'Quadriceps' }],
};

describe('createSupabaseCoachClient — appels Edge Function et lectures RLS', () => {
  it('invoque l’Edge Function ai-coach avec le corps de requête', async () => {
    const response = makeCoachSendResponse();
    const { client, invoke } = makeFakeSupabase({
      invoke: jest.fn(async () => ({ data: response, error: null })),
    });
    const coachClient = createSupabaseCoachClient(client);
    const body = {
      conversationId: null,
      message: 'Bonjour',
      context: USABLE_CONTEXT,
    };
    const result = await coachClient.invokeCoach(body);
    expect(invoke).toHaveBeenCalledWith('ai-coach', { body });
    expect(result.error).toBeNull();
    expect(result.data).toEqual(response);
  });

  it('extrait code, statut, message et quota d’une erreur HTTP de functions.invoke', async () => {
    const invokeError = Object.assign(new Error('Edge Function returned a non-2xx status code'), {
      context: {
        status: 429,
        json: async () => ({
          error: 'quota_exceeded',
          message: 'Quota atteint',
          quota: { limit: 20, used: 20, remaining: 0, date: '2026-12-26' },
        }),
      },
    });
    const { client } = makeFakeSupabase({
      invoke: jest.fn(async () => ({ data: null, error: invokeError })),
    });
    const coachClient = createSupabaseCoachClient(client);
    const result = await coachClient.invokeCoach({
      conversationId: null,
      message: 'Bonjour',
      context: USABLE_CONTEXT,
    });
    expect(result.data).toBeNull();
    expect(result.error).toMatchObject({
      status: 429,
      code: 'quota_exceeded',
      message: 'Quota atteint',
      quota: { limit: 20, used: 20, remaining: 0, date: '2026-12-26' },
    });
  });

  it('gère aussi un corps {error} renvoyé dans data et une erreur réseau levée', async () => {
    const { client } = makeFakeSupabase({
      invoke: jest.fn(async () => ({
        data: { error: 'consent_required', message: 'Consentement requis' },
        error: null,
      })),
    });
    const coachClient = createSupabaseCoachClient(client);
    const consent = await coachClient.invokeCoach({
      conversationId: null,
      message: 'Bonjour',
      context: USABLE_CONTEXT,
    });
    expect(consent.error).toMatchObject({ status: 403, code: 'consent_required' });

    const failing = makeFakeSupabase({
      invoke: jest.fn(async () => {
        throw new Error('Failed to fetch');
      }),
    });
    const networkClient = createSupabaseCoachClient(failing.client);
    const network = await networkClient.invokeCoach({
      conversationId: null,
      message: 'Bonjour',
      context: USABLE_CONTEXT,
    });
    expect(network.error).toMatchObject({ status: 0, code: 'network_error' });

    const fetchError = makeFakeSupabase({
      invoke: jest.fn(async () => ({
        data: null,
        error: {
          name: 'FunctionsFetchError',
          message: 'Failed to send a request to the Edge Function',
        },
      })),
    });
    const serverError = await createSupabaseCoachClient(fetchError.client).invokeCoach({
      conversationId: null,
      message: 'Bonjour',
      context: USABLE_CONTEXT,
    });
    expect(serverError.error).toMatchObject({ status: 0, code: 'network_error' });
  });

  it('liste les conversations, les messages, supprime et lit le quota du jour', async () => {
    const conversationsQuery = makeQuery({
      data: [
        {
          id: 'conv-1',
          title: 'Conseil squat',
          created_at: '2026-12-26T10:00:00.000Z',
          updated_at: '2026-12-26T10:05:00.000Z',
        },
        { id: '', title: 'invalide' },
      ],
      error: null,
    });
    const messagesQuery = makeQuery({
      data: [
        {
          id: 'm1',
          role: 'assistant',
          content: 'Réponse',
          metadata: { proposal: null },
          created_at: '2026-12-26T10:05:00.000Z',
        },
        { id: 'm2', role: 'system', content: 'invalide', created_at: '2026-12-26T10:06:00.000Z' },
      ],
      error: null,
    });
    const usageQuery = makeQuery({ data: { message_count: 7 }, error: null });
    const deleteQuery = makeQuery({ data: null, error: null });
    const from = jest.fn((table: string) => {
      if (table === 'ai_conversations') return conversationsQuery;
      if (table === 'ai_messages') return messagesQuery;
      if (table === 'ai_usage') return usageQuery;
      return makeQuery({ data: null, error: null });
    });
    const { client } = makeFakeSupabase({ from });
    const coachClient = createSupabaseCoachClient(client);

    const conversations = await coachClient.listConversations();
    expect(conversations.data).toEqual([
      {
        id: 'conv-1',
        title: 'Conseil squat',
        createdAt: '2026-12-26T10:00:00.000Z',
        updatedAt: '2026-12-26T10:05:00.000Z',
      },
    ]);
    expect(conversationsQuery.is).toHaveBeenCalledWith('deleted_at', null);

    const messages = await coachClient.listMessages('conv-1');
    expect(messages.data).toEqual([
      {
        id: 'm1',
        role: 'assistant',
        content: 'Réponse',
        metadata: { proposal: null },
        createdAt: '2026-12-26T10:05:00.000Z',
      },
    ]);
    expect(messagesQuery.eq).toHaveBeenCalledWith('conversation_id', 'conv-1');
    expect(messagesQuery.order).toHaveBeenCalledWith('created_at', { ascending: false });
    expect(messagesQuery.limit).toHaveBeenCalledWith(100);

    const usage = await coachClient.getTodayUsage('user-1', '2026-12-26');
    expect(usage.data).toEqual({ used: 7 });
    expect(usageQuery.eq).toHaveBeenCalledWith('user_id', 'user-1');
    expect(usageQuery.eq).toHaveBeenCalledWith('usage_date', '2026-12-26');

    const fromDelete = jest.fn(() => deleteQuery);
    const deleteClient = createSupabaseCoachClient(makeFakeSupabase({ from: fromDelete }).client);
    const deleted = await deleteClient.deleteConversation('conv-1');
    expect(deleted.error).toBeNull();
    expect(deleteQuery.delete).toHaveBeenCalled();
    expect(deleteQuery.eq).toHaveBeenCalledWith('id', 'conv-1');
  });

  it('liste les 100 derniers messages dans l’ordre chronologique', async () => {
    const messagesQuery = makeQuery({
      data: [
        {
          id: 'm2',
          role: 'user',
          content: 'Plus récent',
          metadata: {},
          created_at: '2026-12-26T10:06:00.000Z',
        },
        {
          id: 'm1',
          role: 'assistant',
          content: 'Plus ancien',
          metadata: {},
          created_at: '2026-12-26T10:05:00.000Z',
        },
      ],
      error: null,
    });
    const coachClient = createSupabaseCoachClient(
      makeFakeSupabase({ from: () => messagesQuery }).client
    );
    const result = await coachClient.listMessages('conv-1');
    expect(result.data?.map((message) => message.id)).toEqual(['m1', 'm2']);
    expect(messagesQuery.order).toHaveBeenCalledWith('created_at', { ascending: false });
    expect(messagesQuery.limit).toHaveBeenCalledWith(100);
  });

  it('pagine les conversations au-delà de 50 (et donc au-delà de 30)', async () => {
    const rows = Array.from({ length: 120 }, (_, index) => ({
      id: `conv-${index}`,
      title: `Conversation ${index}`,
      created_at: '2026-12-26T10:00:00.000Z',
      updated_at: '2026-12-26T10:05:00.000Z',
    }));
    interface PaginatedFakeQuery {
      select: jest.Mock;
      is: jest.Mock;
      order: jest.Mock;
      eq: jest.Mock;
      range: jest.Mock;
      then: (
        resolve: (value: QueryResult) => unknown,
        reject?: (reason: unknown) => unknown
      ) => Promise<unknown>;
    }
    const ranges: [number, number][] = [];
    const paginatedQuery = {} as PaginatedFakeQuery;
    const chain = () => paginatedQuery;
    paginatedQuery.select = jest.fn(chain);
    paginatedQuery.is = jest.fn(chain);
    paginatedQuery.order = jest.fn(chain);
    paginatedQuery.eq = jest.fn(chain);
    paginatedQuery.range = jest.fn((from: number, to: number) => {
      ranges.push([from, to]);
      return paginatedQuery;
    });
    paginatedQuery.then = (resolve, reject) => {
      const last = ranges[ranges.length - 1] ?? [0, 49];
      return Promise.resolve({
        data: rows.slice(last[0], last[1] + 1),
        error: null,
      }).then(resolve, reject);
    };
    const coachClient = createSupabaseCoachClient(
      makeFakeSupabase({ from: () => paginatedQuery }).client
    );
    const result = await coachClient.listConversations();
    expect(result.data).toHaveLength(120);
    expect(ranges).toEqual([
      [0, 49],
      [50, 99],
      [100, 149],
    ]);
  });

  it('supprime tout l’historique du compte via deleteAllConversations (RLS)', async () => {
    const deleteAllQuery = makeQuery({
      data: [{ id: 'conv-1' }, { id: 'conv-2' }],
      error: null,
    });
    const { client, getSession } = makeFakeSupabase({
      from: () => deleteAllQuery,
    });
    const coachClient = createSupabaseCoachClient(client);
    const result = await coachClient.deleteAllConversations();
    expect(result).toEqual({ data: 2, error: null });
    expect(getSession).toHaveBeenCalledTimes(1);
    expect(deleteAllQuery.delete).toHaveBeenCalled();
    expect(deleteAllQuery.eq).toHaveBeenCalledWith('user_id', 'user-1');
    expect(deleteAllQuery.select).toHaveBeenCalledWith('id');

    const unsigned = makeFakeSupabase({
      from: () => deleteAllQuery,
      getSession: jest.fn(async () => ({ data: { session: null }, error: null })),
    });
    const unauthorized = await createSupabaseCoachClient(unsigned.client).deleteAllConversations();
    expect(unauthorized.error).toMatchObject({ status: 401, code: 'unauthorized' });
  });
});

describe('CoachService — porte compte/consentement, quota et erreurs', () => {
  it('détermine l’état d’accès (non configuré, déconnecté, consentement requis, prêt)', async () => {
    const unconfigured = new CoachService(null);
    expect(unconfigured.isConfigured()).toBe(false);
    expect(await unconfigured.getAccessState()).toBe('unconfigured');
    expect(await unconfigured.getCurrentUserId()).toBeNull();

    const signedOutCloud = createFakeCoachCloud({ signedIn: false });
    const signedOut = new CoachService(signedOutCloud.client, { storage: createMemoryStorage() });
    expect(await signedOut.getAccessState()).toBe('signed_out');

    const cloud = createFakeCoachCloud({ signedIn: true, used: 5 });
    const storage = createMemoryStorage();
    const service = new CoachService(cloud.client, {
      storage,
      now: () => Date.UTC(2026, 11, 26, 12, 0, 0),
    });
    expect(await service.getAccessState()).toBe('consent_required');

    await saveLocalConsentRecord(makeConsentRecord(), storage);
    expect(await service.getAccessState()).toBe('ready');
    expect(storage.values.has(CONSENT_STORAGE_KEY)).toBe(true);
    expect(await service.loadTodayQuota()).toEqual({
      limit: COACH_DAILY_MESSAGE_LIMIT,
      used: 5,
      remaining: 15,
      date: '2026-12-26',
    });
  });

  it('envoie un message, borne le contexte et retourne la réponse validée', async () => {
    const cloud = createFakeCoachCloud({ used: 1 });
    const response = makeCoachSendResponse({
      quota: { limit: 20, used: 2, remaining: 18, date: '2026-12-26' },
    });
    cloud.respondWith(response);
    const service = new CoachService(cloud.client, {
      storage: createMemoryStorage(),
      now: () => Date.UTC(2026, 11, 26, 12, 0, 0),
    });
    const hugeContext: CoachContext = {
      activeProgramName: 'x'.repeat(500),
      programsSummary: 'programmes '.repeat(500),
      historySummary: 'historique '.repeat(500),
      catalog: Array.from({ length: 80 }, (_, index) => ({
        id: `ex-${index}`,
        name: 'n'.repeat(100),
        muscles: 'm'.repeat(300),
      })),
    };
    const result = await service.sendMessage({
      conversationId: null,
      message: '  Bonjour coach  ',
      context: hugeContext,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.response.assistantMessage.content).toContain('Échauffe-toi');
      expect(result.response.quota.remaining).toBe(18);
    }
    const sent = cloud.invokeCoach.mock.calls[0]?.[0];
    expect(sent?.message).toBe('Bonjour coach');
    expect(sent?.conversationId).toBeNull();
    expect(sent?.context.activeProgramName?.length).toBeLessThanOrEqual(
      COACH_CONTEXT_LIMITS.activeProgramName
    );
    expect(sent?.context.programsSummary.length).toBeLessThanOrEqual(
      COACH_CONTEXT_LIMITS.programsSummary
    );
    expect(sent?.context.historySummary.length).toBeLessThanOrEqual(
      COACH_CONTEXT_LIMITS.historySummary
    );
    expect(sent?.context.catalog.length).toBeLessThanOrEqual(COACH_CONTEXT_LIMITS.catalogEntries);
    expect(sent?.context.catalog[0]?.name.length).toBeLessThanOrEqual(
      COACH_CONTEXT_LIMITS.catalogName
    );
  });

  it('refuse un message vide ou trop long sans appeler le réseau', async () => {
    const cloud = createFakeCoachCloud();
    const service = new CoachService(cloud.client, { storage: createMemoryStorage() });
    const empty = await service.sendMessage({
      conversationId: null,
      message: '   ',
      context: USABLE_CONTEXT,
    });
    expect(empty).toMatchObject({ ok: false, kind: 'invalid_request' });
    const tooLong = await service.sendMessage({
      conversationId: null,
      message: 'a'.repeat(1501),
      context: USABLE_CONTEXT,
    });
    expect(tooLong).toMatchObject({ ok: false, kind: 'invalid_request' });
    expect(cloud.invokeCoach).not.toHaveBeenCalled();
  });

  it('mappe 401, 403 consentement, 429 quota, 429 débit, 503 fournisseurs, réseau et réponse invalide', async () => {
    const cloud = createFakeCoachCloud();
    const service = new CoachService(cloud.client, {
      storage: createMemoryStorage(),
      now: () => Date.UTC(2026, 11, 26, 12, 0, 0),
    });
    const send = () =>
      service.sendMessage({
        conversationId: null,
        message: 'Bonjour',
        context: USABLE_CONTEXT,
      });

    cloud.failWith({ status: 401, code: 'unauthorized', message: 'jwt' });
    expect(await send()).toMatchObject({ ok: false, kind: 'auth', canCreateManually: false });

    cloud.failWith({ status: 403, code: 'consent_required', message: 'consent' });
    const consent = await send();
    expect(consent).toMatchObject({
      ok: false,
      kind: 'consent_required',
      error: COACH_ERRORS.consentRequired,
    });

    cloud.failWith({
      status: 429,
      code: 'quota_exceeded',
      message: 'quota',
      quota: { limit: 20, used: 20, remaining: 0, date: '2026-12-26' },
    });
    const quota = await send();
    expect(quota).toMatchObject({
      ok: false,
      kind: 'quota_exceeded',
      canCreateManually: true,
      error: COACH_ERRORS.quotaExceeded,
    });
    if (!quota.ok) expect(quota.quota?.remaining).toBe(0);

    cloud.failWith({ status: 429, code: 'rate_limited', message: 'trop de requêtes' });
    const rateLimited = await send();
    expect(rateLimited).toMatchObject({
      ok: false,
      kind: 'rate_limited',
      canCreateManually: true,
      error: COACH_ERRORS.rateLimited,
    });
    if (!rateLimited.ok) expect(rateLimited.error).toContain('60 requêtes par 24 h');

    cloud.failWith({
      status: 404,
      code: 'conversation_not_found',
      message: 'Conversation supprimée',
    });
    expect(await send()).toMatchObject({
      ok: false,
      kind: 'conversation_not_found',
      error: COACH_ERRORS.conversationNotFound,
      canCreateManually: false,
    });

    cloud.failWith({ status: 503, code: 'provider_unavailable', message: 'indisponible' });
    const provider = await send();
    expect(provider).toMatchObject({
      ok: false,
      kind: 'provider_unavailable',
      canCreateManually: true,
      error: COACH_ERRORS.providerUnavailable,
    });

    cloud.failWith({ status: 0, message: 'Failed to fetch' });
    expect(await send()).toMatchObject({ ok: false, kind: 'network', canCreateManually: false });

    cloud.failWith({ status: 400, code: 'invalid_request', message: 'invalide' });
    expect(await send()).toMatchObject({ ok: false, kind: 'invalid_request' });

    cloud.setInvokeResult({ data: { unexpected: true }, error: null });
    expect(await send()).toMatchObject({ ok: false, kind: 'server' });

    expect(mapCoachError({ status: 500, code: 'server_error' })).toMatchObject({
      kind: 'server',
    });
    expect(mapCoachError({ status: 429, code: 'quota_exceeded' }).quota?.remaining).toBe(0);
    // Edge Function non déployée / passerelle indisponible : repli manuel.
    expect(mapCoachError({ status: 404, message: 'Not found' })).toMatchObject({
      kind: 'provider_unavailable',
      canCreateManually: true,
    });
    expect(mapCoachError({ status: 503 })).toMatchObject({
      kind: 'provider_unavailable',
      canCreateManually: true,
    });
  });

  it('charge l’historique, le supprime et gère les erreurs de lecture/suppression', async () => {
    const message = makeCoachMessage({ id: 'm1', content: 'Ancien échange' });
    const cloud = createFakeCoachCloud({
      conversations: [
        {
          id: 'conv-1',
          title: 'Conv 1',
          createdAt: '2026-12-26T10:00:00Z',
          updatedAt: '2026-12-26T10:00:00Z',
        },
        {
          id: 'conv-2',
          title: 'Conv 2',
          createdAt: '2026-12-26T11:00:00Z',
          updatedAt: '2026-12-26T11:00:00Z',
        },
      ],
      messages: { 'conv-1': [message] },
    });
    const service = new CoachService(cloud.client, { storage: createMemoryStorage() });
    const list = await service.loadConversations();
    expect(list.ok).toBe(true);
    if (list.ok) expect(list.conversations).toHaveLength(2);
    const messages = await service.loadMessages('conv-1');
    expect(messages).toEqual({ ok: true, messages: [message] });

    cloud.listConversations.mockResolvedValueOnce({
      data: null,
      error: { status: 401, code: 'unauthorized', message: 'jwt' },
    });
    expect(await service.loadConversations()).toEqual({ ok: false, error: COACH_ERRORS.auth });
    cloud.listMessages.mockResolvedValueOnce({
      data: null,
      error: { status: 500, message: 'boom' },
    });
    expect(await service.loadMessages('conv-1')).toEqual({
      ok: false,
      error: COACH_ERRORS.messagesLoad,
    });

    const single = await service.deleteConversation('conv-1');
    expect(single).toEqual({ ok: true });
    expect(cloud.state.conversations.map((c) => c.id)).toEqual(['conv-2']);

    const cleared = await service.clearHistory();
    expect(cleared).toEqual({ ok: true, deleted: 1 });
    expect(cloud.deleteAllConversations).toHaveBeenCalled();
    expect(cloud.state.conversations).toEqual([]);
    expect(await service.clearHistory()).toEqual({ ok: true, deleted: 0 });

    cloud.deleteConversation.mockResolvedValueOnce({
      data: null,
      error: { status: 0, message: 'offline' },
    });
    expect(await service.deleteConversation('conv-x')).toEqual({
      ok: false,
      error: COACH_ERRORS.network,
    });
  });

  it('efface plus de 30 conversations via deleteAllConversations sans dépendre de listConversations', async () => {
    const conversations = Array.from({ length: 35 }, (_, index) => ({
      id: `conv-${index}`,
      title: `Conv ${index}`,
      createdAt: '2026-12-26T10:00:00Z',
      updatedAt: '2026-12-26T10:00:00Z',
    }));
    const cloud = createFakeCoachCloud({ conversations });
    const service = new CoachService(cloud.client, { storage: createMemoryStorage() });
    const result = await service.clearHistory();
    expect(result).toEqual({ ok: true, deleted: 35 });
    expect(cloud.deleteAllConversations).toHaveBeenCalledTimes(1);
    expect(cloud.deleteConversation).not.toHaveBeenCalled();
    expect(cloud.listConversations).not.toHaveBeenCalled();
    expect(cloud.state.conversations).toEqual([]);
  });
});

describe('buildCoachContext — contexte borné sans donnée d’identité', () => {
  function sampleState(): AppState {
    const now = Date.UTC(2026, 11, 26, 12, 0, 0);
    const logs: WorkoutLog[] = Array.from({ length: 8 }, (_, index) => ({
      id: `s${index}`,
      programId: 'full-body-maison',
      programName: 'Push / Pull maison',
      session: index % 2 === 0 ? 'A' : 'B',
      sessionName: index % 2 === 0 ? 'Push A' : 'Pull A',
      startedAt: now - index * 86_400_000 - 3_600_000,
      finishedAt: now - index * 86_400_000,
      durationSec: 2700,
      setsDone: 24,
      setsTotal: 28,
      exercisesDone: 8,
      exercisesTotal: 10,
      skipped: 1,
    }));
    return {
      ...defaultAppState(),
      selectedProgramId: 'prog-1',
      selectedProgramSessionId: 'session-1',
      programs: [
        {
          id: 'prog-1',
          name: 'Mon programme perso',
          sessions: [
            {
              id: 'session-1',
              name: 'Haut du corps',
              exercises: [{ id: 'ex-1', exerciseId: 'pompes', sets: 4, reps: '10', rest: 60 }],
            },
          ],
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      history: logs,
    };
  }

  it('résume programme actif, autres programmes, historique et catalogue dans des bornes strictes', () => {
    const context = buildCoachContext(sampleState(), {
      now: Date.UTC(2026, 11, 26, 12, 0, 0),
    });
    expect(context.activeProgramName).toBe('Mon programme perso');
    expect(context.programsSummary).toContain('Actif : Mon programme perso');
    expect(context.programsSummary).toContain('pompes 4x10 r60s');
    expect(context.programsSummary.length).toBeLessThanOrEqual(
      COACH_CONTEXT_LIMITS.programsSummary
    );
    expect(context.historySummary).toContain('Total séances : 8');
    expect(context.historySummary).toContain('Séries validées : 192');
    expect(context.historySummary).toContain('Séances 7 derniers jours : 8');
    expect(context.historySummary.length).toBeLessThanOrEqual(COACH_CONTEXT_LIMITS.historySummary);
    expect(context.catalog.length).toBeGreaterThanOrEqual(20);
    expect(context.catalog.length).toBeLessThanOrEqual(COACH_CONTEXT_LIMITS.catalogEntries);
    expect(context.catalog.find((item) => item.id === 'squat')).toMatchObject({
      name: 'Squat',
    });
    const serialized = JSON.stringify(context);
    expect(serialized).not.toContain('alice@example.fr');
    expect(serialized).not.toContain('user-1');
  });

  it('gère un historique vide et un état par défaut', () => {
    const context = buildCoachContext(defaultAppState(), {
      now: Date.UTC(2026, 11, 26, 12, 0, 0),
    });
    expect(context.activeProgramName).toBe('Push / Pull maison');
    expect(context.historySummary).toContain('Aucune séance terminée');
  });
});
