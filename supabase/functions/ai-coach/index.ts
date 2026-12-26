import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import {
  buildProviderMessages,
  type StoredHistoryMessage,
} from './prompt.ts';
import {
  DEFAULT_PROVIDER_TIMEOUT_MS,
  generateCoachReply,
  loadProviders,
} from './providers.ts';
import {
  coachRequestSchema,
  type CoachContext,
  type SessionProposal,
} from './schemas.ts';

const PRIVACY_POLICY_TYPE = 'privacy_policy';
/** Version courante alignée sur PRIVACY_POLICY_VERSION (mobile) et 0010 (P4). */
const PRIVACY_POLICY_VERSION = 'v1-2026-12-26';
const DAILY_MESSAGE_LIMIT = 20;
const IP_DAILY_LIMIT = 60;
const MAX_BODY_BYTES = 24_000;
const HISTORY_LOAD_LIMIT = 8;
const CONVERSATION_TITLE_MAX_LENGTH = 60;

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

type ErrorCode =
  | 'unauthorized'
  | 'consent_required'
  | 'invalid_request'
  | 'conversation_not_found'
  | 'quota_exceeded'
  | 'rate_limited'
  | 'provider_unavailable'
  | 'server_error';

interface QuotaInfo {
  limit: number;
  used: number;
  remaining: number;
  date: string;
  resetAt?: string;
}

