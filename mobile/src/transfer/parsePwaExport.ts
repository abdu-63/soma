import {
  ALL_SESSION_ID_VALUES,
  LEGACY_SCHEMA_VERSION_V2,
  MAX_HISTORY,
  SCHEMA_VERSION,
  appStateSchema,
  legacyAppStateV2Schema,
  mergeImportedPrograms,
  normalizeActiveWorkout,
  parseAppState,
} from '../domain';
import type { AppState, ImportedProgramsContext, ThemePreference } from '../domain';

/** Taille maximale acceptée pour un export collé (2 Mo de caractères). */
export const MAX_EXPORT_LENGTH = 2 * 1024 * 1024;

export type PwaExportProgramsMode = 'kept' | 'replaced';

export interface PwaExportSummary {
  sessions: number;
  hasActive: boolean;
  theme: ThemePreference;
  sound: boolean;
  /** Nombre de programmes personnalisés présents dans l'export. */
  programs: number;
  /** Les programmes personnalisés actuels sont conservés ou remplacés. */
  programsMode: PwaExportProgramsMode;
}

export interface PwaExportSuccess {
  ok: true;
  state: AppState;
  summary: PwaExportSummary;
  warnings: string[];
}

export type ParsePwaExportResult = PwaExportSuccess | { ok: false; error: string };

export const PWA_EXPORT_MESSAGES = {
  empty: 'L’export est vide.',
  invalidType: 'L’export est illisible.',
  tooLarge: 'Export trop volumineux (2 Mo maximum).',
  invalidJson: 'JSON invalide : vérifie que tu as collé tout le fichier.',
  unrecognized: 'Format non reconnu : ce fichier ne vient pas de Soma.',
  corrupted: 'Aucune donnée exploitable dans cet export : il est corrompu.',
  invalidV2: 'Export v2 invalide ou incomplet : il est corrompu.',
  invalidV3: 'Export v3 invalide ou incomplet : il est corrompu.',
  unexpected: 'Impossible d’analyser cet export.',
  badFileFormat: 'Format de fichier non pris en charge : choisis un fichier .json.',
  readFileFailed: 'Lecture du fichier impossible.',
} as const;

const LEGACY_KEYS = ['v', 'selectedSession', 'active', 'history', 'theme', 'soundOn'] as const;
const V2_KEYS = ['selectedSession', 'active', 'history', 'settings'] as const;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const THEMES: readonly unknown[] = ['auto', 'light', 'dark'];
const SESSIONS: readonly unknown[] = ALL_SESSION_ID_VALUES;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasOwn(record: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key);
}

function plural(count: number, singular: string, pluralForm: string): string {
  return `${count} ${count > 1 ? pluralForm : singular}`;
}

function buildSummary(state: AppState, exportedPrograms: number): PwaExportSummary {
  return {
    sessions: state.history.length,
    hasActive: state.active !== null,
    theme: state.settings.theme,
    sound: state.settings.sound,
    programs: exportedPrograms,
    programsMode: exportedPrograms > 0 ? 'replaced' : 'kept',
  };
}

function mergeWithCurrentPrograms(
  state: AppState,
  current: ImportedProgramsContext | undefined
): { state: AppState; exportedPrograms: number } {
  const exportedPrograms = state.programs.length;
  if (exportedPrograms === 0 && current) {
    return { state: mergeImportedPrograms(state, current), exportedPrograms };
  }
  return { state, exportedPrograms };
}

function parseLegacy(
  raw: Record<string, unknown>,
  now: number,
  current: ImportedProgramsContext | undefined
): PwaExportSuccess | { ok: false; error: string } {
  const parsedState = parseAppState(raw, now);
  const { state } = mergeWithCurrentPrograms(parsedState, current);
  const warnings: string[] = [];
  let substantiveProvided = false;
  let substantiveRecovered = false;
  let invalidFields = false;
  let validFieldProvided = false;

  if (hasOwn(raw, 'history')) {
    if (Array.isArray(raw.history)) {
      const rawCount = raw.history.length;
      const kept = state.history.length;
      if (rawCount > 0) substantiveProvided = true;
      if (kept > 0) substantiveRecovered = true;
      if (rawCount > kept) {
        const dropped = rawCount - kept;
        if (rawCount > MAX_HISTORY && kept === MAX_HISTORY) {
          warnings.push(
            `${plural(dropped, 'séance', 'séances')} au-delà des ${MAX_HISTORY} dernières ignorée${dropped > 1 ? 's' : ''}.`
          );
        } else {
          warnings.push(
            `${plural(dropped, 'séance illisible ignorée', 'séances illisibles ignorées')}.`
          );
        }
      }
    } else if (raw.history !== null && raw.history !== undefined) {
      substantiveProvided = true;
      warnings.push('Historique illisible ignoré.');
    } else if (raw.history === null) {
      warnings.push('Historique illisible ignoré.');
    }
  }

  if (hasOwn(raw, 'active') && raw.active !== null && raw.active !== undefined) {
    substantiveProvided = true;
    const normalized = normalizeActiveWorkout(raw.active, now);
    if (normalized === null) {
      warnings.push('Séance en cours illisible ignorée.');
    } else if (state.active === null) {
      warnings.push('Séance en cours déjà terminée ignorée.');
    } else {
      substantiveRecovered = true;
    }
  }

  if (hasOwn(raw, 'selectedSession')) {
    if (SESSIONS.includes(raw.selectedSession)) {
      validFieldProvided = true;
    } else {
      invalidFields = true;
      warnings.push('Séance sélectionnée illisible remplacée automatiquement.');
    }
  }

  if (hasOwn(raw, 'theme')) {
    if (THEMES.includes(raw.theme)) {
      validFieldProvided = true;
    } else {
      invalidFields = true;
      warnings.push('Thème illisible remplacé par Auto.');
    }
  }

  if (hasOwn(raw, 'soundOn')) {
    if (typeof raw.soundOn === 'boolean') {
      validFieldProvided = true;
    } else {
      invalidFields = true;
      warnings.push('Réglage du son illisible remplacé par Activé.');
    }
  }

  if (substantiveProvided && !substantiveRecovered) {
    return { ok: false, error: PWA_EXPORT_MESSAGES.corrupted };
  }
  if (!substantiveProvided && invalidFields && !validFieldProvided) {
    return { ok: false, error: PWA_EXPORT_MESSAGES.corrupted };
  }

  if (state.history.length === 0 && state.active === null) {
    warnings.push('Cet export ne contient aucune séance ni séance en cours.');
  }

  return {
    ok: true,
    state,
    summary: buildSummary(state, 0),
    warnings,
  };
}

