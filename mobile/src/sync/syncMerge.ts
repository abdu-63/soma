import type { CloudProgramAggregateRow, CloudUserSettingsRow, CloudWorkoutLogRow } from '@/cloud';
import {
  MAX_HISTORY,
  MAX_USER_PROGRAMS,
  PRESET_PROGRAM_ID,
  appStateSchema,
  reconcileProgramSelection,
  type AppState,
  type CustomProgram,
  type WorkoutLog,
} from '@/domain';

import {
  convertServerProgram,
  convertServerSettings,
  convertServerWorkoutLog,
  fingerprintLog,
  fingerprintProgram,
  fingerprintSettings,
  normalizeEntityKey,
} from './syncMapping';
import type { SyncOperation, SyncSnapshot, SyncUserState } from './syncTypes';

export interface RemoteSyncData {
  settings: CloudUserSettingsRow | null;
  programs: CloudProgramAggregateRow[];
  logs: CloudWorkoutLogRow[];
}

export type MergeRemoteResult =
  | {
      ok: true;
      state: AppState;
      snapshot: SyncSnapshot;
      pulled: number;
      /** Programmes dont le changement distant est différé (séance active). */
      deferredProgramKeys: string[];
    }
  | { ok: false };

function operationKey(op: Pick<SyncOperation, 'entity' | 'entityId'>): string {
  return `${op.entity}:${op.entityId}`;
}

function dirtyOperations(outbox: readonly SyncOperation[]): Map<string, SyncOperation> {
  const map = new Map<string, SyncOperation>();
  for (const operation of outbox) {
    map.set(operationKey(operation), operation);
  }
  return map;
}

function compareLogs(a: WorkoutLog, b: WorkoutLog): number {
  if (b.finishedAt !== a.finishedAt) return b.finishedAt - a.finishedAt;
  if (b.startedAt !== a.startedAt) return b.startedAt - a.startedAt;
  return a.id.localeCompare(b.id);
}

function sameSettings(a: AppState['settings'], b: AppState['settings']): boolean {
  return a.theme === b.theme && a.sound === b.sound;
}

function normalizeLogs(logs: WorkoutLog[]): { logs: WorkoutLog[]; changed: boolean } {
  const seen = new Set<string>();
  const deduped: WorkoutLog[] = [];
  for (const log of logs) {
    const key = normalizeEntityKey(log.id) ?? log.id;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(log);
  }
  const sorted = deduped.slice().sort(compareLogs).slice(0, MAX_HISTORY);
  const changed =
    sorted.length !== logs.length ||
    sorted.some((log, index) => {
      const original = logs[index];
      return !original || fingerprintLog(log) !== fingerprintLog(original);
    });
  return { logs: sorted, changed };
}

/**
 * Fusionne les données distantes (pull) dans l'état local :
 * - une entité locale dirty (upsert ou delete en attente) n'est jamais écrasée ;
 * - une entité non dirty est remplacée ou ajoutée (dédoublonnée par client_key) ;
 * - un tombstone distant retire l'entité locale si elle n'est pas dirty ;
 * - la séance active n'est jamais modifiée ; un programme ciblé par la séance
 *   active est conservé tel quel si le retrait casserait la séance en cours ;
 * - la sélection est réconciliée via le domaine quand un programme/séance
 *   sélectionné a disparu.
 */
