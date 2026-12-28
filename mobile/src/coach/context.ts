import { CATALOG, PRESET_PROGRAM_ID, PRESET_PROGRAMS, findResolvedProgram } from '@/domain';
import type { AppState, Exercise, WorkoutLog } from '@/domain';

import { COACH_CONTEXT_LIMITS, type CoachCatalogEntry, type CoachContext } from './types';

function cleanInline(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function clip(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value;
  if (maxLength <= 1) return value.slice(0, maxLength);
  return `${value.slice(0, maxLength - 1).trimEnd()}…`;
}

function formatDay(timestampMs: number): string {
  const date = new Date(timestampMs);
  if (Number.isNaN(date.getTime())) return '—';
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function buildProgramsSummary(state: AppState, activeName: string): string {
  const active =
    findResolvedProgram(state.selectedProgramId, state.programs) ??
    findResolvedProgram(PRESET_PROGRAM_ID, state.programs);
  const activeLines: string[] = [`Actif : ${cleanInline(active?.name ?? activeName)}`];
  for (const session of (active?.sessions ?? []).slice(0, 10)) {
    const sessionName = cleanInline(session.name).slice(0, 60);
    const exercises = session.exercises
      .slice(0, 15)
      .map(
        (exercise) => `${exercise.exerciseId} ${exercise.sets}x${exercise.reps} r${exercise.rest}s`
      )
      .join(', ');
    activeLines.push(`- ${sessionName} : ${exercises.length > 0 ? exercises : 'vide'}`);
  }
  const otherPresets = PRESET_PROGRAMS.filter((preset) => preset.id !== active?.id).map(
    (preset) => `${cleanInline(preset.name).slice(0, 60)} (${preset.sessions.length} séances)`
  );
  const others = [
    ...otherPresets,
    ...state.programs
      .filter((program) => program.id !== active?.id)
      .slice(0, COACH_CONTEXT_LIMITS.otherPrograms)
      .map(
        (program) =>
          `${cleanInline(program.name).slice(0, 60)} (${program.sessions.length} séance${
            program.sessions.length > 1 ? 's' : ''
          })`
      ),
  ].slice(0, COACH_CONTEXT_LIMITS.otherPrograms);
  if (others.length > 0) {
    activeLines.push(`Autres programmes : ${others.join(', ')}`);
  }
  return clip(activeLines.join('\n'), COACH_CONTEXT_LIMITS.programsSummary);
}

function buildHistorySummary(history: readonly WorkoutLog[], nowMs: number): string {
  if (history.length === 0) {
    return 'Aucune séance terminée : l’utilisateur débute.';
  }
  const sorted = [...history].sort((a, b) => b.finishedAt - a.finishedAt);
  const totalSets = sorted.reduce((total, log) => total + (Number(log.setsDone) || 0), 0);
  const weekAgo = nowMs - 7 * 24 * 60 * 60 * 1000;
  const last7 = sorted.filter((log) => log.finishedAt >= weekAgo && log.finishedAt <= nowMs).length;
  const lines = [
    `Total séances : ${sorted.length}`,
    `Séries validées : ${totalSets}`,
    `Séances 7 derniers jours : ${last7}`,
    'Dernières séances :',
  ];
  for (const log of sorted.slice(0, COACH_CONTEXT_LIMITS.recentHistoryEntries)) {
    lines.push(
      `- ${formatDay(log.finishedAt)} ${cleanInline(log.programName).slice(0, 40)} / ${cleanInline(
        log.sessionName
      ).slice(0, 40)} : ${log.setsDone}/${log.setsTotal} séries, ${Math.max(
        0,
        Math.round(log.durationSec / 60)
      )} min, ${log.exercisesDone}/${log.exercisesTotal} exercices`
    );
  }
  return clip(lines.join('\n'), COACH_CONTEXT_LIMITS.historySummary);
}

function buildCatalog(catalog: readonly Exercise[]): CoachCatalogEntry[] {
  return catalog.slice(0, COACH_CONTEXT_LIMITS.catalogEntries).map((exercise) => ({
    id: clip(cleanInline(exercise.id), 64),
    name: clip(cleanInline(exercise.name), COACH_CONTEXT_LIMITS.catalogName),
    muscles: clip(cleanInline(exercise.muscles), COACH_CONTEXT_LIMITS.catalogMuscles),
  }));
}

export interface BuildCoachContextOptions {
  catalog?: readonly Exercise[];
  now?: number;
}

/**
 * Construit le contexte transmis à l'Edge Function : programme actif résumé,
 * autres programmes (noms), historique résumé (volumes + 5 dernières séances)
 * et catalogue (ids + noms + muscles). Tout est borné et sans donnée d'identité.
 */
export function buildCoachContext(
  state: AppState,
  options: BuildCoachContextOptions = {}
): CoachContext {
  const active =
    findResolvedProgram(state.selectedProgramId, state.programs) ??
    findResolvedProgram(PRESET_PROGRAM_ID, state.programs);
  const activeProgramName = clip(
    cleanInline(active?.name ?? ''),
    COACH_CONTEXT_LIMITS.activeProgramName
  );
  const nowMs = options.now ?? Date.now();
  return {
    activeProgramName: activeProgramName.length > 0 ? activeProgramName : null,
    programsSummary: buildProgramsSummary(state, activeProgramName || 'Programme'),
    historySummary: buildHistorySummary(state.history, nowMs),
    catalog: buildCatalog(options.catalog ?? CATALOG),
  };
}

/** Borne défensivement un contexte déjà construit avant l'envoi réseau. */
export function boundCoachContext(context: CoachContext): CoachContext {
  const activeProgramName =
    context.activeProgramName === null
      ? null
      : clip(cleanInline(context.activeProgramName), COACH_CONTEXT_LIMITS.activeProgramName);
  return {
    activeProgramName: activeProgramName && activeProgramName.length > 0 ? activeProgramName : null,
    programsSummary: clip(
      context.programsSummary.replace(/\s+/g, ' ').trim(),
      COACH_CONTEXT_LIMITS.programsSummary
    ),
    historySummary: clip(
      context.historySummary.replace(/\s+/g, ' ').trim(),
      COACH_CONTEXT_LIMITS.historySummary
    ),
    catalog: context.catalog.slice(0, COACH_CONTEXT_LIMITS.catalogEntries).map((item) => ({
      id: clip(cleanInline(item.id), 64),
      name: clip(cleanInline(item.name), COACH_CONTEXT_LIMITS.catalogName),
      muscles: clip(cleanInline(item.muscles), COACH_CONTEXT_LIMITS.catalogMuscles),
    })),
  };
}