interface ConversationRecord {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

interface MessageRecord {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  metadata: unknown;
  createdAt: string;
}

interface DbConversationRow {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

interface DbMessageRow {
  id: string;
  role: string;
  content: string;
  metadata: unknown;
  created_at: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function errorResponse(
  code: ErrorCode,
  message: string,
  status: number,
  extra: Record<string, unknown> = {}
): Response {
  return jsonResponse({ error: code, message, ...extra }, status);
}

function logEvent(payload: Record<string, string | number | boolean | null>): void {
  // Journalisation minimale : jamais de contenu, de jeton, d'e-mail ni de clé.
  try {
    console.log(JSON.stringify({ event: 'ai_coach', ...payload }));
  } catch {
    // Journal indisponible : ne jamais faire échouer la requête pour autant.
  }
}

function parseQuota(data: unknown): QuotaInfo | null {
  if (!isRecord(data)) return null;
  const limit = data.limit;
  const used = data.used;
  const remaining = data.remaining;
  const date = data.date;
  if (
    typeof limit !== 'number' ||
    !Number.isInteger(limit) ||
    typeof used !== 'number' ||
    !Number.isInteger(used) ||
    typeof remaining !== 'number' ||
    !Number.isInteger(remaining) ||
    typeof date !== 'string'
  ) {
    return null;
  }
  const resetAt = typeof data.reset_at === 'string' ? data.reset_at : undefined;
  return { limit, used, remaining, date, ...(resetAt ? { resetAt } : {}) };
}

function parseAllowed(data: unknown): boolean | null {
  if (!isRecord(data) || typeof data.allowed !== 'boolean') return null;
  return data.allowed;
}

function parseConversation(row: DbConversationRow): ConversationRecord {
  return {
    id: row.id,
    title: row.title,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function parseMessage(row: DbMessageRow, expectedRole: 'user' | 'assistant'): MessageRecord {
  return {
    id: row.id,
    role: expectedRole,
    content: row.content,
    metadata: row.metadata ?? {},
    createdAt: row.created_at,
  };
}

function conversationTitle(message: string): string {
  const firstLine = message
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  const base = (firstLine ?? 'Nouvelle conversation').replace(/\s+/g, ' ');
  const truncated = base.slice(0, CONVERSATION_TITLE_MAX_LENGTH).trim();
  return truncated.length > 0 ? truncated : 'Nouvelle conversation';
}

/**
 * Récupère l'IP côté infrastructure en privilégiant les en-têtes posés par le
 * proxy : `cf-connecting-ip`, `x-real-ip`, puis le DERNIER maillon de
 * `x-forwarded-for` (le premier est contrôlable par le client). Limite
 * secondaire/best-effort : le quota par compte reste la barrière principale.
 */
function extractClientIp(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for');
  const hops = forwarded
    ?.split(',')
    .map((hop) => hop.trim())
    .filter((hop) => hop.length > 0);
  const lastHop = hops && hops.length > 0 ? hops[hops.length - 1] : undefined;
  const raw =
    req.headers.get('cf-connecting-ip')?.trim() ||
    req.headers.get('x-real-ip')?.trim() ||
    lastHop ||
    'unknown';
  return raw.slice(0, 64);
}

/**
 * Empreinte HMAC-SHA256 (hex 64, compatible contrainte `ai_ip_usage_hash_check`)
 * avec un secret serveur (`AI_IP_HASH_SECRET`, à défaut la clé service_role) :
 * l'IP en clair n'est jamais stockée et un hash non salé n'est pas réversible
 * par énumération hors service.
 */
async function hashIp(ip: string, secret: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(ip));
  return Array.from(new Uint8Array(signature))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

/** Secondes restantes avant le prochain minuit UTC (réinitialisation du quota IP). */
function secondsUntilUtcMidnight(nowMs: number = Date.now()): number {
  const now = new Date(nowMs);
  const nextMidnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return Math.max(1, Math.ceil((nextMidnight - nowMs) / 1000));
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.get('Authorization') ?? req.headers.get('authorization');
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  const token = match?.[1]?.trim();
  return token && token.length > 0 ? token : null;
}

async function callConsumeQuota(
  userClient: SupabaseClient
): Promise<{ quota: QuotaInfo; allowed: boolean } | null> {
  try {
    const { data, error } = await userClient.rpc('soma_ai_consume_quota', {
      p_limit: DAILY_MESSAGE_LIMIT,
    });
    if (error) return null;
    const quota = parseQuota(data);
    const allowed = parseAllowed(data);
    if (!quota || allowed === null) return null;
    return { quota, allowed };
  } catch {
    return null;
  }
}

/**
 * Rembourse 1 message du quota du compte via la RPC 0012 réservée à
 * `service_role` (`soma_ai_refund_quota(p_user_id)`). `rpc()` Supabase ne lève
 * pas sur erreur PostgREST : on inspecte `{ error }`, on journalise
 * `refund_failed` (sans donnée sensible) et on retente une fois.
 */
async function refundQuota(serviceClient: SupabaseClient, userId: string): Promise<void> {
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const { error } = await serviceClient.rpc('soma_ai_refund_quota', {
        p_user_id: userId,
      });
      if (!error) return;
      logEvent({ status: 0, reason: 'refund_failed', attempt });
    } catch {
      logEvent({ status: 0, reason: 'refund_failed', attempt });
    }
  }
}

async function consumeIpQuota(
  serviceClient: SupabaseClient,
  ipHash: string
): Promise<boolean | null> {
  try {
    const { data, error } = await serviceClient.rpc('soma_ai_consume_ip_quota', {
      p_ip_hash: ipHash,
      p_limit: IP_DAILY_LIMIT,
    });
    if (error) return null;
    return parseAllowed(data);
  } catch {
    return null;
  }
}

async function loadHistory(
  serviceClient: SupabaseClient,
  conversationId: string
): Promise<StoredHistoryMessage[]> {
  try {
    const { data, error } = await serviceClient
      .from('ai_messages')
      .select('role, content')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: false })
      .limit(HISTORY_LOAD_LIMIT);
    if (error || !Array.isArray(data)) return [];
    const rows = data as unknown as Array<{ role?: unknown; content?: unknown }>;
    return rows
      .filter(
        (row): row is { role: string; content: string } =>
          (row.role === 'user' || row.role === 'assistant') && typeof row.content === 'string'
      )
      .reverse();
  } catch {
    return [];
  }
}

interface ExistingConversation {
  id: string;
  title: string;
}

async function handleRequest(req: Request): Promise<Response> {
  const startedAt = Date.now();
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (req.method !== 'POST') {
    return errorResponse('invalid_request', 'Méthode non autorisée.', 405);
  }

  const rawBody = await req.text();
  if (rawBody.length === 0) {
    return errorResponse('invalid_request', 'Corps de requête vide.', 400);
  }
  if (new TextEncoder().encode(rawBody).length > MAX_BODY_BYTES) {
    return errorResponse('invalid_request', 'Demande trop volumineuse.', 413);
  }
  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(rawBody);
  } catch {
    return errorResponse('invalid_request', 'JSON invalide.', 400);
  }
  const requestResult = coachRequestSchema.safeParse(parsedBody);
  if (!requestResult.success) {
    return errorResponse('invalid_request', 'Demande invalide.', 400, { issues: [] });
  }
  const request = requestResult.data;

