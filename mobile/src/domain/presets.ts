import { PPL_PROGRAM_SESSIONS } from './pplProgram';
import { PROGRAM, SESSION_IDS as PUSH_PULL_SESSION_IDS } from './program';
import {
  PRESET_PROGRAM_ID,
  PRESET_PROGRAM_NAME,
  PPL_PROGRAM_ID,
  PPL_PROGRAM_NAME,
  isPresetProgramId,
} from './types';
import type { PresetProgramId, ProgramSession, SessionId } from './types';

export interface PresetProgramDefinition {
  id: PresetProgramId;
  name: string;
  /** Note affichée sous la séance : fréquence conseillée, échauffement, repos. */
  note: string;
  sessions: readonly ProgramSession[];
}

const PUSH_PULL_SESSIONS: readonly ProgramSession[] = PUSH_PULL_SESSION_IDS.map(
  (sessionId) => PROGRAM[sessionId]
);

export const PRESET_PROGRAMS: readonly PresetProgramDefinition[] = [
  {
    id: PRESET_PROGRAM_ID,
    name: PRESET_PROGRAM_NAME,
    note: '4 séances par semaine, 5 min d’échauffement · repos 60–90 s (2–3 min sur les tractions)',
    sessions: PUSH_PULL_SESSIONS,
  },
  {
    id: PPL_PROGRAM_ID,
    name: PPL_PROGRAM_NAME,
    note: '3 jours : Push A · Pull A · Legs A — 6 jours : ajoute Push B · Pull B · Legs B · 5 min d’échauffement',
    sessions: PPL_PROGRAM_SESSIONS,
  },
];

export function presetDefinition(programId: unknown): PresetProgramDefinition | null {
  if (!isPresetProgramId(programId)) return null;
  return PRESET_PROGRAMS.find((program) => program.id === programId) ?? null;
}

export function presetProgramName(programId: unknown): string | null {
  return presetDefinition(programId)?.name ?? null;
}

export function presetProgramNote(programId: unknown): string | null {
  return presetDefinition(programId)?.note ?? null;
}

export function presetSessionIds(programId: unknown): readonly SessionId[] {
  const definition = presetDefinition(programId);
  return definition ? definition.sessions.map((session) => session.id) : [];
}

export function presetSession(programId: unknown, sessionId: unknown): ProgramSession | null {
  const definition = presetDefinition(programId);
  if (!definition || typeof sessionId !== 'string') return null;
  return definition.sessions.find((session) => session.id === sessionId) ?? null;
}

export function isPresetSessionFor(programId: unknown, sessionId: unknown): sessionId is SessionId {
  return presetSession(programId, sessionId) !== null;
}

/** Programme prédéfini auquel appartient une séance (identifiants de séance uniques). */
export function presetProgramIdForSession(sessionId: unknown): PresetProgramId | null {
  if (typeof sessionId !== 'string') return null;
  for (const definition of PRESET_PROGRAMS) {
    if (definition.sessions.some((session) => session.id === sessionId)) return definition.id;
  }
  return null;
}

/** Séance suivante dans le cycle du programme prédéfini (retour à la première après la dernière). */
export function nextPresetSessionIdFor(programId: unknown, sessionId: unknown): SessionId {
  const ids = presetSessionIds(programId);
  if (ids.length === 0) {
    return pushPullFirstSessionId();
  }
  const index = typeof sessionId === 'string' ? ids.indexOf(sessionId as SessionId) : -1;
  if (index < 0) return ids[0];
  return ids[(index + 1) % ids.length];
}

/** Badge court affiché dans l'anneau de séance (A–D pour Push / Pull, A–F par index pour PPL). */
export function presetSessionBadge(programId: unknown, sessionId: unknown): string {
  const ids = presetSessionIds(programId);
  const index = typeof sessionId === 'string' ? ids.indexOf(sessionId as SessionId) : -1;
  if (index < 0) return '•';
  if (programId === PPL_PROGRAM_ID) {
    return String.fromCharCode(65 + index);
  }
  return ids[index];
}

function pushPullFirstSessionId(): SessionId {
  return PUSH_PULL_SESSION_IDS[0];
}
