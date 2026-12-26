import type { CloudErrorLike } from '@/cloud/types';

import type { SyncEntity, SyncErrorInfo, SyncErrorKind } from './syncTypes';

const SERVER_UNAVAILABLE_CODES = new Set(['42703', '42p01', '42883', 'pgrst205']);

export const SYNC_ERROR_MESSAGES = {
  unconfigured: 'La synchronisation n’est pas configurée sur cet appareil.',
  noSession: 'Connecte-toi pour synchroniser tes données.',
  consent:
    'Accepte la politique de confidentialité dans l’écran Compte pour activer la synchronisation.',
  consentRevoked:
    'Ton consentement a été retiré sur un autre appareil. Reconnecte-toi et accepte la politique pour réactiver la synchronisation.',
  network:
    'Impossible de joindre le serveur. Tes modifications restent sur cet appareil et seront envoyées dès le retour de la connexion.',
  auth: 'Session expirée ou accès refusé. Reconnecte-toi puis réessaie.',
  validation: 'Une donnée n’a pas pu être synchronisée. Tes données locales sont conservées.',
  conflict:
    'Un conflit de synchronisation n’a pas pu être résolu automatiquement. Tes données locales sont conservées.',
  server: 'Le serveur est momentanément indisponible. Réessaie dans un instant.',
} as const;

function toErrorLike(error: unknown): CloudErrorLike {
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

export function isMissingFunctionError(error: unknown): boolean {
  const parsed = toErrorLike(error);
  const code = (parsed.code ?? '').toLowerCase();
  const message = (parsed.message ?? '').toLowerCase();
  return (
    code === 'pgrst202' ||
    code === '42883' ||
    parsed.status === 404 ||
    /could not find the function|function .*does not exist/.test(message)
  );
}

/** Classe une erreur Supabase/réseau en catégorie de synchronisation. */
export function classifySyncError(error: unknown): SyncErrorKind {
  const parsed = toErrorLike(error);
  const code = (parsed.code ?? '').toLowerCase();
  const name = (parsed.name ?? '').toLowerCase();
  const message = (parsed.message ?? '').toLowerCase();
  const status = parsed.status;
  const hasCode = code.length > 0;

  const isAuth =
    code === '42501' ||
    code === 'pgrst301' ||
    status === 401 ||
    status === 403 ||
    /permission denied|row-level security|row level security|not authorized|jwt|invalid token|refresh token|auth session missing/.test(
      message
    );
  if (isAuth) return 'auth';

  const isNetwork =
    status === 0 ||
    name.includes('retryable') ||
    (status === undefined &&
      !hasCode &&
      /network|fetch|load failed|timeout|timed out|offline|aborted|econnrefused|socket/.test(
        message
      ));
  if (isNetwork) return 'network';

  const isServer =
    status === 429 ||
    (status !== undefined && status >= 500) ||
    code.startsWith('5') ||
    code.startsWith('xx') ||
    SERVER_UNAVAILABLE_CODES.has(code) ||
    /service unavailable|bad gateway|gateway timeout|internal server error|schema cache/.test(
      message
    );
  if (isServer) return 'server';

  return 'validation';
}

export function messageForSyncError(kind: SyncErrorKind): string {
  switch (kind) {
    case 'network':
      return SYNC_ERROR_MESSAGES.network;
    case 'auth':
      return SYNC_ERROR_MESSAGES.auth;
    case 'validation':
      return SYNC_ERROR_MESSAGES.validation;
    case 'server':
      return SYNC_ERROR_MESSAGES.server;
  }
}

export function createSyncError(error: unknown, now: number): SyncErrorInfo {
  const kind = classifySyncError(error);
  return { kind, message: messageForSyncError(kind), at: now };
}

export function createValidationSyncError(
  now: number,
  entity?: SyncEntity,
  entityId?: string
): SyncErrorInfo {
  const info: SyncErrorInfo = {
    kind: 'validation',
    message: SYNC_ERROR_MESSAGES.validation,
    at: now,
  };
  if (entity !== undefined) info.entity = entity;
  if (entityId !== undefined) info.entityId = entityId;
  return info;
}

/** Conflit irrésolu après plusieurs tentatives CAS : bloqué en validation. */
export function createConflictSyncError(
  now: number,
  entity?: SyncEntity,
  entityId?: string
): SyncErrorInfo {
  const info: SyncErrorInfo = {
    kind: 'validation',
    message: SYNC_ERROR_MESSAGES.conflict,
    at: now,
  };
  if (entity !== undefined) info.entity = entity;
  if (entityId !== undefined) info.entityId = entityId;
  return info;
}

/** Complète une erreur de validation avec l'entité bloquée en cause. */
export function withSyncErrorEntity(
  error: SyncErrorInfo,
  entity: SyncEntity,
  entityId: string
): SyncErrorInfo {
  return { ...error, entity, entityId };
}
