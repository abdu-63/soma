import type { Session, SupabaseClient } from '@supabase/supabase-js';

import { supabase } from './supabase';

export type AuthStatus = 'loading' | 'unconfigured' | 'signedOut' | 'signedIn';

export interface AuthState {
  status: AuthStatus;
  email: string | null;
}

export type AuthActionResult = { ok: true } | { ok: false; error: string; retryAfterSec?: number };

export type AuthErrorContext = 'send' | 'verify';

/** Sous-ensemble de Supabase Auth utilisé par le service (mockable en test). */
export interface AuthClient {
  auth: Pick<
    SupabaseClient['auth'],
    'getSession' | 'onAuthStateChange' | 'signInWithOtp' | 'verifyOtp' | 'signOut'
  >;
}

interface AuthErrorLike {
  status?: number;
  code?: string;
  name?: string;
  message?: string;
}

interface AuthErrorDetails {
  error: string;
  retryAfterSec?: number;
}

export const AUTH_ERRORS = {
  invalidEmail: 'Adresse e-mail invalide.',
  invalidCode: 'Le code doit contenir 6 chiffres.',
  otpInvalid: 'Code incorrect ou expiré. Demande un nouveau code.',
  rateLimitSend: 'Trop de demandes de code. Patiente quelques minutes avant de réessayer.',
  rateLimitVerify: 'Trop de tentatives. Patiente quelques minutes avant de réessayer.',
  network: 'Impossible de joindre le serveur. Vérifie ta connexion internet et réessaie.',
  unconfigured: 'La connexion au compte n’est pas configurée sur cet appareil.',
  unavailable: 'La connexion par code est momentanément indisponible. Réessaie plus tard.',
  sessionMissing: 'Connexion impossible : session introuvable. Réessaie.',
  signOutFailed: 'Déconnexion impossible. Vérifie ta connexion internet et réessaie.',
  generic: 'Une erreur est survenue. Réessaie dans un instant.',
} as const;

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function isValidCode(value: string): boolean {
  return /^\d{6}$/.test(value);
}

function toErrorLike(error: unknown): AuthErrorLike {
  if (typeof error === 'object' && error !== null) {
    const record = error as Record<string, unknown>;
    return {
      status: typeof record.status === 'number' ? record.status : undefined,
      code: typeof record.code === 'string' ? record.code : undefined,
      name: typeof record.name === 'string' ? record.name : undefined,
      message: typeof record.message === 'string' ? record.message : undefined,
    };
  }
  return { message: typeof error === 'string' ? error : undefined };
}

function classifyAuthError(error: unknown, context: AuthErrorContext): AuthErrorDetails {
  const parsed = toErrorLike(error);
  const code = (parsed.code ?? '').toLowerCase();
  const name = (parsed.name ?? '').toLowerCase();
  const message = (parsed.message ?? '').toLowerCase();
  const status = parsed.status ?? 0;

  const isNetwork =
    parsed.status === 0 ||
    name.includes('retryable') ||
    /network|fetch|load failed|timeout|timed out|offline/.test(message);
  if (isNetwork) return { error: AUTH_ERRORS.network };

  const isDisabled =
    code.endsWith('_disabled') ||
    code === 'disabled' ||
    code.includes('not_authorized') ||
    status === 422;
  if (isDisabled) return { error: AUTH_ERRORS.unavailable };

  const isRateLimit =
    status === 429 ||
    code.includes('rate_limit') ||
    code.includes('too_many') ||
    /rate limit|too many requests|security purposes/.test(message);
  if (isRateLimit) {
    const wait = /after (\d+) seconds?/.exec(message);
    const parsedWait = wait ? Number.parseInt(wait[1] ?? '', 10) : Number.NaN;
    const retryAfterSec = Number.isInteger(parsedWait) && parsedWait > 0 ? parsedWait : 60;
    if (Number.isInteger(parsedWait) && parsedWait > 0) {
      const prefix = context === 'verify' ? 'Trop de tentatives.' : 'Trop de demandes de code.';
      return { error: `${prefix} Réessaie dans ${retryAfterSec} s.`, retryAfterSec };
    }
    return {
      error: context === 'verify' ? AUTH_ERRORS.rateLimitVerify : AUTH_ERRORS.rateLimitSend,
      retryAfterSec,
    };
  }

  const isOtpError =
    code.includes('otp') ||
    code.includes('token') ||
    /invalid.*(code|token|otp)|incorrect|expired/.test(message) ||
    (context === 'verify' && (status === 400 || status === 401 || status === 403));
  if (isOtpError) return { error: AUTH_ERRORS.otpInvalid };

  const isEmailError =
    code.includes('email') ||
    /email.*invalid|invalid.*email|unable to validate email/.test(message);
  if (isEmailError) return { error: AUTH_ERRORS.invalidEmail };

  return { error: AUTH_ERRORS.generic };
}

