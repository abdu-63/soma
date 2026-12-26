import { z } from 'zod';

/** Longueur maximale d'un message utilisateur (alignée sur l'app mobile). */
export const MAX_MESSAGE_LENGTH = 2000;
/** Bornes d'une proposition de séance (alignées sur le domaine mobile P2.3). */
export const MAX_PROPOSAL_EXERCISES = 15;
export const MIN_PROPOSAL_EXERCISES = 1;
export const MAX_PROPOSAL_SETS = 10;
export const MAX_PROPOSAL_REPS_LENGTH = 30;
export const MAX_PROPOSAL_REST_SEC = 300;
export const MAX_CONTEXT_CATALOG = 60;

export const coachContextSchema = z.strictObject({
  activeProgramName: z.string().trim().max(80).nullable().optional(),
  programsSummary: z.string().max(2000).optional(),
  historySummary: z.string().max(1200).optional(),
  catalog: z
    .array(
      z.strictObject({
        id: z.string().trim().min(1).max(64),
        name: z.string().trim().min(1).max(80),
        muscles: z.string().trim().max(120).optional(),
      })
    )
    .max(MAX_CONTEXT_CATALOG)
    .optional(),
});

export const coachRequestSchema = z.strictObject({
  conversationId: z.string().uuid().nullable().optional(),
  message: z.string().trim().min(1).max(MAX_MESSAGE_LENGTH),
  context: coachContextSchema.optional(),
});

export type CoachRequest = z.infer<typeof coachRequestSchema>;
export type CoachContext = z.infer<typeof coachContextSchema>;

export const proposalExerciseSchema = z.strictObject({
  exerciseId: z.string().trim().min(1).max(64),
  sets: z.number().int().min(1).max(MAX_PROPOSAL_SETS),
  reps: z.union([
    z.string().trim().min(1).max(MAX_PROPOSAL_REPS_LENGTH),
    z
      .number()
      .int()
      .min(1)
      .max(MAX_PROPOSAL_REPS_LENGTH)
      .transform((value) => String(value)),
  ]),
  rest: z.number().int().min(0).max(MAX_PROPOSAL_REST_SEC),
});

export const sessionProposalSchema = z
  .strictObject({
    type: z.literal('program_session_proposal'),
    name: z.string().trim().min(1).max(60),
    exercises: z
      .array(proposalExerciseSchema)
      .min(MIN_PROPOSAL_EXERCISES)
      .max(MAX_PROPOSAL_EXERCISES),
  })
  .superRefine((proposal, ctx) => {
    const seen = new Set<string>();
    proposal.exercises.forEach((exercise, index) => {
      if (seen.has(exercise.exerciseId)) {
        ctx.addIssue({
          code: 'custom',
          message: 'Exercice dupliqué dans la proposition de séance',
          path: ['exercises', index, 'exerciseId'],
        });
      }
      seen.add(exercise.exerciseId);
    });
  });

export type SessionProposal = z.infer<typeof sessionProposalSchema>;

export interface CoachModelOutput {
  message: string;
  proposal: SessionProposal | null;
  /** Vrai si le modèle a fourni une proposition non nulle mais rejetée. */
  proposalInvalid: boolean;
}

export type ProposalValidationResult =
  | { ok: true; proposal: SessionProposal }
  | { ok: false; reason: 'invalid' | 'unknown_exercise' };

/**
 * Valide une proposition de séance : schéma strict (bornes 1–15 exercices,
 * 1–10 séries, reps 1–30, repos 0–300, doublons refusés) puis appartenance de
 * chaque `exerciseId` au catalogue fourni par le client (aucun exercice inventé).
 */
export function validateSessionProposal(
  raw: unknown,
  catalogIds: Iterable<string> = []
): ProposalValidationResult {
  const parsed = sessionProposalSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, reason: 'invalid' };
  const allowed = new Set<string>(catalogIds);
  if (allowed.size === 0) return { ok: false, reason: 'unknown_exercise' };
  if (parsed.data.exercises.some((exercise) => !allowed.has(exercise.exerciseId))) {
    return { ok: false, reason: 'unknown_exercise' };
  }
  return { ok: true, proposal: parsed.data };
}

function asMessageString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  return trimmed.slice(0, 4000);
}

/**
 * Analyse la sortie JSON du fournisseur. Un objet sans `message` valide ou un
 * JSON mal formé renvoie `null` (le fournisseur suivant prend le relais). Une
 * proposition invalide (bornes, doublons, exercice hors catalogue) est ignorée
 * sans perdre le message texte.
 */
export function parseModelOutput(
  content: string,
  catalogIds: Iterable<string>
): CoachModelOutput | null {
  const trimmed = content.trim();
  if (trimmed.length === 0) return null;
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  const body = (fenced?.[1] ?? trimmed).trim();
  if (body.length === 0) return null;

  let parsed: unknown = null;
  try {
    parsed = JSON.parse(body);
  } catch {
    parsed = null;
  }

  if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const record = parsed as Record<string, unknown>;
    const message = asMessageString(record.message);
    if (!message) return null;
    const rawProposal = record.sessionProposal ?? record.proposal ?? null;
    let proposal: SessionProposal | null = null;
    let proposalInvalid = false;
    if (rawProposal !== null && rawProposal !== undefined) {
      const result = validateSessionProposal(rawProposal, catalogIds);
      if (result.ok) proposal = result.proposal;
      else proposalInvalid = true;
    }
    return { message, proposal, proposalInvalid };
  }

  // Un texte qui ressemble à du JSON mal formé est rejeté pour laisser la
  // bascule tester le second fournisseur ; un texte simple reste un message.
  if (body.startsWith('{') || body.startsWith('[') || parsed !== null) return null;
  return { message: body.slice(0, 4000), proposal: null, proposalInvalid: false };
}
