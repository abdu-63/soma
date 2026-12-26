/* eslint-env jest */
import {
  CONSENT_STORAGE_KEY,
  type ConsentGate,
  type LocalConsentRecord,
} from '@/legal/consentStore';
import { PRIVACY_POLICY_TYPE, PRIVACY_POLICY_VERSION, getPrivacyPolicyUrl } from '@/legal/policy';
import type { StorageAdapter } from '@/storage';

export const DEFAULT_CONSENT_NOW = 1_700_000_000_000;

export function makeConsentRecord(overrides: Partial<LocalConsentRecord> = {}): LocalConsentRecord {
  return {
    userId: 'user-1',
    type: PRIVACY_POLICY_TYPE,
    version: PRIVACY_POLICY_VERSION,
    status: 'granted',
    grantedAt: DEFAULT_CONSENT_NOW,
    revokedAt: null,
    documentUrl: getPrivacyPolicyUrl(),
    serverSynced: true,
    ...overrides,
  };
}

export function consentStorageValue(
  record: LocalConsentRecord = makeConsentRecord(),
  others: Record<string, LocalConsentRecord> = {}
): string {
  return JSON.stringify({
    version: 1,
    users: { ...others, [record.userId]: record },
  });
}

/** Enveloppe `createMemoryStorage` avec un consentement P1.5 valide pré-enregistré. */
export function createGrantedConsentStorage(
  initial: Record<string, string> = {},
  userId = 'user-1',
  now = DEFAULT_CONSENT_NOW
): StorageAdapter & { values: Map<string, string> } {
  const values = new Map<string, string>(Object.entries(initial));
  if (!values.has(CONSENT_STORAGE_KEY)) {
    values.set(
      CONSENT_STORAGE_KEY,
      consentStorageValue(makeConsentRecord({ userId, grantedAt: now }))
    );
  }
  return {
    values,
    async getItem(key: string) {
      return values.has(key) ? (values.get(key) ?? null) : null;
    },
    async setItem(key: string, value: string) {
      values.set(key, value);
    },
    async removeItem(key: string) {
      values.delete(key);
    },
  };
}

export const alwaysGrantedConsentGate: ConsentGate = {
  hasConsent: async () => true,
};

export const neverGrantedConsentGate: ConsentGate = {
  hasConsent: async () => false,
};
