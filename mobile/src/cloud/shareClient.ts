import type { SupabaseClient } from '@supabase/supabase-js';

import { supabase } from '@/auth/supabase';
import type { SharePayload } from '@/share/sharePayload';

import { normalizeCloudError, type CloudResult, type CloudSessionResult } from './types';

export interface ShareCreateInput {
  payload: SharePayload;
  expiresAt: string | null;
  programKey: string | null;
}

export interface ShareCreateResponse {
  shareId: string;
  token: string;
  programName: string;
  programKey: string | null;
  createdAt: string;
  expiresAt: string | null;
}

export interface ShareResolveResponse {
  shareId: string;
  programName: string;
  payload: unknown;
  createdAt: string;
  expiresAt: string | null;
}

export interface ShareRowRecord {
  id: string;
  program_key: string | null;
  program_name: string;
  created_at: string;
  expires_at: string | null;
  revoked_at: string | null;
}

export interface ShareImportRow {
  shareId: string;
  importedAt: string;
}

/**
 * Sous-ensemble typé du client Supabase utilisé par le partage P4. Le client
 * réel est adapté par `createSupabaseShareClient` ; les tests injectent un faux
 * client sans réseau (le jeton n'y est stocké que haché, jamais en clair).
 */
export interface ShareCloudClient {
  auth: {
    getSession(): PromiseLike<CloudSessionResult>;
  };
  createShare(input: ShareCreateInput): Promise<CloudResult<ShareCreateResponse>>;
  resolveShare(token: string): Promise<CloudResult<ShareResolveResponse>>;
  revokeShare(shareId: string): Promise<CloudResult<boolean>>;
  listOwnShares(programKey?: string | null): Promise<CloudResult<ShareRowRecord[]>>;
  recordShareImport(token: string): Promise<CloudResult<ShareImportRow>>;
  getShareImport(shareId: string): Promise<CloudResult<ShareImportRow | null>>;
  /** Purge les liens révoqués/expirés du compte courant au-delà de la rétention (30 j). */
  purgeShares(): Promise<CloudResult<number>>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function asNullableString(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function parseCreateResponse(data: unknown): ShareCreateResponse | null {
  if (!isRecord(data)) return null;
  const shareId = asString(data.share_id);
  const token = asString(data.token);
  const programName = asString(data.program_name);
  const createdAt = asString(data.created_at);
  if (!shareId || !token || !programName || !createdAt) return null;
  return {
    shareId,
    token,
    programName,
    programKey: asNullableString(data.program_key),
    createdAt,
    expiresAt: asNullableString(data.expires_at),
  };
}

function parseResolveResponse(data: unknown): ShareResolveResponse | null {
  if (!isRecord(data)) return null;
  const shareId = asString(data.share_id);
  const programName = asString(data.program_name);
  const createdAt = asString(data.created_at);
  if (!shareId || !programName || !createdAt || !('payload' in data)) return null;
  return {
    shareId,
    programName,
    payload: data.payload,
    createdAt,
    expiresAt: asNullableString(data.expires_at),
  };
}

function parseImportResponse(data: unknown): ShareImportRow | null {
  if (!isRecord(data)) return null;
  const shareId = asString(data.share_id);
  const importedAt = asString(data.imported_at);
  if (!shareId || !importedAt) return null;
  return { shareId, importedAt };
}

function parseShareRow(data: unknown): ShareRowRecord | null {
  if (!isRecord(data)) return null;
  const id = asString(data.id);
  const programName = asString(data.program_name);
  const createdAt = asString(data.created_at);
  if (!id || !programName || !createdAt) return null;
  return {
    id,
    program_key: asNullableString(data.program_key),
    program_name: programName,
    created_at: createdAt,
    expires_at: asNullableString(data.expires_at),
    revoked_at: asNullableString(data.revoked_at),
  };
}

/** Adapte le client Supabase authentifié au contrat `ShareCloudClient`. */
export function createSupabaseShareClient(client: SupabaseClient): ShareCloudClient {
  const run = async <T>(
    operation: () => PromiseLike<{ data: unknown; error: unknown }>,
    pick: (data: unknown) => T | null
  ): Promise<CloudResult<T>> => {
    try {
      const { data, error } = await operation();
      const normalized = normalizeCloudError(error);
      if (normalized) return { data: null, error: normalized };
      return { data: pick(data), error: null };
    } catch (error) {
      return {
        data: null,
        error: normalizeCloudError(error) ?? { status: 0, message: 'Erreur réseau' },
      };
    }
  };

  return {
    auth: {
      async getSession() {
        try {
          const { data, error } = await client.auth.getSession();
          return {
            data: { session: data.session ?? null },
            error: normalizeCloudError(error),
          };
        } catch (error) {
          return {
            data: { session: null },
            error: normalizeCloudError(error) ?? { status: 0, message: 'Erreur réseau' },
          };
        }
      },
    },

    createShare(input) {
      return run(
        () =>
          client.rpc('soma_create_share', {
            p_payload: input.payload,
            p_expires_at: input.expiresAt,
            p_program_key: input.programKey,
          }),
        parseCreateResponse
      );
    },

    resolveShare(token) {
      return run(() => client.rpc('soma_resolve_share', { p_token: token }), parseResolveResponse);
    },

    revokeShare(shareId) {
      return run(
        () => client.rpc('soma_revoke_share', { p_share_id: shareId }),
        (data) => (typeof data === 'boolean' ? data : null)
      );
    },

    listOwnShares(programKey) {
      return run(
        () => {
          let query = client
            .from('shares')
            .select('id, program_key, program_name, created_at, expires_at, revoked_at')
            .order('created_at', { ascending: false });
          if (programKey) query = query.eq('program_key', programKey);
          return query;
        },
        (data) =>
          Array.isArray(data)
            ? data.map(parseShareRow).filter((row): row is ShareRowRecord => row !== null)
            : []
      );
    },

    recordShareImport(token) {
      return run(
        () => client.rpc('soma_record_share_import', { p_token: token }),
        parseImportResponse
      );
    },

    getShareImport(shareId) {
      return run(
        () =>
          client
            .from('share_imports')
            .select('share_id, imported_at')
            .eq('share_id', shareId)
            .maybeSingle(),
        (data) => {
          if (!isRecord(data)) return null;
          const id = asString(data.share_id);
          const importedAt = asString(data.imported_at);
          if (!id || !importedAt) return null;
          return { shareId: id, importedAt };
        }
      );
    },

    purgeShares() {
      return run(
        () => client.rpc('soma_purge_shares', { p_retention_days: 30 }),
        (data) => (typeof data === 'number' && Number.isInteger(data) && data >= 0 ? data : 0)
      );
    },
  };
}

/** Client cloud de partage par défaut, ou `null` si Supabase n'est pas configuré. */
export const defaultShareCloudClient: ShareCloudClient | null = supabase
  ? createSupabaseShareClient(supabase)
  : null;
