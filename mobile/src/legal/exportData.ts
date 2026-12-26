import type { CloudExportData } from '@/cloud/types';
import type { AppState } from '@/domain';

import type { LocalConsentRecord } from './consentStore';
import { PRIVACY_POLICY_TYPE, PRIVACY_POLICY_VERSION, getPrivacyPolicyUrl } from './policy';

/**
 * Export de données Soma (P1.5). Le format conserve l'état local `AppState` à la
 * racine (schéma v3) pour rester réimportable par `parsePwaExport` (P0.10), et
 * ajoute un en-tête versionné, la preuve de consentement et l'instantané cloud.
 */
export const EXPORT_FORMAT = 'soma.export';
export const EXPORT_FORMAT_VERSION = 1 as const;

export type CloudExportStatus = 'not_signed_in' | 'no_consent' | 'included' | 'unavailable';

export interface CloudExportSection {
  status: CloudExportStatus;
  message?: string;
  data?: CloudExportData;
}

export interface ExportedConsent {
  type: string;
  version: string;
  status: LocalConsentRecord['status'];
  grantedAt: string;
  revokedAt: string | null;
  documentUrl: string | null;
  serverSynced: boolean;
}

export interface AccountExportPayload extends AppState {
  format: typeof EXPORT_FORMAT;
  formatVersion: typeof EXPORT_FORMAT_VERSION;
  exportedAt: string;
  privacyPolicy: {
    type: string;
    version: string;
    url: string | null;
  };
  account: {
    signedIn: boolean;
    email: string | null;
  };
  consent: ExportedConsent | null;
  cloud: CloudExportSection;
}

export interface BuildAccountExportOptions {
  exportedAt?: number;
  signedIn?: boolean;
  accountEmail?: string | null;
  consent?: LocalConsentRecord | null;
  cloud?: CloudExportData | null;
  cloudError?: string | null;
  /** Faux si le compte est connecté mais sans consentement valide (pas de lecture cloud). */
  cloudAllowed?: boolean;
  siteUrl?: string | null;
}

export interface AccountExportSummary {
  sessions: number;
  programs: number;
  hasActive: boolean;
  cloudStatus: CloudExportStatus;
  cloudPrograms: number;
  cloudWorkoutLogs: number;
  cloudConsents: number;
  consentStatus: LocalConsentRecord['status'] | null;
  consentVersion: string | null;
}

function toIso(timestampMs: number | null): string | null {
  if (timestampMs === null) return null;
  const date = new Date(timestampMs);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function buildAccountExportPayload(
  state: AppState,
  options: BuildAccountExportOptions = {}
): AccountExportPayload {
  const exportedAtMs = options.exportedAt ?? Date.now();
  const signedIn = options.signedIn ?? false;
  const consent = options.consent
    ? {
        type: options.consent.type,
        version: options.consent.version,
        status: options.consent.status,
        grantedAt: toIso(options.consent.grantedAt) ?? new Date(exportedAtMs).toISOString(),
        revokedAt: toIso(options.consent.revokedAt),
        documentUrl: options.consent.documentUrl,
        serverSynced: options.consent.serverSynced,
      }
    : null;

  let cloud: CloudExportSection;
  if (!signedIn) {
    cloud = { status: 'not_signed_in' };
  } else if (options.cloudAllowed === false) {
    cloud = { status: 'no_consent' };
  } else if (options.cloud) {
    cloud = { status: 'included', data: options.cloud };
  } else {
    cloud = {
      status: 'unavailable',
      message:
        options.cloudError ??
        'Données du compte indisponibles : une connexion internet est nécessaire.',
    };
  }

  return {
    ...state,
    format: EXPORT_FORMAT,
    formatVersion: EXPORT_FORMAT_VERSION,
    exportedAt: new Date(exportedAtMs).toISOString(),
    privacyPolicy: {
      type: PRIVACY_POLICY_TYPE,
      version: PRIVACY_POLICY_VERSION,
      url: getPrivacyPolicyUrl(options.siteUrl),
    },
    account: {
      signedIn,
      email: options.signedIn ? (options.accountEmail ?? null) : null,
    },
    consent,
    cloud,
  };
}

export function summarizeAccountExport(payload: AccountExportPayload): AccountExportSummary {
  const cloudData = payload.cloud.status === 'included' ? payload.cloud.data : null;
  return {
    sessions: payload.history.length,
    programs: payload.programs.length,
    hasActive: payload.active !== null,
    cloudStatus: payload.cloud.status,
    cloudPrograms: cloudData ? cloudData.programs.length : 0,
    cloudWorkoutLogs: cloudData ? cloudData.workoutLogs.length : 0,
    cloudConsents: cloudData ? cloudData.consents.length : 0,
    consentStatus: payload.consent?.status ?? null,
    consentVersion: payload.consent?.version ?? null,
  };
}

export function serializeAccountExport(payload: AccountExportPayload): string {
  return JSON.stringify(payload, null, 2);
}

export function exportFileName(exportedAt: string): string {
  const day = /^\d{4}-\d{2}-\d{2}/.exec(exportedAt)?.[0];
  return `soma-export-${day ?? 'data'}.json`;
}
