/** Plafond quotidien par compte (aligné sur l'Edge Function et la RPC 0011). */
export const COACH_DAILY_MESSAGE_LIMIT = 20;
/** Longueur maximale d'un message côté app (le serveur accepte jusqu'à 2000). */
export const COACH_MAX_MESSAGE_LENGTH = 1500;

export const COACH_CONTEXT_LIMITS = {
  activeProgramName: 80,
  programsSummary: 1600,
  historySummary: 900,
  catalogEntries: 48,
  catalogName: 60,
  catalogMuscles: 100,
  recentHistoryEntries: 5,
  otherPrograms: 8,
} as const;

export interface CoachCatalogEntry {
  id: string;
  name: string;
  muscles: string;
}

/** Contexte borné transmis à l'Edge Function (jamais l'e-mail ni l'identifiant). */
export interface CoachContext {
  activeProgramName: string | null;
  programsSummary: string;
  historySummary: string;
  catalog: CoachCatalogEntry[];
}

export interface CoachSendRequest {
  conversationId: string | null;
  message: string;
  context: CoachContext;
}

export type CoachProviderName = 'groq' | 'nvidia_nim';

export type CoachErrorKind =
  | 'unconfigured'
  | 'auth'
  | 'consent_required'
  | 'conversation_not_found'
  | 'quota_exceeded'
  | 'rate_limited'
  | 'provider_unavailable'
  | 'invalid_request'
  | 'network'
  | 'server';

export interface CoachQuota {
  limit: number;
  used: number;
  remaining: number;
  date: string;
  resetAt?: string;
}

export interface CoachConversation {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface CoachMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  metadata: unknown;
}

export interface CoachSendResponse {
  conversation: CoachConversation;
  userMessage: CoachMessage;
  assistantMessage: CoachMessage;
  quota: CoachQuota;
  provider: CoachProviderName;
}

export interface CoachFailure {
  ok: false;
  kind: CoachErrorKind;
  error: string;
  canCreateManually: boolean;
  quota?: CoachQuota;
}

export type CoachSendResult = { ok: true; response: CoachSendResponse } | CoachFailure;

export type CoachAccessState =
  'loading' | 'unconfigured' | 'signed_out' | 'consent_required' | 'ready';

export interface CoachConversationRow {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface CoachUsageRow {
  used: number;
}
