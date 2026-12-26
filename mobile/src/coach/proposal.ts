import { z } from 'zod';

import { CATALOG } from '@/domain';
import {
  MAX_EXERCISE_REST_SEC,
  MAX_EXERCISE_REPS_LENGTH,
  MAX_EXERCISE_SETS,
  MAX_EXERCISES_PER_SESSION,
  MAX_SESSION_NAME_LENGTH,
} from '@/domain/types';
import type { SessionSaveInput } from '@/domain';

export const COACH_PROPOSAL_ERRORS = {
  invalid: 'Proposition de séance ignorée : elle ne respecte pas les bornes ou le format attendu.',
  unknownExercise: 'Proposition de séance ignorée : un exercice est absent du catalogue.',
  duplicateExercise: 'Proposition de séance ignorée : un exercice est présent plusieurs fois.',
} as const;

export const coachSessionProposalSchema = z
  .strictObject({
    type: z.literal('program_session_proposal'),
    name: z.string().trim().min(1).max(MAX_SESSION_NAME_LENGTH),
    exercises: z
      .array(
        z.strictObject({
          exerciseId: z.string().trim().min(1).max(64),
          sets: z.number().int().min(1).max(MAX_EXERCISE_SETS),
          reps: z.union([
            z.string().trim().min(1).max(MAX_EXERCISE_REPS_LENGTH),
            z
              .number()
              .int()
              .min(1)
              .max(MAX_EXERCISE_REPS_LENGTH)
              .transform((value) => String(value)),
          ]),
          rest: z.number().int().min(0).max(MAX_EXERCISE_REST_SEC),
        })
      )
      .min(1)
      .max(MAX_EXERCISES_PER_SESSION),
  })
  .superRefine((proposal, ctx) => {
    const seen = new Set<string>();
    proposal.exercises.forEach((exercise, index) => {
      if (seen.has(exercise.exerciseId)) {
        ctx.addIssue({
          code: 'custom',
          message: COACH_PROPOSAL_ERRORS.duplicateExercise,
          path: ['exercises', index, 'exerciseId'],
        });
      }
      seen.add(exercise.exerciseId);
    });
  });

export type CoachSessionProposal = z.infer<typeof coachSessionProposalSchema>;

export type CoachProposalValidation =
  { ok: true; proposal: CoachSessionProposal } | { ok: false; reason: string };

/** Identifiants du catalogue local (seuls ids acceptés dans une proposition). */
export function coachCatalogIds(catalog: readonly { id: string }[] = CATALOG): Set<string> {
  return new Set(catalog.map((exercise) => exercise.id));
}

/**
 * Valide une proposition brute : schéma Zod strict (1–15 exercices, 1–10
 * séries, reps 1–30, repos 0–300, doublons refusés) puis appartenance de
 * chaque identifiant au catalogue local.
 */
export function validateCoachProposal(
  raw: unknown,
  catalogIds: ReadonlySet<string> = coachCatalogIds()
): CoachProposalValidation {
  const parsed = coachSessionProposalSchema.safeParse(raw);
  if (!parsed.success) {
    const hasDuplicateIssue = parsed.error.issues.some(
      (issue) => issue.message === COACH_PROPOSAL_ERRORS.duplicateExercise
    );
    return {
      ok: false,
      reason: hasDuplicateIssue
        ? COACH_PROPOSAL_ERRORS.duplicateExercise
        : COACH_PROPOSAL_ERRORS.invalid,
    };
  }
  const unknown = parsed.data.exercises.find((exercise) => !catalogIds.has(exercise.exerciseId));
  if (unknown) return { ok: false, reason: COACH_PROPOSAL_ERRORS.unknownExercise };
  return { ok: true, proposal: parsed.data };
}

export interface CoachMetadataProposalResult {
  proposal: CoachSessionProposal | null;
  /** Vrai si des métadonnées contenaient une proposition non nulle mais invalide. */
  invalid: boolean;
  reason: string | null;
}

/** Extrait et valide la proposition éventuelle stockée dans `metadata`. */
export function resolveCoachProposal(
  metadata: unknown,
  catalogIds: ReadonlySet<string> = coachCatalogIds()
): CoachMetadataProposalResult {
  if (typeof metadata !== 'object' || metadata === null || Array.isArray(metadata)) {
    return { proposal: null, invalid: false, reason: null };
  }
  const record = metadata as Record<string, unknown>;
  const raw = record.proposal;
  if (raw === null || raw === undefined) {
    if (record.proposalInvalid === true) {
      return { proposal: null, invalid: true, reason: COACH_PROPOSAL_ERRORS.invalid };
    }
    return { proposal: null, invalid: false, reason: null };
  }
  const validation = validateCoachProposal(raw, catalogIds);
  if (!validation.ok) {
    return { proposal: null, invalid: true, reason: validation.reason };
  }
  return { proposal: validation.proposal, invalid: false, reason: null };
}

/**
 * Convertit une proposition validée en brouillon pour l'écran d'édition de
 * séance existant (lignes neuves `ex-1…`, aucun enregistrement automatique).
 */
export function proposalToSessionDraft(proposal: CoachSessionProposal): SessionSaveInput {
  return {
    name: proposal.name.trim(),
    exercises: proposal.exercises.map((exercise, index) => ({
      id: `ex-${index + 1}`,
      exerciseId: exercise.exerciseId,
      sets: exercise.sets,
      reps: exercise.reps.trim(),
      rest: exercise.rest,
    })),
  };
}
