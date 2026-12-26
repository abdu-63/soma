import { AUTH_ERRORS, AuthService, mapAuthError } from '@/auth';

import { createFakeAuthClient, makeSession } from '../../test-utils/auth';

describe('AuthService', () => {
  it('reste non configuré sans client Supabase, sans crash', async () => {
    const service = new AuthService(null);
    expect(service.getState()).toEqual({ status: 'unconfigured', email: null });

    await expect(service.init()).resolves.toEqual({ status: 'unconfigured', email: null });
    await expect(service.requestEmailCode('alice@example.fr')).resolves.toEqual({
      ok: false,
      error: AUTH_ERRORS.unconfigured,
    });
    await expect(service.verifyEmailCode('alice@example.fr', '123456')).resolves.toEqual({
      ok: false,
      error: AUTH_ERRORS.unconfigured,
    });
    expect(service.getState()).toEqual({ status: 'unconfigured', email: null });
  });

  it('charge la session existante et suit les événements Supabase jusqu’au nettoyage', async () => {
    const fake = createFakeAuthClient(makeSession('Alice@Example.FR'));
    const service = new AuthService(fake.client);
    const listener = jest.fn();
    service.subscribe(listener);

    await service.init();

    expect(fake.getSession).toHaveBeenCalledTimes(1);
    expect(fake.onAuthStateChange).toHaveBeenCalledTimes(1);
    expect(service.getState()).toEqual({ status: 'signedIn', email: 'alice@example.fr' });

    fake.emit('TOKEN_REFRESHED', makeSession('alice@example.fr'));
    expect(service.getState()).toEqual({ status: 'signedIn', email: 'alice@example.fr' });

    fake.emit('USER_UPDATED', makeSession('Alice2@Example.FR'));
    expect(service.getState()).toEqual({ status: 'signedIn', email: 'alice2@example.fr' });

    fake.emit('SIGNED_OUT', null);
    expect(service.getState()).toEqual({ status: 'signedOut', email: null });

    fake.emit('SIGNED_IN', makeSession('alice@example.fr'));
    expect(service.getState()).toEqual({ status: 'signedIn', email: 'alice@example.fr' });
    expect(listener).toHaveBeenCalled();

    service.dispose();
    expect(fake.unsubscribe).toHaveBeenCalledTimes(1);
    const callsBefore = listener.mock.calls.length;
    fake.emit('SIGNED_OUT', null);
    expect(listener.mock.calls.length).toBe(callsBefore);
  });

  it('reste utilisable si la lecture de session échoue et garde l’écouteur actif', async () => {
    const fake = createFakeAuthClient();
    fake.getSession.mockRejectedValueOnce(new Error('stockage indisponible'));
    const service = new AuthService(fake.client);

    await expect(service.init()).resolves.toEqual({ status: 'signedOut', email: null });
    expect(fake.onAuthStateChange).toHaveBeenCalledTimes(1);

    fake.emit('SIGNED_IN', makeSession('alice@example.fr'));
    expect(service.getState()).toEqual({ status: 'signedIn', email: 'alice@example.fr' });

    service.dispose();
    expect(fake.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('ne crée qu’un seul écouteur pour deux init() concurrents', async () => {
    const fake = createFakeAuthClient();
    const service = new AuthService(fake.client);

    const first = service.init();
    const second = service.init();
    await Promise.all([first, second]);

    expect(fake.onAuthStateChange).toHaveBeenCalledTimes(1);
    expect(fake.getSession).toHaveBeenCalledTimes(1);
    service.dispose();
    expect(fake.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('remplace proprement l’écouteur après init → dispose → init', async () => {
    const fake = createFakeAuthClient();
    const service = new AuthService(fake.client);
    await service.init();
    expect(fake.onAuthStateChange).toHaveBeenCalledTimes(1);

    service.dispose();
    expect(fake.unsubscribe).toHaveBeenCalledTimes(1);
    fake.emit('SIGNED_IN', makeSession('alice@example.fr'));
    expect(service.getState()).toEqual({ status: 'signedOut', email: null });

    fake.triggerSession(makeSession('alice@example.fr'));
    await service.init();
    expect(fake.onAuthStateChange).toHaveBeenCalledTimes(2);
    expect(service.getState()).toEqual({ status: 'signedIn', email: 'alice@example.fr' });

    service.dispose();
    expect(fake.unsubscribe).toHaveBeenCalledTimes(2);
  });

  it('permet un nouvel essai si l’enregistrement de l’écouteur échoue', async () => {
    const fake = createFakeAuthClient();
    fake.onAuthStateChange.mockImplementationOnce(() => {
      throw new Error('écouteur indisponible');
    });
    const service = new AuthService(fake.client);

    await expect(service.init()).resolves.toEqual({ status: 'signedOut', email: null });
    expect(fake.onAuthStateChange).toHaveBeenCalledTimes(1);
    expect(fake.getSession).not.toHaveBeenCalled();

    fake.triggerSession(makeSession('alice@example.fr'));
    await expect(service.init()).resolves.toEqual({
      status: 'signedIn',
      email: 'alice@example.fr',
    });
    expect(fake.onAuthStateChange).toHaveBeenCalledTimes(2);

    service.dispose();
    expect(fake.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('demande un code OTP avec un e-mail normalisé', async () => {
    const fake = createFakeAuthClient();
    const service = new AuthService(fake.client);
    await service.init();

    await expect(service.requestEmailCode('  Alice@Example.FR  ')).resolves.toEqual({ ok: true });

    expect(fake.signInWithOtp).toHaveBeenCalledWith({
      email: 'alice@example.fr',
      options: { shouldCreateUser: true, emailRedirectTo: undefined },
    });

    await expect(service.requestEmailCode('pas-un-email')).resolves.toEqual({
      ok: false,
      error: AUTH_ERRORS.invalidEmail,
    });
    expect(fake.signInWithOtp).toHaveBeenCalledTimes(1);
  });

  it('traduit les erreurs d’envoi (429 avec délai, réseau)', async () => {
    const fake = createFakeAuthClient();
    const service = new AuthService(fake.client);
    await service.init();

    fake.signInWithOtp.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: {
        status: 429,
        code: 'over_email_send_rate_limit',
        message: 'For security purposes, you can only request this after 35 seconds.',
      },
    });
    await expect(service.requestEmailCode('alice@example.fr')).resolves.toEqual({
      ok: false,
      error: 'Trop de demandes de code. Réessaie dans 35 s.',
      retryAfterSec: 35,
    });

    fake.signInWithOtp.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: { status: 429, code: 'over_email_send_rate_limit', message: 'Too many requests' },
    });
    await expect(service.requestEmailCode('alice@example.fr')).resolves.toEqual({
      ok: false,
      error: AUTH_ERRORS.rateLimitSend,
      retryAfterSec: 60,
    });

    fake.signInWithOtp.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: {
        status: 0,
        name: 'AuthRetryableFetchError',
        message: 'Network request failed',
      },
    });
    await expect(service.requestEmailCode('alice@example.fr')).resolves.toEqual({
      ok: false,
      error: AUTH_ERRORS.network,
    });

    fake.signInWithOtp.mockRejectedValueOnce(new Error('Failed to fetch'));
    await expect(service.requestEmailCode('alice@example.fr')).resolves.toEqual({
      ok: false,
      error: AUTH_ERRORS.network,
    });
  });

  it('vérifie le code à 6 chiffres puis connecte le compte', async () => {
    const fake = createFakeAuthClient();
    const service = new AuthService(fake.client);
    const session = makeSession('alice@example.fr');
    await service.init();

    await expect(service.verifyEmailCode('alice@example.fr', '123')).resolves.toEqual({
      ok: false,
      error: AUTH_ERRORS.invalidCode,
    });
    expect(fake.verifyOtp).not.toHaveBeenCalled();

    fake.verifyOtp.mockResolvedValueOnce({
      data: { user: session.user, session },
      error: null,
    });
    await expect(service.verifyEmailCode('  Alice@Example.FR ', ' 123456 ')).resolves.toEqual({
      ok: true,
    });

    expect(fake.verifyOtp).toHaveBeenCalledWith({
      email: 'alice@example.fr',
      token: '123456',
      type: 'email',
    });
    expect(service.getState()).toEqual({ status: 'signedIn', email: 'alice@example.fr' });
  });

  it('échoue proprement si verifyOtp réussit sans session introuvable', async () => {
    const fake = createFakeAuthClient();
    const service = new AuthService(fake.client);
    await service.init();
    fake.verifyOtp.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: null,
    });

    await expect(service.verifyEmailCode('alice@example.fr', '123456')).resolves.toEqual({
      ok: false,
      error: AUTH_ERRORS.sessionMissing,
    });
    expect(service.getState()).toEqual({ status: 'signedOut', email: null });
  });

  it('récupère la session via getSession si verifyOtp ne la renvoie pas', async () => {
    const fake = createFakeAuthClient();
    const service = new AuthService(fake.client);
    await service.init();
    fake.verifyOtp.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: null,
    });
    fake.triggerSession(makeSession('alice@example.fr'));

    await expect(service.verifyEmailCode('alice@example.fr', '123456')).resolves.toEqual({
      ok: true,
    });
    expect(service.getState()).toEqual({ status: 'signedIn', email: 'alice@example.fr' });
  });

  it('traduit les erreurs de vérification (code invalide, tentatives, réseau)', async () => {
    const fake = createFakeAuthClient();
    const service = new AuthService(fake.client);
    await service.init();

    fake.verifyOtp.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: { status: 403, code: 'otp_expired', message: 'Email link is invalid or has expired' },
    });
    await expect(service.verifyEmailCode('alice@example.fr', '000000')).resolves.toEqual({
      ok: false,
      error: AUTH_ERRORS.otpInvalid,
    });

    fake.verifyOtp.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: { status: 429, code: 'over_request_rate_limit', message: 'Too many requests' },
    });
    await expect(service.verifyEmailCode('alice@example.fr', '123456')).resolves.toEqual({
      ok: false,
      error: AUTH_ERRORS.rateLimitVerify,
      retryAfterSec: 60,
    });

    fake.verifyOtp.mockRejectedValueOnce(new Error('Network request failed'));
    await expect(service.verifyEmailCode('alice@example.fr', '123456')).resolves.toEqual({
      ok: false,
      error: AUTH_ERRORS.network,
    });
  });

  it('appelle signOut, retombe en local hors ligne et déconnecte l’état', async () => {
    const fake = createFakeAuthClient(makeSession('alice@example.fr'));
    const service = new AuthService(fake.client);
    await service.init();

    await expect(service.signOut()).resolves.toEqual({ ok: true });
    expect(fake.signOut).toHaveBeenCalledTimes(1);
    expect(service.getState()).toEqual({ status: 'signedOut', email: null });
  });

  it('retente une déconnexion locale si signOut global échoue', async () => {
    const fake = createFakeAuthClient(makeSession('alice@example.fr'));
    const service = new AuthService(fake.client);
    await service.init();
    fake.signOut.mockResolvedValueOnce({ error: { status: 0, message: 'Network request failed' } });

    await expect(service.signOut()).resolves.toEqual({ ok: true });

    expect(fake.signOut).toHaveBeenNthCalledWith(1);
    expect(fake.signOut).toHaveBeenNthCalledWith(2, { scope: 'local' });
    expect(service.getState()).toEqual({ status: 'signedOut', email: null });
  });

  it('échoue proprement si le repli local de signOut échoue ou rejette', async () => {
    const fake = createFakeAuthClient(makeSession('alice@example.fr'));
    const service = new AuthService(fake.client);
    await service.init();
    fake.signOut.mockResolvedValueOnce({ error: { status: 0, message: 'Network request failed' } });
    fake.signOut.mockResolvedValueOnce({ error: { status: 500, message: 'local failure' } });
    await expect(service.signOut()).resolves.toEqual({
      ok: false,
      error: AUTH_ERRORS.signOutFailed,
    });
    expect(fake.signOut).toHaveBeenCalledTimes(2);
    expect(service.getState()).toEqual({ status: 'signedIn', email: 'alice@example.fr' });

    fake.signOut.mockClear();
    fake.signOut
      .mockRejectedValueOnce(new Error('Network request failed'))
      .mockRejectedValueOnce(new Error('local rejected'));
    await expect(service.signOut()).resolves.toEqual({
      ok: false,
      error: AUTH_ERRORS.signOutFailed,
    });
    expect(fake.signOut).toHaveBeenCalledTimes(2);
    expect(service.getState()).toEqual({ status: 'signedIn', email: 'alice@example.fr' });
  });

  it('mappe les catégories d’erreur sans jargon technique', () => {
    expect(mapAuthError({ status: 400, code: 'email_address_invalid' }, 'send')).toBe(
      AUTH_ERRORS.invalidEmail
    );
    expect(mapAuthError({ status: 400, code: 'otp_disabled' }, 'send')).toBe(
      AUTH_ERRORS.unavailable
    );
    expect(mapAuthError({ status: 400, code: 'email_provider_disabled' }, 'send')).toBe(
      AUTH_ERRORS.unavailable
    );
    expect(mapAuthError({ status: 400, code: 'signup_disabled' }, 'send')).toBe(
      AUTH_ERRORS.unavailable
    );
    expect(mapAuthError({ status: 400, code: 'provider_disabled' }, 'send')).toBe(
      AUTH_ERRORS.unavailable
    );
    expect(mapAuthError({ status: 400, code: 'email_address_not_authorized' }, 'send')).toBe(
      AUTH_ERRORS.unavailable
    );
    expect(mapAuthError({ status: 422, code: 'signup_disabled' }, 'send')).toBe(
      AUTH_ERRORS.unavailable
    );
    expect(mapAuthError(new Error('something odd'), 'send')).toBe(AUTH_ERRORS.generic);
  });
});
