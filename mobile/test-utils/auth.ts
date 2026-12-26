/* eslint-env jest */
import type { AuthChangeEvent, Session } from '@supabase/supabase-js';

import type { AuthClient } from '@/auth';

export type FakeAuthError = {
  status?: number;
  code?: string;
  name?: string;
  message?: string;
} | null;

type AuthChangeCallback = Parameters<AuthClient['auth']['onAuthStateChange']>[0];

export function makeSession(email: string): Session {
  return {
    access_token: 'test-access-token',
    refresh_token: 'test-refresh-token',
    expires_in: 3600,
    token_type: 'bearer',
    user: { id: 'user-1', email },
  } as unknown as Session;
}

/** Client Supabase Auth factice : aucun appel réseau, appels espionnables. */
export function createFakeAuthClient(initialSession: Session | null = null) {
  let authCallback: AuthChangeCallback | null = null;
  const unsubscribe = jest.fn();

  const getSession = jest.fn(
    async (): Promise<{ data: { session: Session | null }; error: FakeAuthError }> => ({
      data: { session: initialSession },
      error: null,
    })
  );

  const onAuthStateChange = jest.fn((callback: AuthChangeCallback) => {
    authCallback = callback;
    return { data: { subscription: { unsubscribe } } };
  });

  const signInWithOtp = jest.fn(
    async (_credentials: {
      email: string;
      options?: { shouldCreateUser?: boolean; emailRedirectTo?: string };
    }): Promise<{ data: { user: null; session: null }; error: FakeAuthError }> => ({
      data: { user: null, session: null },
      error: null,
    })
  );

  const verifyOtp = jest.fn(
    async (_params: {
      email: string;
      token: string;
      type: 'email';
    }): Promise<{
      data: { user: Session['user'] | null; session: Session | null };
      error: FakeAuthError;
    }> => ({
      data: { user: null, session: null },
      error: null,
    })
  );

  const signOut = jest.fn(
    async (_options?: {
      scope?: 'global' | 'local' | 'others';
    }): Promise<{ error: FakeAuthError }> => ({ error: null })
  );

  const client = {
    auth: { getSession, onAuthStateChange, signInWithOtp, verifyOtp, signOut },
  } as unknown as AuthClient;

  return {
    client,
    getSession,
    onAuthStateChange,
    signInWithOtp,
    verifyOtp,
    signOut,
    unsubscribe,
    emit: (event: AuthChangeEvent, session: Session | null) => {
      authCallback?.(event, session);
    },
    triggerSession: (session: Session | null) => {
      getSession.mockResolvedValue({ data: { session }, error: null });
    },
  };
}