  const supabaseUrl = (Deno.env.get('SUPABASE_URL') ?? '').trim();
  const anonKey = (Deno.env.get('SUPABASE_ANON_KEY') ?? '').trim();
  const serviceKey = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '').trim();
  if (supabaseUrl.length === 0 || anonKey.length === 0 || serviceKey.length === 0) {
    logEvent({ status: 500, reason: 'missing_supabase_env', durationMs: Date.now() - startedAt });
    return errorResponse('server_error', 'Configuration serveur incomplète.', 500);
  }

  const token = extractBearerToken(req);
  if (!token) {
    return errorResponse('unauthorized', 'Connexion au compte requise.', 401);
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const serviceClient = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  let userId: string;
  try {
    const { data, error } = await userClient.auth.getUser(token);
    if (error || !data.user) {
      logEvent({ status: 401, reason: 'invalid_jwt', durationMs: Date.now() - startedAt });
      return errorResponse('unauthorized', 'Session invalide ou expirée.', 401);
    }
    userId = data.user.id;
  } catch {
    logEvent({ status: 401, reason: 'auth_unreachable', durationMs: Date.now() - startedAt });
    return errorResponse('unauthorized', 'Session invalide ou expirée.', 401);
  }

  // Consentement actif sur la version courante (aligné P1.5/P4).
  try {
    const { data, error } = await serviceClient
      .from('consents')
      .select('id')
      .eq('user_id', userId)
      .eq('type', PRIVACY_POLICY_TYPE)
      .eq('version', PRIVACY_POLICY_VERSION)
      .is('revoked_at', null)
      .limit(1)
      .maybeSingle();
    if (error) {
      logEvent({ status: 500, reason: 'consent_lookup_failed', durationMs: Date.now() - startedAt });
      return errorResponse('server_error', 'Vérification du consentement impossible.', 500);
    }
    if (!data) {
      logEvent({ status: 403, reason: 'consent_required', durationMs: Date.now() - startedAt });
      return errorResponse(
        'consent_required',
        'Accepte la politique de confidentialité dans Compte pour utiliser le coach IA.',
        403
      );
    }
  } catch {
    logEvent({ status: 500, reason: 'consent_lookup_failed', durationMs: Date.now() - startedAt });
    return errorResponse('server_error', 'Vérification du consentement impossible.', 500);
  }

  // Conversation existante : propriété vérifiée + historique borné.
  let existing: ExistingConversation | null = null;
  let history: StoredHistoryMessage[] = [];
  if (request.conversationId) {
    try {
      const { data, error } = await serviceClient
        .from('ai_conversations')
        .select('id, title')
        .eq('id', request.conversationId)
        .eq('user_id', userId)
        .is('deleted_at', null)
        .maybeSingle();
      if (error) {
        logEvent({
          status: 500,
          reason: 'conversation_lookup_failed',
          durationMs: Date.now() - startedAt,
        });
        return errorResponse('server_error', 'Conversation indisponible.', 500);
      }
      if (!data) {
        logEvent({
          status: 404,
          reason: 'conversation_not_found',
          durationMs: Date.now() - startedAt,
        });
        return errorResponse(
          'conversation_not_found',
          'Cette conversation a été supprimée ou n’est plus disponible.',
          404
        );
      }
      const row = data as unknown as { id: string; title: string };
      existing = { id: row.id, title: row.title };
      history = await loadHistory(serviceClient, row.id);
    } catch {
      logEvent({
        status: 500,
        reason: 'conversation_lookup_failed',
        durationMs: Date.now() - startedAt,
      });
      return errorResponse('server_error', 'Conversation indisponible.', 500);
    }
  }

  // Limitation de débit par IP (service_role, HMAC-SHA256 salé, limite secondaire).
  const ipSecret = (Deno.env.get('AI_IP_HASH_SECRET') ?? '').trim() || serviceKey;
  const ipHash = await hashIp(extractClientIp(req), ipSecret);
  const ipAllowed = await consumeIpQuota(serviceClient, ipHash);
  if (ipAllowed === null) {
    logEvent({ status: 503, reason: 'ip_quota_unavailable', durationMs: Date.now() - startedAt });
    return errorResponse(
      'provider_unavailable',
      'Le coach IA n’est pas encore activé sur le serveur. Crée ta séance manuellement ou réessaie plus tard.',
      503
    );
  }
  if (!ipAllowed) {
    logEvent({ status: 429, reason: 'ip_rate_limited', durationMs: Date.now() - startedAt });
    return errorResponse(
      'rate_limited',
      `Limite journalière atteinte (${IP_DAILY_LIMIT} requêtes par 24 h). Réessaie demain ou crée ta séance manuellement.`,
      429,
      { retryAfterSec: secondsUntilUtcMidnight() }
    );
  }

  // Quota journalier par compte (auth.uid(), atomique).
  const quotaResult = await callConsumeQuota(userClient);
  if (!quotaResult) {
    logEvent({ status: 503, reason: 'quota_rpc_unavailable', durationMs: Date.now() - startedAt });
    return errorResponse(
      'provider_unavailable',
      'Le coach IA n’est pas encore activé sur le serveur. Crée ta séance manuellement ou réessaie plus tard.',
      503
    );
  }
  if (!quotaResult.allowed) {
    logEvent({ status: 429, reason: 'account_quota_exceeded', durationMs: Date.now() - startedAt });
    return errorResponse(
      'quota_exceeded',
      `Quota quotidien atteint (${quotaResult.quota.limit} messages par jour). Réessaie demain ou crée ta séance manuellement.`,
      429,
      { quota: quotaResult.quota }
    );
  }

  const context: CoachContext | undefined = request.context;
  const catalogIds = (context?.catalog ?? []).map((item) => item.id);
  const providers = loadProviders({
    groqApiKey: Deno.env.get('GROQ_API_KEY'),
    nvidiaApiKey: Deno.env.get('NVIDIA_NIM_API_KEY'),
    groqModel: Deno.env.get('GROQ_MODEL'),
    nvidiaModel: Deno.env.get('NVIDIA_NIM_MODEL'),
  });
  if (providers.length === 0) {
    await refundQuota(serviceClient, userId);
    logEvent({ status: 503, reason: 'no_provider_keys', durationMs: Date.now() - startedAt });
    return errorResponse(
      'provider_unavailable',
      'Le coach IA n’est pas configuré côté serveur. Crée ta séance manuellement ou réessaie plus tard.',
      503
    );
  }

  const providerMessages = buildProviderMessages(history, request, context);
  const reply = await generateCoachReply(
    providers,
    providerMessages,
    catalogIds,
    DEFAULT_PROVIDER_TIMEOUT_MS
  );
  if (!reply.ok) {
    await refundQuota(serviceClient, userId);
    logEvent({
      status: 503,
      reason: 'all_providers_failed',
      provider: null,
      fallback: reply.attempts.length > 1,
      attempts: reply.attempts.length,
      durationMs: Date.now() - startedAt,
    });
    return errorResponse(
      'provider_unavailable',
      'Les fournisseurs du coach IA sont temporairement indisponibles ou saturés. Réessaie plus tard ou crée ta séance manuellement.',
      503
    );
  }

  const proposal: SessionProposal | null = reply.output.proposal;
  let conversation: ConversationRecord;
  let newlyCreatedConversation = false;
  try {
    if (existing) {
      const { data, error } = await serviceClient
        .from('ai_conversations')
        .update({ updated_at: new Date().toISOString() })
        .eq('id', existing.id)
        .eq('user_id', userId)
        .select('id, title, created_at, updated_at')
        .single();
      if (error || !data) throw new Error('conversation_update_failed');
      conversation = parseConversation(data as unknown as DbConversationRow);
    } else {
      const title = conversationTitle(request.message);
      const { data, error } = await serviceClient
        .from('ai_conversations')
        .insert({ user_id: userId, title })
        .select('id, title, created_at, updated_at')
        .single();
      if (error || !data) throw new Error('conversation_insert_failed');
      conversation = parseConversation(data as unknown as DbConversationRow);
      newlyCreatedConversation = true;
    }
  } catch {
    await refundQuota(serviceClient, userId);
    logEvent({ status: 500, reason: 'conversation_persist_failed', durationMs: Date.now() - startedAt });
    return errorResponse('server_error', 'La conversation n’a pas pu être enregistrée.', 500);
  }

  let userMessage: MessageRecord;
  try {
    const { data, error } = await serviceClient
      .from('ai_messages')
      .insert({
        conversation_id: conversation.id,
        user_id: userId,
        role: 'user',
        content: request.message,
        metadata: {},
      })
      .select('id, role, content, metadata, created_at')
      .single();
    if (error || !data) throw new Error('user_message_insert_failed');
    userMessage = parseMessage(data as unknown as DbMessageRow, 'user');
  } catch {
    if (newlyCreatedConversation) {
      await serviceClient.from('ai_conversations').delete().eq('id', conversation.id);
    }
    await refundQuota(serviceClient, userId);
    logEvent({ status: 500, reason: 'message_persist_failed', durationMs: Date.now() - startedAt });
    return errorResponse('server_error', 'Le message n’a pas pu être enregistré.', 500);
  }

  let assistantMessage: MessageRecord;
  try {
    const { data, error } = await serviceClient
      .from('ai_messages')
      .insert({
        conversation_id: conversation.id,
        user_id: userId,
        role: 'assistant',
        content: reply.output.message,
        metadata: {
          proposal,
          ...(reply.output.proposalInvalid ? { proposalInvalid: true } : {}),
        },
      })
      .select('id, role, content, metadata, created_at')
      .single();
    if (error || !data) throw new Error('assistant_message_insert_failed');
    assistantMessage = parseMessage(data as unknown as DbMessageRow, 'assistant');
  } catch {
    await serviceClient.from('ai_messages').delete().eq('id', userMessage.id);
    if (newlyCreatedConversation) {
      await serviceClient.from('ai_conversations').delete().eq('id', conversation.id);
    }
    await refundQuota(serviceClient, userId);
    logEvent({ status: 500, reason: 'assistant_persist_failed', durationMs: Date.now() - startedAt });
    return errorResponse('server_error', 'La réponse n’a pas pu être enregistrée.', 500);
  }

  logEvent({
    status: 200,
    provider: reply.provider,
    fallback: reply.attempts.length > 0,
    hasProposal: proposal !== null,
    durationMs: Date.now() - startedAt,
  });
  return jsonResponse({
    conversation,
    userMessage,
    assistantMessage,
    quota: quotaResult.quota,
    provider: reply.provider,
  });
}

Deno.serve(async (req: Request): Promise<Response> => {
  try {
    return await handleRequest(req);
  } catch {
    logEvent({ status: 500, reason: 'unhandled_error', durationMs: 0 });
    return errorResponse('server_error', 'Erreur interne du coach IA.', 500);
  }
});
