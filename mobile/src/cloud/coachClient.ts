import type { SupabaseClient } from '@supabase/supabase-js';

import { supabase } from '@/auth/supabase';
import type {
  CoachConversationRow,
  CoachMessage,
  CoachSendRequest,
  CoachUsageRow,
} from '@/coach/types';

import { normalizeCloudError, type CloudResult, type CloudSessionResult } from './types';

/**
 * Sous-ensemble typé du client Supabase utilisé par le coach IA P5. Le client
 * réel adapte `functions.invoke('ai-coach')` et les lectures RLS
 * (`ai_conversations`, `ai_messages`, `ai_usage`) ; les tests injectent un faux
 * client sans réseau. Aucune clé fournisseur n'est jamais manipulée ici.
 */
export interface CoachCloudClient {
  auth: {
    getSession(): PromiseLike<CloudSessionResult>;
  };
  /** Appelle l'Edge Function `ai-coach` ; les erreurs portent code/statut/quota. */
  invokeCoach(body: CoachSendRequest): Promise<CloudResult<unknown>>;
  listConversations(): Promise<CloudResult<CoachConversationRow[]>>;
  listMessages(conversationId: string): Promise<CloudResult<CoachMessage[]>>;
  deleteConversation(conversationId: string): Promise<CloudResult>;
  /** Supprime toutes les conversations du compte courant (RLS) et retourne le nombre supprimé. */
  deleteAllConversations(): Promise<CloudResult<number>>;
  getTodayUsage(userId: string, date: string): Promise<CloudResult<CoachUsageRow>>;
}

const CONVERSATIONS_PAGE_SIZE = 50;
const CONVERSATIONS_MAX_PAGES = 20;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function statusFromErrorCode(code: string): number | undefined {
  switch (code) {
    case 'unauthorized':
      return 401;
    case 'consent_required':
      return 403;
    case 'conversation_not_found':
      return 404;
    case 'quota_exceeded':
    case 'rate_limited':
      return 429;
    case 'provider_unavailable':
      return 503;
    case 'invalid_request':
      return 400;
    case 'server_error':
      return 500;
    default:
      return undefined;
  }
}

function parseConversationRow(data: unknown): CoachConversationRow | null {
  if (!isRecord(data)) return null;
  const id = asString(data.id);
  const title = asString(data.title);
  const createdAt = asString(data.created_at);
  const updatedAt = asString(data.updated_at);
  if (!id || !title || !createdAt || !updatedAt) return null;
  return { id, title, createdAt, updatedAt };
}

function parseMessageRow(data: unknown): CoachMessage | null {
  if (!isRecord(data)) return null;
  const id = asString(data.id);
  const content = asString(data.content);
  const createdAt = asString(data.created_at);
  const role = data.role;
  if (!id || !content || !createdAt) return null;
  if (role !== 'user' && role !== 'assistant') return null;
  return {
    id,
    role,
    content,
    createdAt,
    metadata: data.metadata ?? {},
  };
}

async function extractFunctionError(error: unknown): Promise<{
  status?: number;
  code?: string;
  message?: string;
  quota?: unknown;
}> {
  if (!isRecord(error)) {
    return { message: typeof error === 'string' ? error : undefined };
  }
  let status = typeof error.status === 'number' ? error.status : undefined;
  let code = typeof error.code === 'string' ? error.code : undefined;
  let message = typeof error.message === 'string' ? error.message : undefined;
  let quota: unknown = undefined;
  const errorName = typeof error.name === 'string' ? error.name : '';
  if (errorName === 'FunctionsFetchError' || errorName === 'FunctionsRelayError') {
    return { status: 0, code: 'network_error', message: message ?? 'Erreur réseau' };
  }
  const context = error.context;
  if (isRecord(context)) {
    if (status === undefined && typeof context.status === 'number') {
      status = context.status;
    }
    if (typeof context.json === 'function') {
      try {
        const payload: unknown = await (context.json as () => Promise<unknown>)();
        if (isRecord(payload)) {
          if (typeof payload.error === 'string') code = payload.error;
          if (typeof payload.message === 'string') message = payload.message;
          if (payload.quota !== undefined) quota = payload.quota;
        }
      } catch {
        // Corps d'erreur illisible : on garde statut/message génériques.
      }
    }
  }
  if (status === undefined && code) status = statusFromErrorCode(code);
  return { status, code, message, quota };
}

