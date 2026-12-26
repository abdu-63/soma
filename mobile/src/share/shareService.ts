import { defaultShareCloudClient } from '@/cloud/shareClient';
import type {
  ShareCloudClient,
  ShareCreateInput,
  ShareImportRow,
  ShareResolveResponse,
  ShareRowRecord,
} from '@/cloud/shareClient';
import { normalizeCloudError, type CloudErrorLike } from '@/cloud/types';
import { hasValidConsent, isCurrentConsent, loadLocalConsentRecord } from '@/legal/consentStore';
import { asyncStorageAdapter, type StorageAdapter } from '@/storage/adapter';

import { buildShareLink, extractShareToken } from './shareLinks';
import {
  buildShareMessage,
  buildSharePreviewDetails,
  buildSharePayload,
  formatShareCode,
  normalizeShareToken,
  parseSharePayload,
  type SharePayload,
  type SharePreviewDetails,
  type ShareProgramSource,
} from './sharePayload';
import {
  loadLocalShareImport,
  saveLocalShareImport,
  type LocalShareImportRecord,
} from './shareStore';

/** Durée de validité par défaut d'un lien de partage (configurable à la création). */
export const SHARE_DEFAULT_TTL_DAYS = 30;
export const SHARE_MAX_TTL_DAYS = 365;
/** Plafond serveur de partages actifs par compte (0009/0010). */
export const SHARE_MAX_ACTIVE_SHARES = 50;
/** Rétention serveur des liens révoqués/expirés avant purge (jours). */
export const SHARE_PURGE_RETENTION_DAYS = 30;

export const SHARE_ERRORS = {
  unconfigured: 'Le partage n’est pas configuré sur cet appareil.',
  notSignedIn: 'Connecte-toi à ton compte pour partager un programme.',
  consentRequired:
    'Accepte la politique de confidentialité dans ton compte avant de partager un programme.',
  network: 'Impossible de joindre le serveur. Vérifie ta connexion internet et réessaie.',
  permission: 'Le serveur a refusé l’accès pour ce compte. Reconnecte-toi puis réessaie.',
  invalidProgram: 'Ce programme ne peut pas être partagé : contenu invalide.',
  malformedLink: 'Saisis un lien ou un code de partage valide.',
  invalidLink: 'Ce lien de partage est introuvable, expiré ou révoqué.',
  createFailed: 'Le lien de partage n’a pas pu être créé. Réessaie dans un instant.',
  revokeFailed: 'Le partage n’a pas pu être révoqué. Réessaie dans un instant.',
  listFailed: 'Les partages n’ont pas pu être récupérés. Réessaie dans un instant.',
  notFound: 'Partage introuvable ou déjà révoqué.',
  unavailable: 'Le partage de programme n’est pas disponible sur ce serveur pour le moment.',
  limitReached:
    'Tu as atteint la limite de 50 partages actifs. Révoque un lien avant d’en créer un nouveau.',
  invalidExpiration: 'La durée de validité du lien de partage est invalide.',
} as const;

export type ShareFailureCode =
  | 'unconfigured'
  | 'not_signed_in'
  | 'consent_required'
  | 'network'
  | 'permission'
  | 'invalid_program'
  | 'malformed_link'
  | 'invalid_link'
  | 'create_failed'
  | 'revoke_failed'
  | 'list_failed'
  | 'not_found'
  | 'unavailable'
  | 'limit_reached';

export interface ShareFailure {
  ok: false;
  code: ShareFailureCode;
  error: string;
}

export type ShareAccessState =
  | { allowed: true; userId: string }
  | { allowed: false; reason: 'not_configured' | 'not_signed_in' | 'consent_required' };

export interface ShareLink {
  id: string;
  token: string;
  code: string;
  link: string;
  message: string;
  programName: string;
  createdAt: string;
  expiresAt: string | null;
}

export type CreateShareResult = { ok: true; share: ShareLink } | ShareFailure;

export interface ShareImportPreview {
  /** Jeton en clair, gardé en mémoire uniquement (jamais persisté). */
  token: string;
  shareId: string;
  programName: string;
  createdAt: string;
  expiresAt: string | null;
  alreadyImported: boolean;
  payload: SharePayload;
  details: SharePreviewDetails;
}

export type ResolveShareResult = { ok: true; preview: ShareImportPreview } | ShareFailure;

