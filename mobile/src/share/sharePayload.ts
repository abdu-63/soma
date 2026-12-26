import { z } from 'zod';

import { findCatalogExercise } from '@/domain/catalog';
import {
  MAX_EXERCISE_REST_SEC,
  MAX_EXERCISE_REPS_LENGTH,
  MAX_EXERCISE_SETS,
  MAX_EXERCISES_PER_SESSION,
  MAX_PROGRAM_NAME_LENGTH,
  MAX_SESSION_NAME_LENGTH,
  MAX_SESSIONS_PER_PROGRAM,
} from '@/domain/types';

/** Version du format d'instantané partagé (payload figé). */
export const SHARE_PAYLOAD_VERSION = 1 as const;
/**
 * Taille maximale du payload sérialisé côté client (30 Ko), avec une marge sous
 * la contrainte serveur (32 Ko sur `payload::text` jsonb, espaces compris).
 */
export const SHARE_MAX_PAYLOAD_BYTES = 30_720;
/** Plafond serveur (contrainte SQL `shares_payload_size_check`, jsonb avec espaces). */
export const SHARE_SERVER_MAX_PAYLOAD_BYTES = 32_768;

export const SHARE_PAYLOAD_ERRORS = {
  empty: 'Ce programme ne contient aucun exercice du catalogue à partager.',
  invalid: 'Ce programme ne peut pas être partagé : contenu invalide.',
  tooLarge: 'Ce programme est trop volumineux pour être partagé (32 Ko maximum).',
} as const;

export interface SharePayloadExercise {
  exerciseId: string;
  sets: number;
  reps: string;
  rest: number;
}

export interface SharePayloadSession {
  name: string;
  exercises: SharePayloadExercise[];
}

export interface SharePayload {
  version: typeof SHARE_PAYLOAD_VERSION;
  programName: string;
  sessions: SharePayloadSession[];
}

/** Sous-ensemble d'un programme local (CustomProgram ou ResolvedProgram) partageable. */
export interface ShareProgramSource {
  id?: string;
  name: string;
  sessions: readonly {
    name: string;
    exercises: readonly {
      exerciseId: string;
      sets: number;
      reps: string;
      rest: number;
    }[];
  }[];
}

const sharePayloadExerciseSchema: z.ZodType<SharePayloadExercise> = z.object({
  // Un identifiant inconnu du catalogue local est accepté à la résolution : le
  // destinataire peut avoir un catalogue plus ancien (ou l'exercice a été retiré
  // depuis l'émission). L'import le conserve comme « Exercice retiré du catalogue »
  // (fallback du domaine, ligne jouable/remplaçable) au lieu de casser le lien.
  exerciseId: z.string().trim().min(1).max(64),
  sets: z.number().int().min(1).max(MAX_EXERCISE_SETS),
  reps: z.string().trim().min(1).max(MAX_EXERCISE_REPS_LENGTH),
  rest: z.number().int().min(0).max(MAX_EXERCISE_REST_SEC),
});

const sharePayloadSessionSchema: z.ZodType<SharePayloadSession> = z
  .object({
    name: z.string().trim().min(1).max(MAX_SESSION_NAME_LENGTH),
    exercises: z.array(sharePayloadExerciseSchema).max(MAX_EXERCISES_PER_SESSION),
  })
  .superRefine((session, ctx) => {
    const seen = new Set<string>();
    session.exercises.forEach((exercise, index) => {
      if (seen.has(exercise.exerciseId)) {
        ctx.addIssue({
          code: 'custom',
          message: 'Exercice dupliqué dans la séance',
          path: ['exercises', index, 'exerciseId'],
        });
      }
      seen.add(exercise.exerciseId);
    });
  });

export const sharePayloadSchema: z.ZodType<SharePayload> = z
  .object({
    version: z.literal(SHARE_PAYLOAD_VERSION),
    programName: z.string().trim().min(1).max(MAX_PROGRAM_NAME_LENGTH),
    sessions: z.array(sharePayloadSessionSchema).min(1).max(MAX_SESSIONS_PER_PROGRAM),
  })
  .superRefine((payload, ctx) => {
    const seen = new Set<string>();
    payload.sessions.forEach((session, index) => {
      const key = session.name.trim().toLowerCase();
      if (seen.has(key)) {
        ctx.addIssue({
          code: 'custom',
          message: 'Nom de séance dupliqué dans le programme',
          path: ['sessions', index, 'name'],
        });
      }
      seen.add(key);
    });
  });

/** Longueur en octets UTF-8 (sans dépendre de TextEncoder, absent de certains moteurs). */
export function utf8ByteLength(value: string): number {
  let bytes = 0;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      index += 1;
    } else bytes += 3;
  }
  return bytes;
}

export type ParseSharePayloadResult =
  { ok: true; payload: SharePayload } | { ok: false; error: string };