/** Adapte le client Supabase authentifié au contrat `CoachCloudClient`. */
export function createSupabaseCoachClient(client: SupabaseClient): CoachCloudClient {
  const run = async <T>(
    operation: () => PromiseLike<{ data: unknown; error: unknown }>,
    pick: (data: unknown) => T | null
  ): Promise<CloudResult<T>> => {
    try {
      const { data, error } = await operation();
      const normalized = normalizeCloudError(error);
      if (normalized) return { data: null, error: normalized };
      return { data: pick(data), error: null };
    } catch (error) {
      const normalized = normalizeCloudError(error);
      return {
        data: null,
        error: {
          ...normalized,
          status: normalized?.status ?? 0,
          code: normalized?.code ?? 'network_error',
          message: normalized?.message ?? 'Erreur réseau',
        },
      };
    }
  };

  return {
    auth: {
      async getSession() {
        try {
          const { data, error } = await client.auth.getSession();
          return {
            data: { session: data.session ?? null },
            error: normalizeCloudError(error),
          };
        } catch (error) {
          return {
            data: { session: null },
            error: normalizeCloudError(error) ?? { status: 0, message: 'Erreur réseau' },
          };
        }
      },
    },

    async invokeCoach(body: CoachSendRequest) {
      try {
        const { data, error } = await client.functions.invoke('ai-coach', { body });
        if (error) {
          const parsed = await extractFunctionError(error);
          const status =
            parsed.status ?? (parsed.code ? statusFromErrorCode(parsed.code) : undefined);
          return {
            data: null,
            error: {
              status,
              code: parsed.code,
              message: parsed.message,
              ...(parsed.quota !== undefined ? { quota: parsed.quota } : {}),
            },
          };
        }
        if (isRecord(data) && typeof data.error === 'string') {
          const code = data.error;
          return {
            data: null,
            error: {
              status: statusFromErrorCode(code),
              code,
              message: typeof data.message === 'string' ? data.message : undefined,
              ...(data.quota !== undefined ? { quota: data.quota } : {}),
            },
          };
        }
        return { data: data ?? null, error: null };
      } catch (error) {
        const normalized = normalizeCloudError(error);
        return {
          data: null,
          error: {
            ...normalized,
            status: 0,
            code: normalized?.code ?? 'network_error',
            message: normalized?.message ?? 'Erreur réseau',
          },
        };
      }
    },

    async listConversations() {
      const all: CoachConversationRow[] = [];
      for (let page = 0; page < CONVERSATIONS_MAX_PAGES; page += 1) {
        const from = page * CONVERSATIONS_PAGE_SIZE;
        const result = await run(
          () =>
            client
              .from('ai_conversations')
              .select('id, title, created_at, updated_at')
              .is('deleted_at', null)
              .order('updated_at', { ascending: false })
              .range(from, from + CONVERSATIONS_PAGE_SIZE - 1),
          (data) =>
            Array.isArray(data)
              ? data
                  .map(parseConversationRow)
                  .filter((row): row is CoachConversationRow => row !== null)
              : []
        );
        if (result.error) return { data: null, error: result.error };
        const rows = result.data ?? [];
        all.push(...rows);
        if (rows.length < CONVERSATIONS_PAGE_SIZE) break;
      }
      return { data: all, error: null };
    },

    listMessages(conversationId) {
      return run(
        () =>
          client
            .from('ai_messages')
            .select('id, role, content, metadata, created_at')
            .eq('conversation_id', conversationId)
            .order('created_at', { ascending: false })
            .limit(100),
        (data) =>
          Array.isArray(data)
            ? data
                .map(parseMessageRow)
                .filter((row): row is CoachMessage => row !== null)
                .reverse()
            : []
      );
    },

    deleteConversation(conversationId) {
      return run(
        () => client.from('ai_conversations').delete().eq('id', conversationId),
        () => null
      );
    },

    async deleteAllConversations() {
      try {
        const session = await client.auth.getSession();
        if (session.error) {
          return {
            data: null,
            error: normalizeCloudError(session.error) ?? {
              status: 0,
              message: 'Session indisponible.',
            },
          };
        }
        const userId = session.data.session?.user?.id;
        if (typeof userId !== 'string' || userId.length === 0) {
          return {
            data: null,
            error: { status: 401, code: 'unauthorized', message: 'Session requise.' },
          };
        }
        const { data, error } = await client
          .from('ai_conversations')
          .delete()
          .eq('user_id', userId)
          .select('id');
        const normalized = normalizeCloudError(error);
        if (normalized) return { data: null, error: normalized };
        return { data: Array.isArray(data) ? data.length : 0, error: null };
      } catch (error) {
        const normalized = normalizeCloudError(error);
        return {
          data: null,
          error: {
            ...normalized,
            status: normalized?.status ?? 0,
            code: normalized?.code ?? 'network_error',
            message: normalized?.message ?? 'Erreur réseau',
          },
        };
      }
    },

    getTodayUsage(userId, date) {
      return run(
        () =>
          client
            .from('ai_usage')
            .select('message_count')
            .eq('user_id', userId)
            .eq('usage_date', date)
            .maybeSingle(),
        (data) => {
          if (!isRecord(data)) return { used: 0 };
          const count = data.message_count;
          return {
            used: typeof count === 'number' && Number.isInteger(count) && count >= 0 ? count : 0,
          };
        }
      );
    },
  };
}

/** Client coach par défaut de l'app, ou `null` si Supabase n'est pas configuré. */
export const defaultCoachCloudClient: CoachCloudClient | null = supabase
  ? createSupabaseCoachClient(supabase)
  : null;
