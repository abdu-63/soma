import { accountCloudService } from '@/cloud/accountCloudService';
import { defaultShareCloudClient } from '@/cloud/shareClient';

import { ShareService } from './shareService';

export {
  SHARE_DEFAULT_TTL_DAYS,
  SHARE_ERRORS,
  SHARE_MAX_ACTIVE_SHARES,
  SHARE_MAX_TTL_DAYS,
  SHARE_PURGE_RETENTION_DAYS,
  ShareService,
  shareStatusLabel,
  type CompleteImportResult,
  type CreateShareResult,
  type ListSharesResult,
  type ResolveShareResult,
  type RevokeProgramSharesResult,
  type RevokeShareResult,
  type ShareAccessState,
  type ShareFailure,
  type ShareFailureCode,
  type ShareImportPreview,
  type ShareLink,
  type ShareServiceOptions,
  type ShareStatus,
  type ShareSummary,
} from './shareService';
export {
  SHARE_IMPORT_STORAGE_KEY,
  clearLocalShareImports,
  loadLocalShareImport,
  loadLocalShareImports,
  parseLocalShareImports,
  saveLocalShareImport,
  type LocalShareImportRecord,
  type LocalShareImports,
} from './shareStore';
export {
  SHARE_LINK_PATH,
  SHARE_SCHEME_PREFIX,
  buildSchemeShareLink,
  buildShareLink,
  extractShareToken,
  parseShareUrl,
  resolveShareRouteToken,
} from './shareLinks';
export {
  SHARE_MAX_PAYLOAD_BYTES,
  SHARE_PAYLOAD_ERRORS,
  SHARE_PAYLOAD_VERSION,
  SHARE_SERVER_MAX_PAYLOAD_BYTES,
  buildShareMessage,
  buildSharePayload,
  buildSharePreviewDetails,
  formatShareCode,
  normalizeShareToken,
  parseSharePayload,
  sharePayloadSchema,
  utf8ByteLength,
  type BuildSharePayloadResult,
  type ParseSharePayloadResult,
  type SharePayload,
  type SharePayloadExercise,
  type SharePayloadSession,
  type SharePreviewDetails,
  type SharePreviewExercise,
  type SharePreviewSession,
  type ShareProgramSource,
} from './sharePayload';
export { buildImportedProgram, uniqueImportedProgramName } from './shareImport';
export {
  startShareLinkListener,
  type ShareLinkListener,
  type ShareLinkListenerDeps,
} from './shareDeepLink';

/** Instance partagée par les écrans : client Supabase réel et resync consentement P1.5. */
export const shareService = new ShareService(defaultShareCloudClient, {
  syncPendingConsent: async () => {
    await accountCloudService.syncPendingConsentForCurrentUser();
  },
});