export function mergeRemoteSyncData(
  current: AppState,
  sync: SyncUserState,
  remote: RemoteSyncData
): MergeRemoteResult {
  const dirty = dirtyOperations(sync.outbox);
  const dirtySettings = dirty.has('settings:settings');
  let settings = current.settings;
  let settingsChanged = false;
  let snapshotSettings: string | null = dirtySettings
    ? sync.snapshot.settings
    : fingerprintSettings(settings);
  let pushLocalSettings = false;

  if (remote.settings && !dirtySettings) {
    const legacyDefault =
      remote.settings.deleted_at === null &&
      remote.settings.theme === 'auto' &&
      remote.settings.sound === true &&
      remote.settings.revision <= 1;
    if (legacyDefault && sync.lastPulledAt === null) {
      // Compte neuf avant alignement serveur : le défaut historique
      // (auto/true, revision 1) ne doit pas écraser le thème local choisi.
      if (!sameSettings(settings, { theme: 'auto', sound: true })) {
        pushLocalSettings = true;
        snapshotSettings = null;
      }
    } else {
      const nextSettings = convertServerSettings(remote.settings);
      if (nextSettings) {
        if (!sameSettings(settings, nextSettings)) {
          settings = nextSettings;
          settingsChanged = true;
        }
        snapshotSettings = fingerprintSettings(nextSettings);
      }
    }
  }
  if (!dirtySettings && !pushLocalSettings) snapshotSettings = fingerprintSettings(settings);

  const programs: CustomProgram[] = current.programs.slice();
  const programSnapshot: Record<string, string> = { ...sync.snapshot.programs };
  const deferred = new Set<string>();
  let programsChanged = false;
  let pulled = 0;

  const activeProgramKey =
    current.active && current.active.programId !== PRESET_PROGRAM_ID
      ? normalizeEntityKey(current.active.programId)
      : null;
  const activeSessionId = current.active?.session ?? null;

  const findProgramIndex = (key: string): number =>
    programs.findIndex((program) => normalizeEntityKey(program.id) === key);

  for (const row of remote.programs) {
    const key = normalizeEntityKey(row.client_key ?? row.id);
    if (!key) continue;
    if (dirty.has(`program:${key}`)) continue;

    if (row.deleted_at !== null) {
      if (activeProgramKey === key) {
        deferred.add(key);
        continue;
      }
      const index = findProgramIndex(key);
      if (index >= 0) {
        programs.splice(index, 1);
        programsChanged = true;
        pulled += 1;
      }
      if (key in programSnapshot) delete programSnapshot[key];
      continue;
    }

    const index = findProgramIndex(key);
    const existing = index >= 0 ? programs[index] : undefined;
    if (!existing && programs.length >= MAX_USER_PROGRAMS) {
      // Limite de 20 programmes personnalisés : on écarte explicitement les
      // programmes distants en trop au lieu de faire échouer tout le merge.
      continue;
    }
    const converted = convertServerProgram(row, existing);
    if (!converted) continue;
    if (
      activeProgramKey === key &&
      activeSessionId !== null &&
      !converted.sessions.some((session) => session.id === activeSessionId)
    ) {
      deferred.add(key);
      continue;
    }
    if (existing) {
      if (fingerprintProgram(existing) !== fingerprintProgram(converted)) {
        programs[index] = converted;
        programsChanged = true;
      }
    } else {
      programs.push(converted);
      programsChanged = true;
    }
    programSnapshot[key] = fingerprintProgram(converted);
    pulled += 1;
  }

  for (const program of programs) {
    const key = normalizeEntityKey(program.id);
    if (!key) continue;
    if (!dirty.has(`program:${key}`)) programSnapshot[key] = fingerprintProgram(program);
  }

  const logs: WorkoutLog[] = current.history.slice();
  const logSnapshot: Record<string, string> = { ...sync.snapshot.logs };
  let logsChanged = false;

  for (const row of remote.logs) {
    const key = normalizeEntityKey(row.client_key ?? row.id);
    if (!key) continue;
    if (dirty.has(`log:${key}`)) continue;
    if (row.deleted_at !== null) {
      const index = logs.findIndex((log) => normalizeEntityKey(log.id) === key);
      if (index >= 0) {
        logs.splice(index, 1);
        logsChanged = true;
        pulled += 1;
      }
      if (key in logSnapshot) delete logSnapshot[key];
      continue;
    }
    const converted = convertServerWorkoutLog(row);
    if (!converted) continue;
    const index = logs.findIndex((log) => normalizeEntityKey(log.id) === key);
    if (index >= 0) {
      if (fingerprintLog(logs[index] ?? converted) !== fingerprintLog(converted)) {
        logs[index] = converted;
        logsChanged = true;
      }
    } else {
      logs.push(converted);
      logsChanged = true;
    }
    logSnapshot[key] = fingerprintLog(converted);
    pulled += 1;
  }

  const normalized = normalizeLogs(logs);
  const finalLogs = normalized.logs;
  if (normalized.changed) logsChanged = true;

  const presentLogKeys = new Set<string>();
  for (const log of finalLogs) {
    const key = normalizeEntityKey(log.id);
    if (!key) continue;
    presentLogKeys.add(key);
    if (!dirty.has(`log:${key}`)) logSnapshot[key] = fingerprintLog(log);
  }
  for (const key of Object.keys(logSnapshot)) {
    if (!presentLogKeys.has(key) && !dirty.has(`log:${key}`)) delete logSnapshot[key];
  }

  let selectedProgramId = current.selectedProgramId;
  let selectedProgramSessionId = current.selectedProgramSessionId;
  let selectionChanged = false;
  if (!current.active) {
    const selection = reconcileProgramSelection(
      programs,
      selectedProgramId,
      selectedProgramSessionId
    );
    if (
      selection.selectedProgramId !== selectedProgramId ||
      selection.selectedProgramSessionId !== selectedProgramSessionId
    ) {
      selectedProgramId = selection.selectedProgramId;
      selectedProgramSessionId = selection.selectedProgramSessionId;
      selectionChanged = true;
    }
  }

  const stateChanged = settingsChanged || programsChanged || logsChanged || selectionChanged;
  const candidate: AppState = stateChanged
    ? {
        ...current,
        settings,
        programs,
        history: finalLogs,
        selectedProgramId,
        selectedProgramSessionId,
      }
    : current;
  if (!appStateSchema.safeParse(candidate).success) return { ok: false };

  return {
    ok: true,
    state: candidate,
    pulled,
    deferredProgramKeys: Array.from(deferred).sort(),
    snapshot: {
      settings: snapshotSettings,
      programs: programSnapshot,
      logs: logSnapshot,
    },
  };
}
