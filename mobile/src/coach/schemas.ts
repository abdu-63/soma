import { z } from 'zod';

import type { CoachSendResponse } from './types';

const quotaSchema = z.object({
  limit: z.number().int().min(1).max(1000),
  used: z.number().int().min(0),
  remaining: z.number().int().min(0),
  date: z.string().min(1),
  resetAt: z.string().min(1).optional(),
});

const conversationSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});

const messageSchema = z.object({
  id: z.string().min(1),
  role: z.enum(['user', 'assistant']),
  content: z.string().min(1),
  createdAt: z.string().min(1),
  metadata: z.unknown().optional(),
});

const sendResponseSchema = z.object({
  conversation: conversationSchema,
  userMessage: messageSchema,
  assistantMessage: messageSchema,
  quota: quotaSchema,
  provider: z.enum(['groq', 'nvidia_nim']),
});

/** Valide strictement la réponse de l'Edge Function `ai-coach`. */
export function parseCoachSendResponse(data: unknown): CoachSendResponse | null {
  const parsed = sendResponseSchema.safeParse(data);
  if (!parsed.success) return null;
  const value = parsed.data;
  return {
    conversation: value.conversation,
    userMessage: {
      ...value.userMessage,
      metadata: value.userMessage.metadata ?? {},
    },
    assistantMessage: {
      ...value.assistantMessage,
      metadata: value.assistantMessage.metadata ?? {},
    },
    quota: {
      limit: value.quota.limit,
      used: value.quota.used,
      remaining: value.quota.remaining,
      date: value.quota.date,
      ...(value.quota.resetAt ? { resetAt: value.quota.resetAt } : {}),
    },
    provider: value.provider,
  };
}

export function parseQuotaFromUnknown(raw: unknown): CoachQuotaFallback | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const parsed = quotaSchema.safeParse(raw);
  if (!parsed.success) return null;
  return {
    limit: parsed.data.limit,
    used: parsed.data.used,
    remaining: parsed.data.remaining,
    date: parsed.data.date,
    ...(parsed.data.resetAt ? { resetAt: parsed.data.resetAt } : {}),
  };
}

type CoachQuotaFallback = Pick<
  CoachSendResponse['quota'],
  'limit' | 'used' | 'remaining' | 'date'
> & {
  resetAt?: string;
};