/**
 * Analyse le contenu d'un export JSON Soma (PWA legacy `fullbody.v1` avec ou
 * sans `v`, état mobile v2 `schemaVersion: 2` ou v3 courant). Fonction pure :
 * aucune exception n'est propagée, une entrée invalide renvoie un message français.
 * Quand `current` est fourni et que l'export ne contient aucun programme, les
 * programmes personnalisés et la sélection actuels sont conservés et réconciliés.
 */
export function parsePwaExport(
  text: string,
  now: number = Date.now(),
  current?: ImportedProgramsContext
): ParsePwaExportResult {
  if (typeof text !== 'string') return { ok: false, error: PWA_EXPORT_MESSAGES.invalidType };
  if (text.length > MAX_EXPORT_LENGTH) return { ok: false, error: PWA_EXPORT_MESSAGES.tooLarge };

  const trimmed = text.trim();
  if (trimmed === '') return { ok: false, error: PWA_EXPORT_MESSAGES.empty };

  let forbiddenKey = false;
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed, (key, value) => {
      if (FORBIDDEN_KEYS.has(key)) {
        forbiddenKey = true;
        return undefined;
      }
      return value;
    });
  } catch {
    return { ok: false, error: PWA_EXPORT_MESSAGES.invalidJson };
  }
  if (forbiddenKey) return { ok: false, error: PWA_EXPORT_MESSAGES.unrecognized };
  if (!isRecord(parsed)) return { ok: false, error: PWA_EXPORT_MESSAGES.unrecognized };

  const keys = Object.keys(parsed);
  if (keys.length === 0) return { ok: false, error: PWA_EXPORT_MESSAGES.empty };

  try {
    if (hasOwn(parsed, 'schemaVersion')) {
      const version = parsed.schemaVersion;
      if (version === LEGACY_SCHEMA_VERSION_V2) {
        if (!V2_KEYS.some((key) => hasOwn(parsed, key))) {
          return { ok: false, error: PWA_EXPORT_MESSAGES.unrecognized };
        }
        const validation = legacyAppStateV2Schema.safeParse(parsed);
        if (!validation.success) {
          return { ok: false, error: PWA_EXPORT_MESSAGES.invalidV2 };
        }
        const merged = mergeWithCurrentPrograms(parseAppState(validation.data, now), current);
        return {
          ok: true,
          state: merged.state,
          summary: buildSummary(merged.state, merged.exportedPrograms),
          warnings: [],
        };
      }
      if (version !== SCHEMA_VERSION) {
        return { ok: false, error: PWA_EXPORT_MESSAGES.unrecognized };
      }
      if (!V2_KEYS.some((key) => hasOwn(parsed, key))) {
        return { ok: false, error: PWA_EXPORT_MESSAGES.unrecognized };
      }
      const validation = appStateSchema.safeParse(parsed);
      if (!validation.success) {
        // Export sans programmes mais rappels ciblant un programme local conservé :
        // revalide avec les programmes locaux, puis fusionne/réconcilie ensuite.
        const rawPrograms = Array.isArray(parsed.programs) ? parsed.programs : [];
        if (current && rawPrograms.length === 0) {
          const mergedRaw = {
            ...parsed,
            programs: current.programs,
            selectedProgramId: current.selectedProgramId,
            selectedProgramSessionId: current.selectedProgramSessionId,
          };
          if (appStateSchema.safeParse(mergedRaw).success) {
            const mergedState = parseAppState(mergedRaw, now);
            return {
              ok: true,
              state: mergedState,
              summary: buildSummary(mergedState, 0),
              warnings: [],
            };
          }
        }
        return { ok: false, error: PWA_EXPORT_MESSAGES.invalidV3 };
      }
      const merged = mergeWithCurrentPrograms(parseAppState(validation.data, now), current);
      return {
        ok: true,
        state: merged.state,
        summary: buildSummary(merged.state, merged.exportedPrograms),
        warnings: [],
      };
    }

    if (!LEGACY_KEYS.some((key) => hasOwn(parsed, key))) {
      return { ok: false, error: PWA_EXPORT_MESSAGES.unrecognized };
    }
    return parseLegacy(parsed, now, current);
  } catch {
    return { ok: false, error: PWA_EXPORT_MESSAGES.unexpected };
  }
}
