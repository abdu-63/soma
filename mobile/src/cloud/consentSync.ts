import {
  loadLocalConsentRecord,
  saveLocalConsentRecord,
  type LocalConsentRecord,
} from '@/legal/consentStore';
import { PRIVACY_POLICY_TYPE, PRIVACY_POLICY_VERSION, getPrivacyPolicyUrl } from '@/legal/policy';
import type { StorageAdapter } from '@/storage/adapter';

import type { CloudResult, ConsentRemoteStatus, ConsentRow, RevokeConsentResult } from './types';

/** Sous-ensemble de client cloud nécessaire à la réconciliation des consentements. */
export interface ConsentSyncClient {
  insertConsent(row: ConsentRow): Promise<CloudResult>;
  revokeConsent(type: string, version: string | null): Promise<CloudResult<RevokeConsentResult>>;
  getConsentStatus(
    userId: string,
    type: string,
    version: string
  ): Promise<CloudResult<ConsentRemoteStatus>>;
}

function baseConsentRecord(userId: string, nowMs: number): LocalConsentRecord {
  return {
    userId,
    type: PRIVACY_POLICY_TYPE,
    version: PRIVACY_POLICY_VERSION,
    status: 'granted',
    grantedAt: nowMs,
    revokedAt: null,
    documentUrl: getPrivacyPolicyUrl(),
    serverSynced: false,
  };
}

/**
 * Rejoue la preuve locale non confirmée côté serveur :
 * - accord en attente → `insertConsent` (RPC 0006/0007) ;
 * - retrait en attente → `revokeConsent(type, null)` (toutes les versions actives).
 * Ne lève jamais ; persiste `serverSynced = true` seulement après succès serveur.
 */
export async function syncPendingConsentRecord(
  client: ConsentSyncClient,
  userId: string | null,
  storage: StorageAdapter
): Promise<LocalConsentRecord | null> {
  if (!userId) return null;
  const existing = await loadLocalConsentRecord(userId, storage);
  if (!existing || existing.serverSynced) return existing;

  try {
    if (existing.status === 'granted') {
      if (existing.type !== PRIVACY_POLICY_TYPE || existing.version !== PRIVACY_POLICY_VERSION) {
        return existing;
      }
      const result = await client.insertConsent({
        user_id: existing.userId,
        type: existing.type,
        version: existing.version,
        granted_at: new Date(existing.grantedAt).toISOString(),
        document_url: existing.documentUrl,
      });
      if (result.error) return existing;
    } else {
      const result = await client.revokeConsent(existing.type, null);
      if (result.error) return existing;
    }
  } catch {
    return existing;
  }

  const updated: LocalConsentRecord = { ...existing, serverSynced: true };
  await saveLocalConsentRecord(updated, storage);
  return updated;
}

/**
 * Vérifie l'état serveur du consentement courant. Si un autre appareil l'a
 * retiré (`revoked_at` posé), la preuve locale passe en `revoked` immédiatement.
 * En cas d'erreur réseau/serveur, renvoie `unknown` sans bloquer (le cycle
 * échouera naturellement côté réseau) ; `missing` n'est pas un retrait.
 */
export async function reconcileRemoteConsent(
  client: ConsentSyncClient,
  userId: string,
  storage: StorageAdapter,
  nowMs: number = Date.now()
): Promise<ConsentRemoteStatus | 'unknown'> {
  let status: ConsentRemoteStatus | 'unknown' = 'unknown';
  try {
    const result = await client.getConsentStatus(
      userId,
      PRIVACY_POLICY_TYPE,
      PRIVACY_POLICY_VERSION
    );
    if (result.error) return 'unknown';
    status = result.data ?? 'unknown';
  } catch {
    return 'unknown';
  }
  if (status === 'revoked') {
    const existing = await loadLocalConsentRecord(userId, storage);
    const base = existing ?? baseConsentRecord(userId, nowMs);
    const updated: LocalConsentRecord = {
      ...base,
      status: 'revoked',
      revokedAt: base.status === 'revoked' && base.revokedAt !== null ? base.revokedAt : nowMs,
      serverSynced: true,
    };
    await saveLocalConsentRecord(updated, storage);
  }
  return status;
}
