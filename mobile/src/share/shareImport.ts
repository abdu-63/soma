import {
  MAX_PROGRAM_NAME_LENGTH,
  MAX_USER_PROGRAMS,
  PRESET_PROGRAMS,
  PROGRAM_ERRORS,
  customProgramSchema,
} from '@/domain';
import type { CustomProgram, CustomProgramSession, ProgramOperationResult } from '@/domain';

import { SHARE_PAYLOAD_ERRORS, parseSharePayload } from './sharePayload';

function nextImportedProgramId(programs: readonly CustomProgram[], now: number): string {
  const taken = new Set(programs.map((program) => program.id));
  const base = `prog-${Math.max(0, Math.floor(now)).toString(36)}`;
  if (!taken.has(base)) return base;
  let suffix = 2;
  while (taken.has(`${base}-${suffix}`)) suffix += 1;
  return `${base}-${suffix}`;
}

function withImportSuffix(name: string, suffix: string): string {
  const candidate = `${name} ${suffix}`;
  if (candidate.length <= MAX_PROGRAM_NAME_LENGTH) return candidate;
  const available = Math.max(1, MAX_PROGRAM_NAME_LENGTH - suffix.length - 1);
  const base = name.slice(0, available).trimEnd();
  return `${base} ${suffix}`.slice(0, MAX_PROGRAM_NAME_LENGTH);
}

/**
 * Nom du programme importé : repris tel quel s'il est libre, sinon suffixé
 * « (2) », « (3) »… en évitant les programmes existants et le prédéfini.
 */
export function uniqueImportedProgramName(
  sourceName: string,
  programs: readonly CustomProgram[]
): string {
  const taken = new Set<string>(PRESET_PROGRAMS.map((preset) => preset.name.trim().toLowerCase()));
  for (const program of programs) {
    taken.add(program.name.trim().toLowerCase());
  }
  const trimmed = sourceName.trim().slice(0, MAX_PROGRAM_NAME_LENGTH);
  if (!taken.has(trimmed.toLowerCase())) return trimmed;
  for (let index = 2; index < 1000; index += 1) {
    const candidate = withImportSuffix(trimmed, `(${index})`);
    if (!taken.has(candidate.trim().toLowerCase())) return candidate;
  }
  return withImportSuffix(trimmed, '(1000)');
}

/**
 * Construit un nouveau programme personnalisé local à partir d'un instantané
 * partagé : nouvel identifiant, séances/exercices avec identifiants locaux
 * (`session-N`, `ex-N`), nom suffixé en cas de collision, validation
 * `customProgramSchema` et limite de 20 programmes personnalisés. Les
 * programmes existants ne sont jamais modifiés.
 */
export function buildImportedProgram(
  programs: readonly CustomProgram[],
  rawPayload: unknown,
  now: number = Date.now()
): ProgramOperationResult {
  if (programs.length >= MAX_USER_PROGRAMS) {
    return { ok: false, error: PROGRAM_ERRORS.maxPrograms };
  }
  const parsed = parseSharePayload(rawPayload);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  const payload = parsed.payload;

  const sessions: CustomProgramSession[] = payload.sessions.map((session, sessionIndex) => ({
    id: `session-${sessionIndex + 1}`,
    name: session.name,
    exercises: session.exercises.map((exercise, exerciseIndex) => ({
      id: `ex-${exerciseIndex + 1}`,
      exerciseId: exercise.exerciseId,
      sets: exercise.sets,
      reps: exercise.reps,
      rest: exercise.rest,
    })),
  }));

  const candidate: CustomProgram = {
    id: nextImportedProgramId(programs, now),
    name: uniqueImportedProgramName(payload.programName, programs),
    sessions,
    createdAt: now,
    updatedAt: now,
  };
  const validated = customProgramSchema.safeParse(candidate);
  if (!validated.success) {
    return { ok: false, error: SHARE_PAYLOAD_ERRORS.invalid };
  }
  return { ok: true, programs: [...programs, validated.data], program: validated.data };
}
