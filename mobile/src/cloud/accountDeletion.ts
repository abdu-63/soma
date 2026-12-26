import { clearLocalConsentRecord } from '@/legal/consentStore';
import type { StorageAdapter } from '@/storage/adapter';
import { asyncStorageAdapter } from '@/storage/adapter';

import { clearSyncUserState } from '../sync/syncStore';
import { ACCOUNT_CLOUD_ERRORS, mapCloudError } from './accountLink';
import { defaultAccountCloudClient } from './defaultClient';
import { clearLocalLinkRecord } from './linkStore';
import type { AccountCloudClient } from './types';

export type DeleteAccountResult = { ok: true } | { ok: false; error: string };

export interface DeleteAccountOptions {
  client?: AccountCloudClient | null;
  storage?: StorageAdapter;
}

/**
 * Supprime le compte côté serveur via la RPC `delete_own_account()` (auth.uid()
 * uniquement). Ne retourne `ok: true` que si le serveur a validé la suppression ;
 * en cas d'erreur, aucune donnée locale n'est effacée. En cas de succès, la clé
 * locale de suivi de liaison est purgée (la purge de session et de l'état
 * métier est orchestrée par l'écran Compte).
 */
export async function deleteOwnAccountOnServer(
  options: DeleteAccountOptions = {}
): Promise<DeleteAccountResult> {
  const client = options.client === undefined ? defaultAccountCloudClient : options.client;
  if (!client) return { ok: false, error: ACCOUNT_CLOUD_ERRORS.unconfigured };

  let userId: string | null = null;
  try {
    const { data } = await client.auth.getSession();
    const rawId = data.session?.user?.id;
    if (typeof rawId === 'string' && rawId.length > 0) userId = rawId;
  } catch {
    userId = null;
  }

  try {
    const result = await client.deleteOwnAccount();
    if (result.error) {
      return { ok: false, error: mapCloudError(result.error, 'delete') };
    }
  } catch (error) {
    return { ok: false, error: mapCloudError(error, 'delete') };
  }

  if (userId) {
    const storage = options.storage ?? asyncStorageAdapter;
    await clearLocalLinkRecord(userId, storage);
    await clearSyncUserState(userId, storage);
    await clearLocalConsentRecord(userId, storage);
  }
  return { ok: true };
}
