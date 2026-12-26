import type { CloudProgramAggregateRow, CloudUserSettingsRow, CloudWorkoutLogRow } from '@/cloud';
import {
  MAX_HISTORY,
  MAX_USER_PROGRAMS,
  PRESET_PROGRAM_ID,
  appStateSchema,
  defaultReminderSettings,
  reconcileProgramSelection,
  reconcileReminderTarget,
  type AppState,
  type CustomProgram,
  type ReminderSettings,
  type WorkoutLog,
} from '@/domain';

import {
  buildProgramBaseFromRemote,
  convertServerProgram,
  convertServerReminders,
  convertServerSettings,
  convertServerWorkoutLog,
  fingerprintLog,
  fingerprintProgram,
  fingerprintSettings,
  normalizeEntityKey,
  sameReminderSettings,
} from './syncMapping';
import type { SyncBases, SyncOperation, SyncSnapshot, SyncUserState } from './syncTypes';

export interface RemoteSyncData {
  settings: CloudUserSettingsRow | null;
  programs: CloudProgramAggregateRow[];
  logs: CloudWorkoutLogRow[];
}

export interface MergeRemoteOptions {
  /**
   * Re-pull complet déclenché car `lastPulledAt` dépasse la rétention des
   * tombstones : les entités synchronisées absentes du serveur ont été
   * supprimées puis purgées et sont retirées localement (même si dirty).
   */
  purgeRecovery?: boolean;
}

