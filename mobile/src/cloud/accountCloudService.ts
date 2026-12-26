import type { AppState } from '@/domain';
import {
  CONSENT_STORAGE_KEY,
  hasValidConsent,
  loadLatestLocalConsentRecord,
  loadLocalConsentRecord,
  saveLocalConsentRecord,
  type LocalConsentRecord,
} from '@/legal/consentStore';
import { PRIVACY_POLICY_TYPE, PRIVACY_POLICY_VERSION, getPrivacyPolicyUrl } from '@/legal/policy';
import { asyncStorageAdapter, type StorageAdapter } from '@/storage/adapter';

import { linkLocalDataToAccount, type LinkLocalDataResult } from './accountLink';
import { deleteOwnAccountOnServer, type DeleteAccountResult } from './accountDeletion';
import { syncPendingConsentRecord } from './consentSync';
import { defaultAccountCloudClient } from './defaultClient';
import { loadLocalLinkRecord, type LocalLinkRecord } from './linkStore';
import type { AccountCloudClient, CloudExportData, ConsentRow } from './types';

export const ACCOUNT_PRIVACY_ERRORS = {
  unconfigured: 'La connexion au compte n’est pas configurée sur cet appareil.',
  sessionMissing: 'Connecte-toi à ton compte pour continuer.',
  network: 'Impossible de joindre le serveur. Vérifie ta connexion internet et réessaie.',
  permission: 'Le serveur a refusé l’accès pour ce compte. Reconnecte-toi puis réessaie.',
  exportFailed: 'Les données de ton compte n’ont pas pu être récupérées.',
  consentFailed: 'Ton consentement n’a pas pu être confirmé sur le serveur.',
  consentRequired:
    'Accepte la politique de confidentialité avant d’importer tes données dans ton compte.',
} as const;

export type AcceptConsentResult =
  | {
      ok: true;
      record: LocalConsentRecord;
      serverSynced: boolean;
      serverError: string | null;
    }
  | { ok: false; error: string };

export type RevokeConsentOutcome =
  | {
      ok: true;
      record: LocalConsentRecord;
      serverRevoked: boolean;
      serverUpdated: number;
      serverConfirmed: boolean;
    }
  | { ok: false; error: string };

export type CloudExportResult = { ok: true; data: CloudExportData } | { ok: false; error: string };

export interface AccountCloudServiceOptions {
  storage?: StorageAdapter;
  now?: () => number;
}

function isNetworkError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const record = error as Record<string, unknown>;
  if (record.status === 0) return true;
  const code = typeof record.code === 'string' ? record.code : '';
  const message = typeof record.message === 'string' ? record.message.toLowerCase() : '';
  if (code.length > 0) return false;
  return /network|fetch|load failed|timeout|offline|aborted/.test(message);
}

function isPermissionError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const record = error as Record<string, unknown>;
  const code = typeof record.code === 'string' ? record.code.toLowerCase() : '';
  const message = typeof record.message === 'string' ? record.message.toLowerCase() : '';
  return (
    code === '42501' ||
    record.status === 401 ||
    record.status === 403 ||
    /permission denied|row-level security|not authorized|jwt/.test(message)
  );
}

/**
 * Façade injectable pour l'écran Compte : liaison au compte, consentement P1.5,
 * export des données cloud et suppression. Aucun accès réseau direct hors du
 * client injecté (mockable en test).
 */
export class AccountCloudService {
  private readonly client: AccountCloudClient | null;
  private readonly storage: StorageAdapter;
  private readonly now: () => number;

  constructor(
    client: AccountCloudClient | null = defaultAccountCloudClient,
    options: AccountCloudServiceOptions = {}
  ) {
    this.client = client;
    this.storage = options.storage ?? asyncStorageAdapter;
    this.now = options.now ?? Date.now;
  }

  /** Clé de stockage local du consentement (utile aux tests et diagnostics). */
  get consentStorageKey(): string {
    return CONSENT_STORAGE_KEY;
  }

  /** Vrai si un client cloud est disponible (sinon aucune donnée ne peut partir). */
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

  loadLinkRecord(userId: string | null): Promise<LocalLinkRecord | null> {
    if (!userId) return Promise.resolve(null);
    return loadLocalLinkRecord(userId, this.storage);
  }

  async linkLocalData(state: AppState): Promise<LinkLocalDataResult> {
    const userId = await this.getCurrentUserId();
    if (userId && !(await hasValidConsent(userId, this.storage))) {
      return { ok: false, error: ACCOUNT_PRIVACY_ERRORS.consentRequired };
    }
    return linkLocalDataToAccount(state, {
      client: this.client,
      storage: this.storage,
      now: this.now(),
    });
  }

  deleteOwnAccount(): Promise<DeleteAccountResult> {
    return deleteOwnAccountOnServer({ client: this.client, storage: this.storage });
  }

  loadConsent(userId: string | null): Promise<LocalConsentRecord | null> {
    if (!userId) return Promise.resolve(null);
    return loadLocalConsentRecord(userId, this.storage);
  }

  /** Dernière preuve locale connue, même déconnecté (export, affichage). */
  loadLatestConsent(): Promise<LocalConsentRecord | null> {
    return loadLatestLocalConsentRecord(this.storage);
  }