export type ShareStatus = 'active' | 'revoked' | 'expired';

export interface ShareSummary {
  id: string;
  programKey: string | null;
  programName: string;
  createdAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
  status: ShareStatus;
}

export type ListSharesResult = { ok: true; shares: ShareSummary[] } | ShareFailure;

export type RevokeShareResult = { ok: true } | ShareFailure;

export type RevokeProgramSharesResult =
  { ok: true; revoked: number; failed: number } | ShareFailure;

export interface CompleteImportResult {
  localRecorded: boolean;
  serverRecorded: boolean;
}

export interface ShareServiceOptions {
  storage?: StorageAdapter;
  now?: () => number;
  siteUrl?: string | null;
  /** Resynchronise un consentement local accepté hors ligne avant création. */
  syncPendingConsent?: (userId: string) => Promise<void>;
}

function failure(code: ShareFailureCode, error: string): ShareFailure {
  return { ok: false, code, error };
}

function isNetworkError(error: CloudErrorLike | null | undefined): boolean {
  if (!error) return false;
  if (error.status === 0) return true;
  const code = typeof error.code === 'string' ? error.code : '';
  const message = typeof error.message === 'string' ? error.message.toLowerCase() : '';
  if (code.length > 0) return false;
  return /network|fetch|load failed|timeout|offline|aborted|erreur réseau|réseau/.test(message);
}

function isPermissionError(error: CloudErrorLike | null | undefined): boolean {
  if (!error) return false;
  const code = typeof error.code === 'string' ? error.code.toLowerCase() : '';
  const status = error.status;
  const message = typeof error.message === 'string' ? error.message.toLowerCase() : '';
  return (
    code === '42501' ||
    status === 401 ||
    status === 403 ||
    /permission denied|row-level security|not authorized|jwt/.test(message)
  );
}

function isConsentError(error: CloudErrorLike | null | undefined): boolean {
  if (!error) return false;
  const message = typeof error.message === 'string' ? error.message.toLowerCase() : '';
  return message.includes('consentement');
}

function isMissingRpcError(error: CloudErrorLike | null | undefined): boolean {
  if (!error) return false;
  const code = typeof error.code === 'string' ? error.code.toLowerCase() : '';
  const status = error.status;
  const message = typeof error.message === 'string' ? error.message.toLowerCase() : '';
  return (
    code === 'pgrst202' ||
    code === '42883' ||
    status === 404 ||
    /could not find the function|function .* does not exist/.test(message)
  );
}

function isUnknownShareError(error: CloudErrorLike | null | undefined): boolean {
  if (!error) return false;
  const code = typeof error.code === 'string' ? error.code : '';
  const message = typeof error.message === 'string' ? error.message.toLowerCase() : '';
  return (
    code === '22023' ||
    code === 'P0001' ||
    /lien de partage introuvable|introuvable, expiré ou révoqué/.test(message)
  );
}

function shareStatusOf(row: ShareRowRecord, nowMs: number): ShareStatus {
  if (row.revoked_at !== null) return 'revoked';
  if (row.expires_at !== null) {
    const expiresMs = Date.parse(row.expires_at);
    if (Number.isFinite(expiresMs) && expiresMs <= nowMs) return 'expired';
  }
  return 'active';
}

export function shareStatusLabel(status: ShareStatus): string {
  switch (status) {
    case 'active':
      return 'Actif';
    case 'revoked':
      return 'Révoqué';
    case 'expired':
      return 'Expiré';
  }
}

/**
 * Service de partage P4 : création de liens vers un instantané (compte +
 * consentement requis), résolution publique (anonyme possible) et import en
 * copie locale, liste des partages émis et révocation. Aucun accès réseau hors
 * du client injecté (mockable en test) ; le jeton n'est jamais persisté.
 */
export class ShareService {
  private readonly client: ShareCloudClient | null;
  private readonly storage: StorageAdapter;
  private readonly now: () => number;
  private readonly siteUrl: string | null | undefined;
  private readonly syncPendingConsent: ((userId: string) => Promise<void>) | undefined;

