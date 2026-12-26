import { defaultCoachCloudClient, type CoachCloudClient } from '@/cloud/coachClient';
import type { CloudErrorLike, CloudResult } from '@/cloud/types';
import { hasValidConsent } from '@/legal/consentStore';
import { asyncStorageAdapter, type StorageAdapter } from '@/storage/adapter';

import { boundCoachContext } from './context';
import { parseCoachSendResponse, parseQuotaFromUnknown } from './schemas';
import {
  COACH_DAILY_MESSAGE_LIMIT,
  COACH_MAX_MESSAGE_LENGTH,
  type CoachAccessState,
  type CoachConversation,
  type CoachConversationRow,
  type CoachErrorKind,
  type CoachFailure,
  type CoachMessage,
  type CoachQuota,
  type CoachSendRequest,
  type CoachSendResult,
} from './types';

export const COACH_ERRORS = {
  unconfigured: 'Le coach IA n’est pas configuré sur cet appareil.',
  sessionMissing: 'Connecte-toi à ton compte pour utiliser le coach IA.',
  auth: 'Ta session a expiré. Reconnecte-toi à ton compte pour utiliser le coach IA.',
  consentRequired: 'Accepte la politique de confidentialité dans Compte pour utiliser le coach IA.',
  quotaExceeded: `Quota quotidien atteint (${COACH_DAILY_MESSAGE_LIMIT} messages par jour). Réessaie demain ou crée ta séance manuellement.`,
  rateLimited:
    'Limite journalière de requêtes atteinte (60 requêtes par 24 h). Réessaie demain ou crée ta séance manuellement.',
  conversationNotFound:
    'Cette conversation a été supprimée ou n’est plus disponible. Ton message est conservé : envoie-le pour démarrer une nouvelle conversation.',
  providerUnavailable:
    'Le coach IA est momentanément indisponible (fournisseurs gratuits saturés). Réessaie plus tard ou crée ta séance manuellement.',
  invalidRequest: 'Demande invalide. Vérifie ton message et réessaie.',
  messageRequired: 'Écris un message avant de l’envoyer au coach.',
  messageTooLong: `Ton message ne doit pas dépasser ${COACH_MAX_MESSAGE_LENGTH} caractères.`,
  network: 'Impossible de joindre le coach IA. Vérifie ta connexion internet et réessaie.',
  server: 'Le coach IA a rencontré une erreur. Réessaie dans un instant.',
  historyLoad: 'L’historique des conversations n’a pas pu être chargé.',
  messagesLoad: 'Cette conversation n’a pas pu être chargée.',
  deleteFailed: 'La suppression de la conversation a échoué. Réessaie dans un instant.',
} as const;

export interface CoachServiceOptions {
  storage?: StorageAdapter;
  now?: () => number;
}

export type CoachSendOutcome = CoachSendResult;

export type CoachListOutcome =
  { ok: true; conversations: CoachConversationRow[] } | { ok: false; error: string };

export type CoachMessagesOutcome =
  { ok: true; messages: CoachMessage[] } | { ok: false; error: string };

export type CoachDeleteOutcome = { ok: true } | { ok: false; error: string };

