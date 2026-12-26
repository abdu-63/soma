/* eslint-env jest */
import type { Session } from '@supabase/supabase-js';

import type { CoachCloudClient } from '@/cloud/coachClient';
import type { CloudResult, CloudSessionResult } from '@/cloud/types';
import type {
  CoachConversation,
  CoachConversationRow,
  CoachMessage,
  CoachSendRequest,
  CoachSendResponse,
  CoachUsageRow,
} from '@/coach/types';

export interface FakeCoachState {
  userId: string | null;
  conversations: CoachConversationRow[];
  messages: Record<string, CoachMessage[]>;
  used: number;
}

export interface FakeCoachCloudOptions {
  signedIn?: boolean;
  userId?: string;
  used?: number;
  conversations?: CoachConversationRow[];
  messages?: Record<string, CoachMessage[]>;
}

export function makeCoachConversation(
  overrides: Partial<CoachConversation> = {}
): CoachConversation {
  return {
    id: 'conv-1',
    title: 'Conseil squat',
    createdAt: '2026-12-26T10:00:00.000Z',
    updatedAt: '2026-12-26T10:05:00.000Z',
    ...overrides,
  };
}

export function makeCoachMessage(overrides: Partial<CoachMessage> = {}): CoachMessage {
  return {
    id: 'msg-1',
    role: 'assistant',
    content: 'Échauffe-toi puis fais 3 séries de 8 à 12 répétitions.',
    createdAt: '2026-12-26T10:05:00.000Z',
    metadata: {},
    ...overrides,
  };
}

export function makeCoachSendResponse(
  overrides: {
    conversation?: Partial<CoachConversation>;
    userMessage?: Partial<CoachMessage>;
    assistantMessage?: Partial<CoachMessage>;
    quota?: Partial<CoachSendResponse['quota']>;
    provider?: CoachSendResponse['provider'];
  } = {}
): CoachSendResponse {
  const conversation = makeCoachConversation(overrides.conversation);
  return {
    conversation,
    userMessage: makeCoachMessage({
      id: 'msg-user-1',
      role: 'user',
      content: 'Donne-moi une séance jambes.',
      createdAt: '2026-12-26T10:04:00.000Z',
      ...overrides.userMessage,
    }),
    assistantMessage: makeCoachMessage({
      id: 'msg-assistant-1',
      metadata: {},
      ...overrides.assistantMessage,
    }),
    quota: {
      limit: 20,
      used: 6,
      remaining: 14,
      date: '2026-12-26',
      ...overrides.quota,
    },
    provider: overrides.provider ?? 'groq',
  };
}

/** Client coach en mémoire, sans réseau, avec espions Jest sur chaque opération. */
export function createFakeCoachCloud(options: FakeCoachCloudOptions = {}) {
  const signedIn = options.signedIn ?? true;
  const state: FakeCoachState = {
    userId: signedIn ? (options.userId ?? 'user-1') : null,
    conversations: [...(options.conversations ?? [])],
    messages: { ...(options.messages ?? {}) },
    used: options.used ?? 0,
  };

  const getSession = jest.fn(async (): Promise<CloudSessionResult> => {
    const session =
      state.userId !== null
        ? ({ user: { id: state.userId, email: 'alice@example.fr' } } as unknown as Session)
        : null;
    return { data: { session }, error: null };
  });

  let nextResponse: () => CloudResult<unknown> = () => ({ data: null, error: null });

  const invokeCoach = jest.fn(async (_body: CoachSendRequest): Promise<CloudResult<unknown>> =>
    nextResponse()
  );

  const listConversations = jest.fn(async (): Promise<CloudResult<CoachConversationRow[]>> => ({
    data: [...state.conversations],
    error: null,
  }));

  const listMessages = jest.fn(
    async (conversationId: string): Promise<CloudResult<CoachMessage[]>> => ({
      data: [...(state.messages[conversationId] ?? [])],
      error: null,
    })
  );

  const deleteConversation = jest.fn(async (conversationId: string): Promise<CloudResult> => {
    state.conversations = state.conversations.filter((item) => item.id !== conversationId);
    delete state.messages[conversationId];
    return { data: null, error: null };
  });

  const deleteAllConversations = jest.fn(async (): Promise<CloudResult<number>> => {
    const deleted = state.conversations.length;
    state.conversations = [];
    state.messages = {};
    return { data: deleted, error: null };
  });

  const getTodayUsage = jest.fn(
    async (_userId: string, _date: string): Promise<CloudResult<CoachUsageRow>> => ({
      data: { used: state.used },
      error: null,
    })
  );

  const client: CoachCloudClient = {
    auth: { getSession },
    invokeCoach,
    listConversations,
    listMessages,
    deleteConversation,
    deleteAllConversations,
    getTodayUsage,
  };

  return {
    client,
    state,
    getSession,
    invokeCoach,
    listConversations,
    listMessages,
    deleteConversation,
    deleteAllConversations,
    getTodayUsage,
    /** Définit la réponse (ou l'erreur) renvoyée par le prochain `invokeCoach`. */
    setInvokeResult(result: CloudResult<unknown>) {
      nextResponse = () => result;
    },
    respondWith(response: CoachSendResponse) {
      nextResponse = () => ({ data: response, error: null });
    },
    failWith(error: NonNullable<CloudResult['error']>) {
      nextResponse = () => ({ data: null, error });
    },
  };
}