/** Valide un payload de partage (Zod + IDs catalogue + bornes + taille). */
export function parseSharePayload(raw: unknown): ParseSharePayloadResult {
  let rawBytes: number;
  try {
    rawBytes = utf8ByteLength(JSON.stringify(raw) ?? '');
  } catch {
    return { ok: false, error: SHARE_PAYLOAD_ERRORS.invalid };
  }
  if (rawBytes > SHARE_MAX_PAYLOAD_BYTES) {
    return { ok: false, error: SHARE_PAYLOAD_ERRORS.tooLarge };
  }
  const parsed = sharePayloadSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: SHARE_PAYLOAD_ERRORS.invalid };
  const payload: SharePayload = {
    version: parsed.data.version,
    programName: parsed.data.programName.trim(),
    sessions: parsed.data.sessions.map((session) => ({
      name: session.name.trim(),
      exercises: session.exercises.map((exercise) => ({
        exerciseId: exercise.exerciseId,
        sets: exercise.sets,
        reps: exercise.reps.trim(),
        rest: exercise.rest,
      })),
    })),
  };
  if (utf8ByteLength(JSON.stringify(payload)) > SHARE_MAX_PAYLOAD_BYTES) {
    return { ok: false, error: SHARE_PAYLOAD_ERRORS.tooLarge };
  }
  return { ok: true, payload };
}

export type BuildSharePayloadResult =
  { ok: true; payload: SharePayload } | { ok: false; error: string };

/**
 * Construit l'instantané figé d'un programme local : noms, séances dans l'ordre,
 * exercices résolus par identifiant du CATALOG (les exercices retirés du
 * catalogue sont ignorés), séries/reps/repos bornés, sans aucune donnée
 * personnelle ni identifiant local.
 */
export function buildSharePayload(program: ShareProgramSource): BuildSharePayloadResult {
  const sessions: SharePayloadSession[] = [];
  let totalExercises = 0;
  for (const session of program.sessions) {
    const seen = new Set<string>();
    const exercises: SharePayloadExercise[] = [];
    for (const exercise of session.exercises) {
      if (!findCatalogExercise(exercise.exerciseId)) continue;
      if (seen.has(exercise.exerciseId)) continue;
      seen.add(exercise.exerciseId);
      exercises.push({
        exerciseId: exercise.exerciseId,
        sets: exercise.sets,
        reps: exercise.reps.trim(),
        rest: exercise.rest,
      });
      totalExercises += 1;
    }
    sessions.push({ name: session.name.trim(), exercises });
  }

  if (totalExercises === 0) return { ok: false, error: SHARE_PAYLOAD_ERRORS.empty };

  const candidate = {
    version: SHARE_PAYLOAD_VERSION,
    programName: program.name.trim(),
    sessions,
  };
  const parsed = parseSharePayload(candidate);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  return { ok: true, payload: parsed.payload };
}

/** Normalise un jeton/code de partage : retire tirets et espaces, minuscules. */
export function normalizeShareToken(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/[\s-]+/g, '').toLowerCase();
  return /^[0-9a-f]{32}$/.test(cleaned) ? cleaned : null;
}

/** Code lisible affiché à l'utilisateur : même jeton regroupé par 4 en majuscules. */
export function formatShareCode(token: string): string {
  const normalized = normalizeShareToken(token);
  if (!normalized) return token.trim();
  return normalized.toUpperCase().replace(/(.{4})(?=.)/g, '$1-');
}

export function buildShareMessage(input: {
  programName: string;
  link: string;
  code: string;
}): string {
  return [
    `Programme « ${input.programName} » à importer en copie dans Soma.`,
    input.link,
    `Code de partage : ${input.code}`,
  ].join('\n');
}

export interface SharePreviewExercise {
  exerciseId: string;
  name: string;
  sets: number;
  reps: string;
  rest: number;
  inCatalog: boolean;
}

export interface SharePreviewSession {
  name: string;
  exercises: SharePreviewExercise[];
}

export interface SharePreviewDetails {
  sessions: SharePreviewSession[];
  sessionCount: number;
  exerciseCount: number;
  setCount: number;
  /** Nombre d'exercices absents du catalogue local (conservés avec fallback à l'import). */
  retiredExerciseCount: number;
}

/** Résout les noms du catalogue pour l'aperçu avant import (lecture seule). */
export function buildSharePreviewDetails(payload: SharePayload): SharePreviewDetails {
  let exerciseCount = 0;
  let setCount = 0;
  let retiredExerciseCount = 0;
  const sessions: SharePreviewSession[] = payload.sessions.map((session) => ({
    name: session.name,
    exercises: session.exercises.map((exercise) => {
      const catalogExercise = findCatalogExercise(exercise.exerciseId);
      exerciseCount += 1;
      setCount += exercise.sets;
      if (!catalogExercise) retiredExerciseCount += 1;
      return {
        exerciseId: exercise.exerciseId,
        name: catalogExercise?.name ?? 'Exercice retiré du catalogue',
        sets: exercise.sets,
        reps: exercise.reps,
        rest: exercise.rest,
        inCatalog: Boolean(catalogExercise),
      };
    }),
  }));
  return { sessions, sessionCount: sessions.length, exerciseCount, setCount, retiredExerciseCount };
}