/** Traduit une erreur Supabase Auth en message français non technique. */
export function mapAuthError(error: unknown, context: AuthErrorContext): string {
  return classifyAuthError(error, context).error;
}

function failureFromError(error: unknown, context: AuthErrorContext): AuthActionResult {
  const details = classifyAuthError(error, context);
  if (details.retryAfterSec !== undefined) {
    return { ok: false, error: details.error, retryAfterSec: details.retryAfterSec };
  }
  return { ok: false, error: details.error };
}

export function authStatusLabel(state: AuthState): string {
  switch (state.status) {
    case 'loading':
      return 'Chargement…';
    case 'unconfigured':
      return 'Non configuré';
    case 'signedOut':
      return 'Non connecté';
    case 'signedIn':
      return state.email ? `Connecté · ${state.email}` : 'Connecté';
  }
}

type AuthListener = () => void;

function sameState(a: AuthState, b: AuthState): boolean {
  return a.status === b.status && a.email === b.email;
}

/**
 * Magasin observable de l'état d'authentification. La session Supabase vit
 * dans SecureStore et ne touche jamais aux données locales (`stateStore`).
 */
export class AuthService {
  private state: AuthState;
  private readonly listeners = new Set<AuthListener>();
  private readonly client: AuthClient | null;
  private initPromise: Promise<AuthState> | null = null;
  private unsubscribeAuth: (() => void) | null = null;
  private active = false;
  private generation = 0;

  constructor(client: AuthClient | null) {
    this.client = client;
    this.state = client
      ? { status: 'loading', email: null }
      : { status: 'unconfigured', email: null };
  }

  getState = (): AuthState => this.state;