export type MergeRemoteResult =
  | {
      ok: true;
      state: AppState;
      snapshot: SyncSnapshot;
      bases: SyncBases;
      pulled: number;
      conflicts: number;
      droppedOutboxKeys: string[];
      /** Programmes dont le changement distant est différé (séance active). */
      deferredProgramKeys: string[];
      /** false = serveur sans colonnes rappels (0008) : rappels exclus du snapshot. */
      settingsRemindersSupported: boolean;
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

function cloneBases(bases: SyncBases): SyncBases {
  const programs: SyncBases['programs'] = {};
  for (const [key, value] of Object.entries(bases.programs)) {
    programs[key] = {
      ...value,
      sessions: { ...value.sessions },
      exercises: { ...value.exercises },
    };
  }
  return {
    settings: bases.settings ? { ...bases.settings } : null,
    programs,
    logs: { ...bases.logs },
    syncedPrograms: { ...bases.syncedPrograms },
    syncedLogs: { ...bases.syncedLogs },
  };
}

/**
 * Fusionne les données distantes (pull) dans l'état local :
 * - une entité locale dirty (upsert ou delete en attente) n'est jamais écrasée,
 *   sauf en reprise après purge où la suppression distante gagne ;
 * - une entité non dirty est remplacée ou ajoutée (dédoublonnée par client_key) ;
 * - un tombstone distant retire l'entité locale si elle n'est pas dirty ;
 * - la séance active n'est jamais modifiée ; un programme ciblé par la séance
 *   active est conservé tel quel si le retrait casserait la séance en cours ;
 * - la sélection est réconciliée via le domaine quand un programme/séance
 *   sélectionné a disparu ;
 * - les versions de base (`revision`/`updated_at`/empreintes enfants) sont
 *   mémorisées pour le CAS et l'arbitrage des enfants non modifiés.
 */
export function mergeRemoteSyncData(
  current: AppState,
  sync: SyncUserState,
  remote: RemoteSyncData,
  options: MergeRemoteOptions = {}
): MergeRemoteResult {
  const purgeRecovery = options.purgeRecovery === true;
  const dirty = dirtyOperations(sync.outbox);
  const bases = cloneBases(sync.bases);
  let conflicts = 0;
  const droppedOutboxKeys: string[] = [];

  const dirtySettings = dirty.has('settings:settings');
  let settings = current.settings;
  let reminders: ReminderSettings = current.reminders;
  let settingsChanged = false;
  const wasRemindersUnsupported = sync.settingsRemindersSupported === false;
  const remindersSupported =
    remote.settings !== null
      ? remote.settings.remindersSupported !== false
      : !wasRemindersUnsupported;
  const snapshotSettingsFingerprint = (
    nextSettings: AppState['settings'],
    nextReminders: ReminderSettings
  ): string => fingerprintSettings(nextSettings, remindersSupported ? nextReminders : null);
  let snapshotSettings: string | null = dirtySettings
    ? sync.snapshot.settings
    : snapshotSettingsFingerprint(settings, reminders);
  let pushLocalSettings = false;

  if (remote.settings && !dirtySettings) {
    const legacyDefault =
      remote.settings.deleted_at === null &&
      remote.settings.theme === 'auto' &&
      remote.settings.sound === true &&
      remote.settings.revision <= 1;
    const convertedSettings = convertServerSettings(remote.settings);
    const convertedReminders = remindersSupported
      ? convertServerReminders(remote.settings)
      : reminders;
    if (legacyDefault && sync.lastPulledAt === null && bases.settings === null) {
      // Compte neuf avant alignement serveur : le défaut historique
      // (auto/true, revision 1) ne doit pas écraser les réglages locaux choisis.
      const settingsDiffer = !sameSettings(settings, { theme: 'auto', sound: true });
      const remindersDiffer =
        remindersSupported && !sameReminderSettings(reminders, convertedReminders);
      if (settingsDiffer || remindersDiffer) {
        pushLocalSettings = true;
        snapshotSettings = null;
      }
    } else if (convertedSettings) {
      if (remindersSupported) {
        const untouchedRemindersDefault =
          (remote.settings.revision <= 1 || wasRemindersUnsupported) &&
          sameReminderSettings(convertedReminders, defaultReminderSettings());
        const preserveLocalReminders =
          untouchedRemindersDefault && !sameReminderSettings(reminders, convertedReminders);
        if (preserveLocalReminders) {
          // Ligne `user_settings` créée par défaut (révision 1) ou serveur qui
          // vient de recevoir 0008 : les rappels locaux non désactivés ne
          // doivent pas être écrasés au pull.
          pushLocalSettings = true;
          snapshotSettings = null;
        }
        const nextReminders = preserveLocalReminders ? reminders : convertedReminders;
        if (!sameSettings(settings, convertedSettings)) {
          settings = convertedSettings;
          settingsChanged = true;
        }
        if (!sameReminderSettings(reminders, nextReminders)) {
          reminders = nextReminders;
          settingsChanged = true;
        }
        if (!pushLocalSettings) {
          snapshotSettings = snapshotSettingsFingerprint(convertedSettings, nextReminders);
        }
      } else {
        // Serveur legacy (sans migration 0008) : les rappels restent locaux et
        // hors du snapshot comparé ; seuls thème/son/fuseau se synchronisent.
        if (!sameSettings(settings, convertedSettings)) {
          settings = convertedSettings;
          settingsChanged = true;
        }
        if (!pushLocalSettings) {
          snapshotSettings = snapshotSettingsFingerprint(convertedSettings, reminders);
        }
      }
    }
    if (remote.settings.deleted_at === null) {
      bases.settings = {
        revision: remote.settings.revision,
        updatedAt: remote.settings.updated_at,
      };
    } else {
      bases.settings = null;
    }
  }
  if (!dirtySettings && !pushLocalSettings) {
    snapshotSettings = snapshotSettingsFingerprint(settings, reminders);
  }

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

  const remoteProgramKeys = new Set<string>();
  for (const row of remote.programs) {
    const key = normalizeEntityKey(row.client_key ?? row.id);
    if (!key) continue;
    remoteProgramKeys.add(key);

    if (row.deleted_at !== null && activeProgramKey === key) {
      deferred.add(key);
      continue;
    }
    if (dirty.has(`program:${key}`)) continue;

    if (row.deleted_at !== null) {
      const index = findProgramIndex(key);
      if (index >= 0) {
        programs.splice(index, 1);
        programsChanged = true;
        pulled += 1;
      }
      if (key in programSnapshot) delete programSnapshot[key];
      if (key in bases.programs) delete bases.programs[key];
      delete bases.syncedPrograms[key];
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
    bases.programs[key] = buildProgramBaseFromRemote(row);
    bases.syncedPrograms[key] = true;
    pulled += 1;
  }

  if (purgeRecovery) {
    const localProgramKeys = new Set<string>();
    for (const program of programs) {
      const key = normalizeEntityKey(program.id);
      if (!key) continue;
      localProgramKeys.add(key);
      if (remoteProgramKeys.has(key)) continue;
      if (activeProgramKey === key) {
        deferred.add(key);
        continue;
      }
      const wasSynced = key in bases.programs || bases.syncedPrograms[key] === true;
      if (!wasSynced) continue;
      if (dirty.has(`program:${key}`)) {
        // Tombstone purgé côté serveur pendant une longue période hors ligne :
        // la suppression distante gagne sur l'édition locale.
        conflicts += 1;
        droppedOutboxKeys.push(`program:${key}`);
      }
      const index = findProgramIndex(key);
      if (index >= 0) programs.splice(index, 1);
      delete programSnapshot[key];
      delete bases.programs[key];
      delete bases.syncedPrograms[key];
      programsChanged = true;
      pulled += 1;
    }
    for (const key of Object.keys(bases.programs)) {
      if (!localProgramKeys.has(key)) delete bases.programs[key];
    }
  }

  for (const program of programs) {
    const key = normalizeEntityKey(program.id);
    if (!key) continue;
    if (!dirty.has(`program:${key}`)) programSnapshot[key] = fingerprintProgram(program);
  }

  const logs: WorkoutLog[] = current.history.slice();
  const logSnapshot: Record<string, string> = { ...sync.snapshot.logs };
  let logsChanged = false;
  const remoteLogKeys = new Set<string>();

  for (const row of remote.logs) {
    const key = normalizeEntityKey(row.client_key ?? row.id);
    if (!key) continue;
    remoteLogKeys.add(key);
    if (dirty.has(`log:${key}`)) continue;
    if (row.deleted_at !== null) {
      const index = logs.findIndex((log) => normalizeEntityKey(log.id) === key);
      if (index >= 0) {
        logs.splice(index, 1);
        logsChanged = true;
        pulled += 1;
      }
      if (key in logSnapshot) delete logSnapshot[key];
      if (key in bases.logs) delete bases.logs[key];
      delete bases.syncedLogs[key];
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
    bases.logs[key] = { revision: row.revision, updatedAt: row.updated_at };
    bases.syncedLogs[key] = true;
    pulled += 1;
  }

  if (purgeRecovery) {
    const localLogKeys = new Set<string>();
    for (const log of logs) {
      const key = normalizeEntityKey(log.id);
      if (!key) continue;
      localLogKeys.add(key);
      if (remoteLogKeys.has(key)) continue;
      if (!(key in bases.logs || bases.syncedLogs[key] === true)) continue;
      if (dirty.has(`log:${key}`)) {
        conflicts += 1;
        droppedOutboxKeys.push(`log:${key}`);
      }
      const index = logs.findIndex((candidate) => normalizeEntityKey(candidate.id) === key);
      if (index >= 0) logs.splice(index, 1);
      delete logSnapshot[key];
      delete bases.logs[key];
      delete bases.syncedLogs[key];
      logsChanged = true;
      pulled += 1;
    }
    for (const key of Object.keys(bases.logs)) {
      if (!localLogKeys.has(key)) delete bases.logs[key];
    }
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
  for (const key of Object.keys(bases.logs)) {
    if (!presentLogKeys.has(key) && !dirty.has(`log:${key}`)) delete bases.logs[key];
  }
  for (const key of Object.keys(bases.syncedLogs)) {
    if (!presentLogKeys.has(key) && !dirty.has(`log:${key}`)) delete bases.syncedLogs[key];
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

  const finalReminders = reconcileReminderTarget(reminders, programs);
  if (!sameReminderSettings(reminders, finalReminders)) {
    reminders = finalReminders;
    settingsChanged = true;
  }

  const stateChanged = settingsChanged || programsChanged || logsChanged || selectionChanged;
  const candidate: AppState = stateChanged
    ? {
        ...current,
        settings,
        reminders,
        programs,
        history: finalLogs,
        selectedProgramId,
        selectedProgramSessionId,
      }
    : current;
  if (stateChanged && !appStateSchema.safeParse(candidate).success) return { ok: false };

  return {
    ok: true,
    state: candidate,
    pulled,
    conflicts,
    droppedOutboxKeys,
    snapshot: {
      settings: snapshotSettings,
      programs: programSnapshot,
      logs: logSnapshot,
    },
    bases,
    deferredProgramKeys: Array.from(deferred).sort(),
    settingsRemindersSupported: remindersSupported,
  };
}