export function todayUtcDate(nowMs: number = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

function failure(
  kind: CoachErrorKind,
  error: string,
  canCreateManually: boolean,
  quota?: CoachQuota
): CoachFailure {
  return quota
    ? { ok: false, kind, error, canCreateManually, quota }
    : { ok: false, kind, error, canCreateManually };
}

function quotaFallback(nowMs: number): CoachQuota {
  return {
    limit: COACH_DAILY_MESSAGE_LIMIT,
    used: COACH_DAILY_MESSAGE_LIMIT,
    remaining: 0,
    date: todayUtcDate(nowMs),
  };
}

/**
 * Traduit une erreur de l'Edge Function / du réseau en résultat typé avec
 * message français clair et drapeau de repli vers la création manuelle.
 */
export function mapCoachError(error: unknown, nowMs: number = Date.now()): CoachFailure {
  const parsed: CloudErrorLike =
    typeof error === 'object' && error !== null
      ? (error as CloudErrorLike)
      : { message: typeof error === 'string' ? error : undefined };
  const code = (parsed.code ?? '').toLowerCase();
  const name = (parsed.name ?? '').toLowerCase();
  const message = (parsed.message ?? '').toLowerCase();
  const status = parsed.status;

  if (code === 'consent_required') {
    return failure('consent_required', COACH_ERRORS.consentRequired, false);
  }
  if (code === 'quota_exceeded' || (status === 429 && /quota/.test(message))) {
    const quota = parseQuotaFromUnknown(parsed.quota) ?? quotaFallback(nowMs);
    return failure('quota_exceeded', COACH_ERRORS.quotaExceeded, true, quota);
  }
  if (code === 'rate_limited') {
    return failure('rate_limited', COACH_ERRORS.rateLimited, true);
  }
  if (code === 'conversation_not_found') {
    return failure('conversation_not_found', COACH_ERRORS.conversationNotFound, false);
  }
  if (
    code === 'provider_unavailable' ||
    status === 404 ||
    status === 502 ||
    status === 503 ||
    status === 504
  ) {
    return failure('provider_unavailable', COACH_ERRORS.providerUnavailable, true);
  }
  if (
    code === 'unauthorized' ||
    status === 401 ||
    /jwt|not authorized|session.*expir|session.*invalid/.test(message)
  ) {
    return failure('auth', COACH_ERRORS.auth, false);
  }
  if (code === 'invalid_request' || status === 400 || status === 405 || status === 413) {
    return failure('invalid_request', COACH_ERRORS.invalidRequest, false);
  }
  if (
    status === 0 ||
    code.includes('fetch') ||
    code.includes('network') ||
    name.includes('fetch') ||
    name.includes('retryable') ||
    /network|fetch|load failed|timeout|timed out|offline|aborted/.test(message)
  ) {
    return failure('network', COACH_ERRORS.network, false);
  }
  return failure('server', COACH_ERRORS.server, false);
}

/**
 * Façade injectable du coach IA : porte compte + consentement local, quotas,
 * envoi via Edge Function, historique (lecture RLS) et suppression. Aucun accès
 * réseau direct hors du client injecté (mockable en test).
 */
export class CoachService {
  private readonly client: CoachCloudClient | null;
  private readonly storage: StorageAdapter;
  private readonly now: () => number;

  constructor(
    client: CoachCloudClient | null = defaultCoachCloudClient,
    options: CoachServiceOptions = {}
  ) {
    this.client = client;
    this.storage = options.storage ?? asyncStorageAdapter;
    this.now = options.now ?? Date.now;
  }

  isConfigured(): boolean {
    return this.client !== null;
  }

  async getCurrentUserId(): Promise<string | null> {
    if (!this.client) return null;
    try {
      const { data, error } = await this.client.auth.getSession();
      if (error) return null;
      const id = data.session?.user?.id;
      return typeof id === 'string' && id.length > 0 ? id : null;
    } catch {
      return null;
    }
  }

  /**
   * Porte d'accès : compte Supabase requis + consentement `privacy_policy`
   * courant actif (preuve locale, le serveur revérifie dans tous les cas).
   */
  async getAccessState(): Promise<CoachAccessState> {
    if (!this.client) return 'unconfigured';
    const userId = await this.getCurrentUserId();
    if (!userId) return 'signed_out';
    const consented = await hasValidConsent(userId, this.storage);
    return consented ? 'ready' : 'consent_required';
  }

  /** Date UTC courante du service (utile pour détecter un changement de jour). */
  getTodayDate(): string {
    return todayUtcDate(this.now());
  }

  async loadTodayQuota(): Promise<CoachQuota | null> {
    if (!this.client) return null;
    const userId = await this.getCurrentUserId();
    if (!userId) return null;
    const date = this.getTodayDate();
    const result = await this.client.getTodayUsage(userId, date);
    if (result.error) return null;
    const used = result.data?.used ?? 0;
    const boundedUsed = Math.min(Math.max(0, used), COACH_DAILY_MESSAGE_LIMIT);
    return {
      limit: COACH_DAILY_MESSAGE_LIMIT,
      used: boundedUsed,
      remaining: COACH_DAILY_MESSAGE_LIMIT - boundedUsed,
      date,
    };
  }

  async loadConversations(): Promise<CoachListOutcome> {
    if (!this.client) return { ok: false, error: COACH_ERRORS.unconfigured };
    try {
      const result = await this.client.listConversations();
      if (result.error) {
        return { ok: false, error: this.mapHistoryError(result.error, COACH_ERRORS.historyLoad) };
      }
      return { ok: true, conversations: result.data ?? [] };
    } catch {
      return { ok: false, error: COACH_ERRORS.historyLoad };
    }
  }

  async loadMessages(conversationId: string): Promise<CoachMessagesOutcome> {
    if (!this.client) return { ok: false, error: COACH_ERRORS.unconfigured };
    try {
      const result = await this.client.listMessages(conversationId);
      if (result.error) {
        return { ok: false, error: this.mapHistoryError(result.error, COACH_ERRORS.messagesLoad) };
      }
      return { ok: true, messages: result.data ?? [] };
    } catch {
      return { ok: false, error: COACH_ERRORS.messagesLoad };
    }
  }

  async sendMessage(input: {
    conversationId: string | null;
    message: string;
    context: CoachSendRequest['context'];
  }): Promise<CoachSendOutcome> {
    const message = input.message.trim();
    if (message.length === 0) {
      return failure('invalid_request', COACH_ERRORS.messageRequired, false);
    }
    if (message.length > COACH_MAX_MESSAGE_LENGTH) {
      return failure('invalid_request', COACH_ERRORS.messageTooLong, false);
    }
    if (!this.client) {
      return failure('unconfigured', COACH_ERRORS.unconfigured, false);
    }
    const activeClient = this.client;
    const payload: CoachSendRequest = {
      conversationId: input.conversationId,
      message,
      context: boundCoachContext(input.context),
    };
    let result: CloudResult<unknown>;
    try {
      result = await activeClient.invokeCoach(payload);
    } catch (error) {
      return mapCoachError(error, this.now());
    }
    if (result.error) return mapCoachError(result.error, this.now());
    const response = parseCoachSendResponse(result.data);
    if (!response) {
      return failure('server', COACH_ERRORS.server, false);
    }
    return { ok: true, response };
  }

  async deleteConversation(conversationId: string): Promise<CoachDeleteOutcome> {
    if (!this.client) return { ok: false, error: COACH_ERRORS.unconfigured };
    try {
      const result = await this.client.deleteConversation(conversationId);
      if (result.error) return { ok: false, error: this.mapDeleteError(result.error) };
      return { ok: true };
    } catch {
      return { ok: false, error: COACH_ERRORS.deleteFailed };
    }
  }

  async clearHistory(): Promise<{ ok: true; deleted: number } | { ok: false; error: string }> {
    if (!this.client) return { ok: false, error: COACH_ERRORS.unconfigured };
    try {
      const result = await this.client.deleteAllConversations();
      if (result.error) return { ok: false, error: this.mapDeleteError(result.error) };
      return { ok: true, deleted: result.data ?? 0 };
    } catch {
      return { ok: false, error: COACH_ERRORS.deleteFailed };
    }
  }

  private mapHistoryError(error: CloudErrorLike, fallback: string): string {
    const status = error.status;
    const code = (error.code ?? '').toLowerCase();
    if (status === 401 || code === 'unauthorized' || code === '42501') {
      return COACH_ERRORS.auth;
    }
    if (
      status === 0 ||
      code.includes('fetch') ||
      /network|fetch|load failed|timeout|offline/.test((error.message ?? '').toLowerCase())
    ) {
      return COACH_ERRORS.network;
    }
    return fallback;
  }

  private mapDeleteError(error: CloudErrorLike): string {
    const status = error.status;
    const code = (error.code ?? '').toLowerCase();
    if (status === 401 || code === 'unauthorized' || code === '42501') {
      return COACH_ERRORS.auth;
    }
    if (
      status === 0 ||
      code.includes('fetch') ||
      /network|fetch|load failed|timeout|offline/.test((error.message ?? '').toLowerCase())
    ) {
      return COACH_ERRORS.network;
    }
    return COACH_ERRORS.deleteFailed;
  }
}

export type { CoachConversation };