  subscribe = (listener: AuthListener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private setState(next: AuthState): void {
    if (sameState(this.state, next)) return;
    this.state = next;
    this.listeners.forEach((listener) => listener());
  }

  private applySession(session: Session | null): void {
    if (session?.user) {
      const email = session.user.email ? normalizeEmail(session.user.email) : null;
      this.setState({ status: 'signedIn', email });
      return;
    }
    this.setState({ status: 'signedOut', email: null });
  }

  /**
   * Charge la session existante puis écoute les changements Supabase.
   * Deux appels concurrents partagent la même initialisation ; en cas d'échec
   * d'enregistrement de l'écouteur, un nouvel essai est permis.
   */
  async init(): Promise<AuthState> {
    if (!this.client) {
      this.setState({ status: 'unconfigured', email: null });
      return this.state;
    }
    if (this.initPromise) return this.initPromise;

    const client = this.client;
    this.active = true;
    const generation = ++this.generation;
    let eventApplied = false;
    let unsubscribe: () => void;
    try {
      const { data: listener } = client.auth.onAuthStateChange((event, session) => {
        if (!this.active || generation !== this.generation) return;
        if (
          event === 'INITIAL_SESSION' ||
          event === 'SIGNED_IN' ||
          event === 'SIGNED_OUT' ||
          event === 'TOKEN_REFRESHED' ||
          event === 'USER_UPDATED'
        ) {
          eventApplied = true;
          this.applySession(session ?? null);
        }
      });
      unsubscribe = () => {
        listener.subscription.unsubscribe();
      };
    } catch {
      this.active = false;
      this.initPromise = null;
      if (this.state.status === 'loading') {
        this.setState({ status: 'signedOut', email: null });
      }
      return this.state;
    }

    this.unsubscribeAuth = unsubscribe;
    this.initPromise = this.loadSession(client, generation, () => eventApplied);
    return this.initPromise;
  }

  private async loadSession(
    client: AuthClient,
    generation: number,
    hasEventApplied: () => boolean
  ): Promise<AuthState> {
    try {
      const { data } = await client.auth.getSession();
      if (!this.active || generation !== this.generation) return this.state;
      if (!hasEventApplied()) {
        this.applySession(data.session ?? null);
      }
    } catch {
      if (this.active && generation === this.generation && this.state.status === 'loading') {
        this.setState({ status: 'signedOut', email: null });
      }
    }
    return this.state;
  }

  /** Arrête l'écoute des changements d'authentification (démontage racine). */
  dispose(): void {
    this.active = false;
    this.generation += 1;
    this.unsubscribeAuth?.();
    this.unsubscribeAuth = null;
    this.initPromise = null;
  }

  async requestEmailCode(rawEmail: string): Promise<AuthActionResult> {
    const email = normalizeEmail(rawEmail);
    if (!isValidEmail(email)) {
      return { ok: false, error: AUTH_ERRORS.invalidEmail };
    }
    const client = this.client;
    if (!client) {
      return { ok: false, error: AUTH_ERRORS.unconfigured };
    }
    try {
      const { error } = await client.auth.signInWithOtp({
        email,
        options: { shouldCreateUser: true, emailRedirectTo: undefined },
      });
      if (error) return failureFromError(error, 'send');
      return { ok: true };
    } catch (error) {
      return failureFromError(error, 'send');
    }
  }

  async verifyEmailCode(rawEmail: string, rawCode: string): Promise<AuthActionResult> {
    const email = normalizeEmail(rawEmail);
    if (!isValidEmail(email)) {
      return { ok: false, error: AUTH_ERRORS.invalidEmail };
    }
    const token = rawCode.trim();
    if (!isValidCode(token)) {
      return { ok: false, error: AUTH_ERRORS.invalidCode };
    }
    const client = this.client;
    if (!client) {
      return { ok: false, error: AUTH_ERRORS.unconfigured };
    }
    try {
      const { data, error } = await client.auth.verifyOtp({ email, token, type: 'email' });
      if (error) return failureFromError(error, 'verify');
      let session = data.session ?? null;
      if (!session) {
        const latest = await client.auth.getSession();
        session = latest.data.session ?? null;
      }
      if (!session) {
        this.applySession(null);
        return { ok: false, error: AUTH_ERRORS.sessionMissing };
      }
      this.applySession(session);
      return { ok: true };
    } catch (error) {
      return failureFromError(error, 'verify');
    }
  }

  /**
   * Purge uniquement la session locale (sans révocation réseau globale) puis
   * force l'état déconnecté. Utilisé après une suppression de compte validée
   * côté serveur pour garantir que l'appareil ne garde aucune session.
   */
  async clearLocalSession(): Promise<void> {
    const client = this.client;
    if (client) {
      try {
        await client.auth.signOut({ scope: 'local' });
      } catch {
        // La session locale sera tout de même considérée comme effacée.
      }
    }
    this.applySession(null);
  }

  async signOut(): Promise<AuthActionResult> {
    const client = this.client;
    if (!client) {
      return { ok: true };
    }
    let globalSucceeded = false;
    try {
      const { error } = await client.auth.signOut();
      globalSucceeded = !error;
    } catch {
      globalSucceeded = false;
    }
    if (globalSucceeded) {
      this.applySession(null);
      return { ok: true };
    }
    try {
      const { error } = await client.auth.signOut({ scope: 'local' });
      if (error) {
        return { ok: false, error: AUTH_ERRORS.signOutFailed };
      }
    } catch {
      return { ok: false, error: AUTH_ERRORS.signOutFailed };
    }
    this.applySession(null);
    return { ok: true };
  }
}

/** Instance partagée par l'app (client Supabase réel ou `null` si non configuré). */
export const authService = new AuthService(supabase);
