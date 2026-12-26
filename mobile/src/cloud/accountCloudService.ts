import type { AppState } from '@/domain';
import { asyncStorageAdapter, type StorageAdapter } from '@/storage/adapter';

import { linkLocalDataToAccount, type LinkLocalDataResult } from './accountLink';
import { deleteOwnAccountOnServer, type DeleteAccountResult } from './accountDeletion';
import { defaultAccountCloudClient } from './defaultClient';
import { loadLocalLinkRecord, type LocalLinkRecord } from './linkStore';
import type { AccountCloudClient } from './types';

export interface AccountCloudServiceOptions {
  storage?: StorageAdapter;
  now?: () => number;
}

/**
 * Façade injectable pour l'écran Compte : lie les données locales au compte,
 * charge le suivi de liaison et supprime le compte côté serveur. Aucun accès
 * réseau direct hors du client injecté (mockable en test).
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

  linkLocalData(state: AppState): Promise<LinkLocalDataResult> {
    return linkLocalDataToAccount(state, {
      client: this.client,
      storage: this.storage,
      now: this.now(),
    });
  }

  deleteOwnAccount(): Promise<DeleteAccountResult> {
    return deleteOwnAccountOnServer({ client: this.client, storage: this.storage });
  }
}

/** Instance partagée par l'écran Compte (client Supabase réel ou non configuré). */
export const accountCloudService = new AccountCloudService();
