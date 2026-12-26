/* eslint-env jest */
import { createHash } from 'node:crypto';

import type { Session } from '@supabase/supabase-js';

import type {
  CloudResult,
  ShareCloudClient,
  ShareCreateInput,
  ShareCreateResponse,
  ShareImportRow,
  ShareResolveResponse,
  ShareRowRecord,
} from '@/cloud';
import type { SharePayload } from '@/share';
import { sharePayloadSchema } from '@/share';

export interface FakeShareRow {
  id: string;
  owner_id: string;
  token_hash: string;
  program_key: string | null;
  program_name: string;
  payload: SharePayload;
  created_at: string;
  expires_at: string | null;
  revoked_at: string | null;
}

export interface FakeShareImportRow {
  id: string;
  share_id: string;
  user_id: string;
  source_program_name: string | null;
  imported_at: string;
}

export interface FakeShareState {
  shares: FakeShareRow[];
  imports: FakeShareImportRow[];
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export const SAMPLE_PAYLOAD: SharePayload = {
  version: 1,
  programName: 'Programme partagé',
  sessions: [
    {
      name: 'Séance A',
      exercises: [
        { exerciseId: 'squat', sets: 4, reps: '8', rest: 120 },
        { exerciseId: 'pompes', sets: 3, reps: '10-12', rest: 60 },
      ],
    },
    {
      name: 'Séance B',
      exercises: [{ exerciseId: 'tractions-pronation', sets: 3, reps: '8', rest: 90 }],
    },
  ],
};

/**
 * Faux client de partage en mémoire, sans réseau. Comme le serveur réel, il ne
 * stocke JAMAIS le jeton en clair : seul `token_hash` (SHA-256) est conservé.
 */
export function createFakeShareCloud(options: { userId?: string | null; now?: () => number } = {}) {
  let userId: string | null = options.userId === undefined ? 'user-1' : options.userId;
  let now = options.now ?? (() => Date.now());
  let sequence = 0;
  const nextId = (prefix: string): string => {
    sequence += 1;
    return `${prefix}-${sequence}`;
  };
  const state: FakeShareState = { shares: [], imports: [] };

  const getSession = jest.fn(async () => ({
    data: {
      session: (userId ? { user: { id: userId } } : null) as unknown as Session | null,
    },
    error: null,
  }));

  const findActiveShareByHash = (hash: string): FakeShareRow | null => {
    const share = state.shares.find((row) => row.token_hash === hash);
    if (!share) return null;
    if (share.revoked_at !== null) return null;
    if (share.expires_at !== null && Date.parse(share.expires_at) <= now()) return null;
    return share;
  };

  const createShare = jest.fn(
    async (input: ShareCreateInput): Promise<CloudResult<ShareCreateResponse>> => {
      if (!userId) {
        return {
          data: null,
          error: { code: '42501', message: 'Authentification requise pour partager un programme' },
        };
      }
      sequence += 1;
      const token = sequence.toString(16).padStart(32, '0');
      const id = nextId('share');
      const createdAt = new Date(now()).toISOString();
      const row: FakeShareRow = {
        id,
        owner_id: userId,
        token_hash: sha256Hex(token),
        program_key: input.programKey,
        program_name: input.payload.programName,
        payload: input.payload,
        created_at: createdAt,
        expires_at: input.expiresAt,
        revoked_at: null,
      };
      state.shares.push(row);
      const response: ShareCreateResponse = {
        shareId: id,
        token,
        programName: row.program_name,
        programKey: row.program_key,
        createdAt,
        expiresAt: row.expires_at,
      };
      return { data: response, error: null };
    }
  );

  const resolveShare = jest.fn(
    async (token: string): Promise<CloudResult<ShareResolveResponse>> => {
      const share = findActiveShareByHash(sha256Hex(token));
      if (!share) {
        return {
          data: null,
          error: {
            code: '22023',
            message: 'Lien de partage introuvable, expiré ou révoqué',
          },
        };
      }
      const response: ShareResolveResponse = {
        shareId: share.id,
        programName: share.program_name,
        payload: share.payload,
        createdAt: share.created_at,
        expiresAt: share.expires_at,
      };
      return { data: response, error: null };
    }
  );

  const revokeShare = jest.fn(async (shareId: string): Promise<CloudResult<boolean>> => {
    if (!userId) {
      return {
        data: null,
        error: { code: '42501', message: 'Authentification requise pour révoquer un partage' },
      };
    }
    const share = state.shares.find((row) => row.id === shareId);
    if (!share || share.owner_id !== userId || share.revoked_at !== null) {
      return { data: false, error: null };
    }
    share.revoked_at = new Date(now()).toISOString();
    return { data: true, error: null };
  });

  const listOwnShares = jest.fn(
    async (programKey?: string | null): Promise<CloudResult<ShareRowRecord[]>> => {
      if (!userId) {
        return {
          data: null,
          error: { code: '42501', message: 'permission denied for table shares' },
        };
      }
      const rows: ShareRowRecord[] = state.shares
        .filter((row) => row.owner_id === userId)
        .filter((row) => !programKey || row.program_key === programKey)
        .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
        .map((row) => ({
          id: row.id,
          program_key: row.program_key,
          program_name: row.program_name,
          created_at: row.created_at,
          expires_at: row.expires_at,
          revoked_at: row.revoked_at,
        }));
      return { data: rows, error: null };
    }
  );

  const recordShareImport = jest.fn(async (token: string): Promise<CloudResult<ShareImportRow>> => {
    if (!userId) {
      return {
        data: null,
        error: { code: '42501', message: 'Authentification requise pour enregistrer un import' },
      };
    }
    const share = findActiveShareByHash(sha256Hex(token));
    if (!share) {
      return {
        data: null,
        error: { code: '22023', message: 'Lien de partage introuvable, expiré ou révoqué' },
      };
    }
    let existing = state.imports.find((row) => row.share_id === share.id && row.user_id === userId);
    if (!existing) {
      existing = {
        id: nextId('import'),
        share_id: share.id,
        user_id: userId,
        source_program_name: share.program_name,
        imported_at: new Date(now()).toISOString(),
      };
      state.imports.push(existing);
    }
    const response: ShareImportRow = {
      shareId: existing.share_id,
      importedAt: existing.imported_at,
    };
    return { data: response, error: null };
  });

  const getShareImport = jest.fn(
    async (shareId: string): Promise<CloudResult<ShareImportRow | null>> => {
      if (!userId) return { data: null, error: null };
      const existing = state.imports.find(
        (row) => row.share_id === shareId && row.user_id === userId
      );
      if (!existing) return { data: null, error: null };
      const response: ShareImportRow = {
        shareId: existing.share_id,
        importedAt: existing.imported_at,
      };
      return { data: response, error: null };
    }
  );

  const purgeShares = jest.fn(async (): Promise<CloudResult<number>> => {
    if (!userId) {
      return {
        data: null,
        error: { code: '42501', message: 'Authentification requise pour purger les partages' },
      };
    }
    const cutoff = now() - 30 * 86_400_000;
    const removed = new Set<string>();
    state.shares = state.shares.filter((row) => {
      if (row.owner_id !== userId) return true;
      const revokedOld = row.revoked_at !== null && Date.parse(row.revoked_at) < cutoff;
      const expiredOld =
        row.revoked_at === null && row.expires_at !== null && Date.parse(row.expires_at) < cutoff;
      if (revokedOld || expiredOld) {
        removed.add(row.id);
        return false;
      }
      return true;
    });
    if (removed.size > 0) {
      state.imports = state.imports.filter((row) => !removed.has(row.share_id));
    }
    return { data: removed.size, error: null };
  });

  const client: ShareCloudClient = {
    auth: { getSession },
    createShare,
    resolveShare,
    revokeShare,
    listOwnShares,
    recordShareImport,
    getShareImport,
    purgeShares,
  };

  /** Insère un partage directement dans l'état (pour tester resolution/révocation/expiration). */
  const seedShare = (
    input: {
      ownerId?: string;
      payload?: SharePayload;
      programKey?: string | null;
      expiresAt?: string | null;
      revokedAt?: string | null;
      createdAt?: string;
      token?: string;
    } = {}
  ): { shareId: string; token: string; row: FakeShareRow } => {
    sequence += 1;
    const token = input.token ?? sequence.toString(16).padStart(32, 'a');
    const row: FakeShareRow = {
      id: nextId('share'),
      owner_id: input.ownerId ?? 'user-1',
      token_hash: sha256Hex(token),
      program_key: input.programKey ?? null,
      program_name: (input.payload ?? SAMPLE_PAYLOAD).programName,
      payload: input.payload ?? SAMPLE_PAYLOAD,
      created_at: input.createdAt ?? new Date(now()).toISOString(),
      expires_at: input.expiresAt === undefined ? null : input.expiresAt,
      revoked_at: input.revokedAt ?? null,
    };
    state.shares.push(row);
    return { shareId: row.id, token, row };
  };

  return {
    client,
    state,
    mocks: {
      getSession,
      createShare,
      resolveShare,
      revokeShare,
      listOwnShares,
      recordShareImport,
      getShareImport,
      purgeShares,
    },
    seedShare,
    setUserId: (next: string | null) => {
      userId = next;
    },
    setNow: (next: () => number) => {
      now = next;
    },
    now: () => now(),
  };
}

export function isPayloadValid(payload: unknown): boolean {
  return sharePayloadSchema.safeParse(payload).success;
}