  /**
   * Enregistre l'acceptation de la politique de confidentialité : preuve locale
   * immédiate (clé `soma.consent.v1`) puis envoi serveur (table `consents`). En
   * cas d'erreur réseau/serveur, l'accord local reste valide et `serverSynced`
   * vaut `false` : `syncPendingConsent` réessaiera à la prochaine ouverture.
   */
  async acceptConsent(): Promise<AcceptConsentResult> {
    if (!this.client) return { ok: false, error: ACCOUNT_PRIVACY_ERRORS.unconfigured };
    const userId = await this.getCurrentUserId();
    if (!userId) return { ok: false, error: ACCOUNT_PRIVACY_ERRORS.sessionMissing };

    const nowMs = this.now();
    const documentUrl = getPrivacyPolicyUrl();
    const row: ConsentRow = {
      user_id: userId,
      type: PRIVACY_POLICY_TYPE,
      version: PRIVACY_POLICY_VERSION,
      granted_at: new Date(nowMs).toISOString(),
      document_url: documentUrl,
    };

    let serverSynced = false;
    let serverError: string | null = null;
    try {
      const result = await this.client.insertConsent(row);
      if (result.error) {
        serverError = isNetworkError(result.error)
          ? ACCOUNT_PRIVACY_ERRORS.network
          : ACCOUNT_PRIVACY_ERRORS.consentFailed;
      } else {
        serverSynced = true;
      }
    } catch (error) {
      serverError = isNetworkError(error)
        ? ACCOUNT_PRIVACY_ERRORS.network
        : ACCOUNT_PRIVACY_ERRORS.consentFailed;
    }

    const record: LocalConsentRecord = {
      userId,
      type: PRIVACY_POLICY_TYPE,
      version: PRIVACY_POLICY_VERSION,
      status: 'granted',
      grantedAt: nowMs,
      revokedAt: null,
      documentUrl,
      serverSynced,
    };
    await saveLocalConsentRecord(record, this.storage);
    return { ok: true, record, serverSynced, serverError };
  }

  /**
   * Retente l'envoi d'une preuve locale non confirmée côté serveur (accord ou
   * retrait effectué hors ligne). Ne lève jamais.
   */
  syncPendingConsent(userId: string | null): Promise<LocalConsentRecord | null> {
    if (!userId || !this.client) {
      return loadLocalConsentRecord(userId, this.storage);
    }
    return syncPendingConsentRecord(this.client, userId, this.storage);
  }

  /** Resynchronise la preuve locale du compte connecté (démarrage, arrière-plan). */
  async syncPendingConsentForCurrentUser(): Promise<LocalConsentRecord | null> {
    if (!this.client) return loadLatestLocalConsentRecord(this.storage);
    const userId = await this.getCurrentUserId();
    if (!userId) return this.loadLatestConsent();
    return this.syncPendingConsent(userId);
  }

  /**
   * Retire le consentement : enregistre le retrait localement et tente de le
   * notifier au serveur (RPC `soma_revoke_consent`). L'appelant doit ensuite
   * déconnecter le compte pour suspendre la synchronisation jusqu'à nouvel accord.
   */
  async revokeConsent(): Promise<RevokeConsentOutcome> {
    if (!this.client) return { ok: false, error: ACCOUNT_PRIVACY_ERRORS.unconfigured };
    const userId = await this.getCurrentUserId();
    if (!userId) return { ok: false, error: ACCOUNT_PRIVACY_ERRORS.sessionMissing };

    const nowMs = this.now();
    const existing = await loadLocalConsentRecord(userId, this.storage);
    const base: LocalConsentRecord = existing ?? {
      userId,
      type: PRIVACY_POLICY_TYPE,
      version: PRIVACY_POLICY_VERSION,
      status: 'granted',
      grantedAt: nowMs,
      revokedAt: null,
      documentUrl: getPrivacyPolicyUrl(),
      serverSynced: false,
    };

    let serverConfirmed = false;
    let serverUpdated = 0;
    try {
      // Sans version : révoque toutes les versions actives du type (multi-versions).
      const result = await this.client.revokeConsent(base.type, null);
      if (!result.error) {
        serverConfirmed = true;
        serverUpdated = result.data?.updated ?? 0;
      }
    } catch {
      serverConfirmed = false;
      serverUpdated = 0;
    }
    const serverRevoked = serverConfirmed && serverUpdated > 0;

    const record: LocalConsentRecord = {
      ...base,
      status: 'revoked',
      revokedAt: nowMs,
      serverSynced: serverConfirmed,
    };
    await saveLocalConsentRecord(record, this.storage);
    return { ok: true, record, serverRevoked, serverUpdated, serverConfirmed };
  }

  /** Récupère les réglages, programmes, historique et consentements du compte. */
  async fetchCloudExport(): Promise<CloudExportResult> {
    if (!this.client) return { ok: false, error: ACCOUNT_PRIVACY_ERRORS.unconfigured };
    const userId = await this.getCurrentUserId();
    if (!userId) return { ok: false, error: ACCOUNT_PRIVACY_ERRORS.sessionMissing };
    try {
      const result = await this.client.fetchExportData(userId);
      if (result.error) {
        if (isNetworkError(result.error)) {
          return { ok: false, error: ACCOUNT_PRIVACY_ERRORS.network };
        }
        if (isPermissionError(result.error)) {
          return { ok: false, error: ACCOUNT_PRIVACY_ERRORS.permission };
        }
        return { ok: false, error: ACCOUNT_PRIVACY_ERRORS.exportFailed };
      }
      if (!result.data) return { ok: false, error: ACCOUNT_PRIVACY_ERRORS.exportFailed };
      return { ok: true, data: result.data };
    } catch (error) {
      return {
        ok: false,
        error: isNetworkError(error)
          ? ACCOUNT_PRIVACY_ERRORS.network
          : ACCOUNT_PRIVACY_ERRORS.exportFailed,
      };
    }
  }
}

/** Instance partagée par l'écran Compte (client Supabase réel ou non configuré). */
export const accountCloudService = new AccountCloudService();