  constructor(
    client: ShareCloudClient | null = defaultShareCloudClient,
    options: ShareServiceOptions = {}
  ) {
    this.client = client;
    this.storage = options.storage ?? asyncStorageAdapter;
    this.now = options.now ?? Date.now;
    this.siteUrl = options.siteUrl;
    this.syncPendingConsent = options.syncPendingConsent;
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

  async getAccessState(): Promise<ShareAccessState> {
    if (!this.client) return { allowed: false, reason: 'not_configured' };
    const userId = await this.getCurrentUserId();
    if (!userId) return { allowed: false, reason: 'not_signed_in' };
    if (!(await hasValidConsent(userId, this.storage))) {
      return { allowed: false, reason: 'consent_required' };
    }
    return { allowed: true, userId };
  }

  /** Porte de gestion (liste/révocation) : compte connecté requis, sans consentement courant. */
  async getManagementAccess(): Promise<'not_configured' | 'not_signed_in' | 'signed_in'> {
    if (!this.client) return 'not_configured';
    const userId = await this.getCurrentUserId();
    return userId ? 'signed_in' : 'not_signed_in';
  }

  private async signedInFailure(): Promise<ShareFailure | null> {
    if (!this.client) return failure('unconfigured', SHARE_ERRORS.unconfigured);
    const userId = await this.getCurrentUserId();
    if (!userId) return failure('not_signed_in', SHARE_ERRORS.notSignedIn);
    return null;
  }

  private async purgeOldShares(): Promise<void> {
    const client = this.client;
    if (!client) return;
    const userId = await this.getCurrentUserId();
    if (!userId) return;
    try {
      await client.purgeShares();
    } catch {
      // Purge best-effort : une erreur réseau ne bloque ni la liste ni la création.
    }
  }

  /**
   * Crée un lien de partage vers un instantané figé du programme. Exige un
   * compte connecté et un consentement P1.5 valide ; le jeton n'est retourné
   * qu'ici (en mémoire) et n'est jamais écrit dans le stockage local.
   */
  async createShare(
    program: ShareProgramSource,
    options: { expiresInDays?: number } = {}
  ): Promise<CreateShareResult> {
    const client = this.client;
    if (!client) return failure('unconfigured', SHARE_ERRORS.unconfigured);
    const userId = await this.getCurrentUserId();
    if (!userId) return failure('not_signed_in', SHARE_ERRORS.notSignedIn);

    const consent = await loadLocalConsentRecord(userId, this.storage);
    if (!isCurrentConsent(consent)) {
      return failure('consent_required', SHARE_ERRORS.consentRequired);
    }
    if (consent && !consent.serverSynced && this.syncPendingConsent) {
      try {
        await this.syncPendingConsent(userId);
      } catch {
        // Le serveur reste seul juge du consentement (RPC).
      }
    }

    const ttlDays = options.expiresInDays ?? SHARE_DEFAULT_TTL_DAYS;
    if (!Number.isInteger(ttlDays) || ttlDays < 1 || ttlDays > SHARE_MAX_TTL_DAYS) {
      return failure(
        'create_failed',
        `La durée de validité doit être comprise entre 1 et ${SHARE_MAX_TTL_DAYS} jours.`
      );
    }

    const built = buildSharePayload(program);
    if (!built.ok) return failure('invalid_program', built.error);
    await this.purgeOldShares();

    const nowMs = this.now();
    const expiresAt = new Date(nowMs + ttlDays * 86_400_000).toISOString();
    const input: ShareCreateInput = {
      payload: built.payload,
      expiresAt,
      programKey: typeof program.id === 'string' && program.id.length > 0 ? program.id : null,
    };

    let result;
    try {
      result = await client.createShare(input);
    } catch (error) {
      return isNetworkError(normalizeCloudError(error))
        ? failure('network', SHARE_ERRORS.network)
        : failure('create_failed', SHARE_ERRORS.createFailed);
    }
    if (result.error) {
      if (isNetworkError(result.error)) return failure('network', SHARE_ERRORS.network);
      if (isMissingRpcError(result.error)) return failure('unavailable', SHARE_ERRORS.unavailable);
      if (isConsentError(result.error)) {
        return failure('consent_required', SHARE_ERRORS.consentRequired);
      }
      const serverMessage = result.error.message ?? '';
      if (result.error.code === '54000' || /limite de \d+ partages actifs/i.test(serverMessage)) {
        return failure('limit_reached', SHARE_ERRORS.limitReached);
      }
      if (isPermissionError(result.error)) return failure('permission', SHARE_ERRORS.permission);
      if (result.error.code === '22023') {
        if (/expiration/i.test(serverMessage)) {
          return failure('create_failed', SHARE_ERRORS.invalidExpiration);
        }
        return failure('invalid_program', SHARE_ERRORS.invalidProgram);
      }
      return failure('create_failed', SHARE_ERRORS.createFailed);
    }
    const data = result.data;
    const token = normalizeShareToken(data?.token);
    if (!data || !token || typeof data.shareId !== 'string' || data.shareId.length === 0) {
      return failure('create_failed', SHARE_ERRORS.createFailed);
    }
    const code = formatShareCode(token);
    const link = buildShareLink(token, this.siteUrl);
    if (!link) return failure('create_failed', SHARE_ERRORS.createFailed);
    const message = buildShareMessage({
      programName: built.payload.programName,
      link,
      code,
    });
    return {
      ok: true,
      share: {
        id: data.shareId,
        token,
        code,
        link,
        message,
        programName: built.payload.programName,
        createdAt: data.createdAt,
        expiresAt: data.expiresAt ?? expiresAt,
      },
    };
  }

  /**
   * Résout un code ou un lien de partage (RPC publique, compte facultatif),
   * valide le payload instantané et prépare l'aperçu. Un lien inconnu, expiré
   * ou révoqué renvoie le même message générique.
   */
  async resolveShare(input: string): Promise<ResolveShareResult> {
    const token = extractShareToken(input);
    if (!token) return failure('malformed_link', SHARE_ERRORS.malformedLink);
    const client = this.client;
    if (!client) return failure('unconfigured', SHARE_ERRORS.unconfigured);

    let result;
    try {
      result = await client.resolveShare(token);
    } catch (error) {
      return isNetworkError(normalizeCloudError(error))
        ? failure('network', SHARE_ERRORS.network)
        : failure('invalid_link', SHARE_ERRORS.invalidLink);
    }
    if (result.error) {
      if (isNetworkError(result.error)) return failure('network', SHARE_ERRORS.network);
      if (isMissingRpcError(result.error)) return failure('unavailable', SHARE_ERRORS.unavailable);
      if (isUnknownShareError(result.error))
        return failure('invalid_link', SHARE_ERRORS.invalidLink);
      if (isPermissionError(result.error)) return failure('permission', SHARE_ERRORS.permission);
      return failure('invalid_link', SHARE_ERRORS.invalidLink);
    }
    const data: ShareResolveResponse | null = result.data;
    if (!data || typeof data.shareId !== 'string' || data.shareId.length === 0) {
      return failure('invalid_link', SHARE_ERRORS.invalidLink);
    }
    const parsed = parseSharePayload(data.payload);
    if (!parsed.ok) return failure('invalid_link', SHARE_ERRORS.invalidLink);

    const programName = parsed.payload.programName;
    let localRecord: LocalShareImportRecord | null = await loadLocalShareImport(
      data.shareId,
      this.storage
    );
    let alreadyImported = localRecord !== null;

    const userId = await this.getCurrentUserId();
    if (userId) {
      try {
        const remote: { data: ShareImportRow | null; error: CloudErrorLike | null } =
          await client.getShareImport(data.shareId);
        if (!remote.error && remote.data) {
          alreadyImported = true;
          if (!localRecord) {
            const importedAt = Date.parse(remote.data.importedAt);
            localRecord = {
              shareId: data.shareId,
              programName,
              importedAt: Number.isFinite(importedAt) ? importedAt : this.now(),
              importedProgramId: null,
            };
            await saveLocalShareImport(localRecord, this.storage);
          }
        }
      } catch {
        // Trace serveur best-effort : le stockage local reste la référence.
      }
    }

    return {
      ok: true,
      preview: {
        token,
        shareId: data.shareId,
        programName,
        createdAt: data.createdAt,
        expiresAt: data.expiresAt,
        alreadyImported,
        payload: parsed.payload,
        details: buildSharePreviewDetails(parsed.payload),
      },
    };
  }

  /**
   * Après un import local réussi : trace l'import localement (toujours) et
   * côté serveur si un compte est connecté (best-effort ; n'empêche jamais
   * l'usage de la copie locale).
   */
  async completeImport(
    preview: Pick<ShareImportPreview, 'shareId' | 'programName' | 'token'>,
    importedProgramId?: string
  ): Promise<CompleteImportResult> {
    let localRecorded = false;
    try {
      const existing = await loadLocalShareImport(preview.shareId, this.storage);
      localRecorded = await saveLocalShareImport(
        {
          shareId: preview.shareId,
          programName: preview.programName,
          importedAt: existing?.importedAt ?? this.now(),
          importedProgramId: importedProgramId ?? existing?.importedProgramId ?? null,
        },
        this.storage
      );
    } catch {
      localRecorded = false;
    }

    let serverRecorded = false;
    const client = this.client;
    if (client) {
      const userId = await this.getCurrentUserId();
      if (userId) {
        try {
          const result = await client.recordShareImport(preview.token);
          serverRecorded = !result.error && result.data !== null;
        } catch {
          serverRecorded = false;
        }
      }
    }
    return { localRecorded, serverRecorded };
  }

  /** Liste les partages émis par le compte courant pour un programme (owner only). */
  async listProgramShares(programId: string): Promise<ListSharesResult> {
    const denied = await this.signedInFailure();
    if (denied) return denied;
    const client = this.client;
    if (!client) return failure('unconfigured', SHARE_ERRORS.unconfigured);
    await this.purgeOldShares();

    let result;
    try {
      result = await client.listOwnShares(programId);
    } catch (error) {
      return isNetworkError(normalizeCloudError(error))
        ? failure('network', SHARE_ERRORS.network)
        : failure('list_failed', SHARE_ERRORS.listFailed);
    }
    if (result.error) {
      if (isNetworkError(result.error)) return failure('network', SHARE_ERRORS.network);
      if (isMissingRpcError(result.error)) return failure('unavailable', SHARE_ERRORS.unavailable);
      if (isPermissionError(result.error)) return failure('permission', SHARE_ERRORS.permission);
      return failure('list_failed', SHARE_ERRORS.listFailed);
    }
    const nowMs = this.now();
    const rows = (result.data ?? []).filter((row) => row.program_key === programId);
    const shares: ShareSummary[] = rows
      .map((row) => ({
        id: row.id,
        programKey: row.program_key,
        programName: row.program_name,
        createdAt: row.created_at,
        expiresAt: row.expires_at,
        revokedAt: row.revoked_at,
        status: shareStatusOf(row, nowMs),
      }))
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    return { ok: true, shares };
  }

  /** Révoque un partage actif du compte courant (les copies importées restent utilisables). */
  async revokeShare(shareId: string): Promise<RevokeShareResult> {
    const denied = await this.signedInFailure();
    if (denied) return denied;
    const client = this.client;
    if (!client) return failure('unconfigured', SHARE_ERRORS.unconfigured);
    if (typeof shareId !== 'string' || shareId.length === 0) {
      return failure('not_found', SHARE_ERRORS.notFound);
    }

    let result;
    try {
      result = await client.revokeShare(shareId);
    } catch (error) {
      return isNetworkError(normalizeCloudError(error))
        ? failure('network', SHARE_ERRORS.network)
        : failure('revoke_failed', SHARE_ERRORS.revokeFailed);
    }
    if (result.error) {
      if (isNetworkError(result.error)) return failure('network', SHARE_ERRORS.network);
      if (isMissingRpcError(result.error)) return failure('unavailable', SHARE_ERRORS.unavailable);
      if (isPermissionError(result.error)) return failure('permission', SHARE_ERRORS.permission);
      return failure('revoke_failed', SHARE_ERRORS.revokeFailed);
    }
    if (result.data !== true) return failure('not_found', SHARE_ERRORS.notFound);
    return { ok: true };
  }

  /**
   * Révoque best-effort tous les partages actifs d'un programme (appelé à la
   * suppression du programme). Ne lève jamais ; renvoie le décompte.
   */
  async revokeProgramShares(programId: string): Promise<RevokeProgramSharesResult> {
    const listed = await this.listProgramShares(programId);
    if (!listed.ok) return listed;
    let revoked = 0;
    let failed = 0;
    for (const share of listed.shares) {
      if (share.status !== 'active') continue;
      const result = await this.revokeShare(share.id);
      if (result.ok) revoked += 1;
      else failed += 1;
    }
    return { ok: true, revoked, failed };
  }
}
