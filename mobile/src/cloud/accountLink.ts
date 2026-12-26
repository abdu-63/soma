import type { AppState, CustomProgram, WorkoutLog } from '@/domain';
import type { StorageAdapter } from '@/storage/adapter';
import { asyncStorageAdapter } from '@/storage/adapter';

import { defaultAccountCloudClient } from './defaultClient';
import { saveLocalLinkRecord, type LocalLinkCounts, type LocalLinkRecord } from './linkStore';
import type {
  AccountCloudClient,
  CloudErrorLike,
  ProgramExerciseRow,
  ProgramRow,
  WorkoutLogRow,
} from './types';

export const ACCOUNT_CLOUD_ERRORS = {
  unconfigured: 'La connexion au compte n’est pas configurée sur cet appareil.',
  sessionMissing: 'Connexion impossible : session introuvable. Réessaie.',
  network: 'Impossible de joindre le serveur. Vérifie ta connexion internet et réessaie.',
  permission: 'Le serveur a refusé l’opération pour ce compte. Reconnecte-toi puis réessaie.',
  functionMissing:
    'La suppression de compte n’est pas encore disponible sur le serveur. Réessaie plus tard.',
  invalidProgramKey:
    'Un programme personnalisé local a un identifiant invalide (1 à 64 caractères) : l’import a été annulé sans modifier tes données.',
  duplicateProgramKey:
    'Deux programmes personnalisés locaux partagent le même identifiant : l’import a été annulé sans modifier tes données.',
  invalidLogKey:
    'Une séance de l’historique local a un identifiant invalide (1 à 64 caractères) : l’import a été annulé sans modifier tes données.',
  invalidLogDate:
    'Une séance de l’historique local a une date invalide : l’import a été annulé sans modifier tes données.',
  linkFailed:
    'L’import de tes données a échoué. Tes données locales sont intactes ; réessaie dans un instant.',
  deleteFailed:
    'La suppression du compte a échoué. Ton compte et tes données locales n’ont pas été modifiés ; réessaie.',
} as const;

export type CloudErrorContext = 'link' | 'delete';

function toErrorLike(error: unknown): CloudErrorLike {
  if (typeof error === 'object' && error !== null) {
    const record = error as Record<string, unknown>;
    return {
      status: typeof record.status === 'number' ? record.status : undefined,
      code: typeof record.code === 'string' ? record.code : undefined,
      name: typeof record.name === 'string' ? record.name : undefined,
      message: typeof record.message === 'string' ? record.message : undefined,
    };
  }
  return { message: typeof error === 'string' ? error : undefined };
}

/**
 * Traduit une erreur Supabase/PostgREST en message français non technique.
 * Un `PostgrestError` n'a pas de champ `status` : le repli réseau n'est donc
 * appliqué qu'à une erreur JS sans code (ou à un `status` explicitement nul),
 * jamais à une erreur portant un code PostgREST/PostgreSQL.
 */
export function mapCloudError(error: unknown, context: CloudErrorContext): string {
  const parsed = toErrorLike(error);
  const code = (parsed.code ?? '').toLowerCase();
  const name = (parsed.name ?? '').toLowerCase();
  const message = (parsed.message ?? '').toLowerCase();
  const status = parsed.status;
  const hasCode = code.length > 0;

  if (context === 'delete') {
    const isMissingFunction =
      code === 'pgrst202' ||
      code === '42883' ||
      status === 404 ||
      /could not find the function|could not find.*delete_own_account|function .*does not exist/.test(
        message
      );
    if (isMissingFunction) return ACCOUNT_CLOUD_ERRORS.functionMissing;
  }

  const isPermission =
    code === '42501' ||
    status === 401 ||
    status === 403 ||
    /permission denied|row-level security|row level security|not authorized|jwt|violates row-level/.test(
      message
    );
  if (isPermission) return ACCOUNT_CLOUD_ERRORS.permission;

  const isNetwork =
    status === 0 ||
    (status === undefined &&
      !hasCode &&
      (name.includes('retryable') ||
        /network|fetch|load failed|timeout|timed out|offline|aborted/.test(message)));
  if (isNetwork) return ACCOUNT_CLOUD_ERRORS.network;

  return context === 'delete' ? ACCOUNT_CLOUD_ERRORS.deleteFailed : ACCOUNT_CLOUD_ERRORS.linkFailed;
}

function fnv1a(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * Empreinte déterministe des données locales importables (réglages, programmes
 * personnalisés, historique). La séance active et les sélections d'interface en
 * sont volontairement exclues.
 */
export function localLinkFingerprint(state: AppState): string {
  const payload = {
    settings: { theme: state.settings.theme, sound: state.settings.sound },
    programs: state.programs.map((program) => ({
      id: program.id,
      name: program.name,
      sessions: program.sessions.map((session) => ({
        id: session.id,
        name: session.name,
        exercises: session.exercises.map((exercise) => ({
          id: exercise.id,
          exerciseId: exercise.exerciseId,
          sets: exercise.sets,
          reps: exercise.reps,
          rest: exercise.rest,
        })),
      })),
    })),
    history: state.history.map((log) => ({
      id: log.id,
      programId: log.programId,
      programName: log.programName,
      session: log.session,
      sessionName: log.sessionName,
      startedAt: log.startedAt,
      finishedAt: log.finishedAt,
      durationSec: log.durationSec,
      setsDone: log.setsDone,
      setsTotal: log.setsTotal,
      exercisesDone: log.exercisesDone,
      exercisesTotal: log.exercisesTotal,
      skipped: log.skipped,
    })),
  };
  return fnv1a(JSON.stringify(payload));
}

export type LocalLinkStatus = 'unlinked' | 'linked' | 'outdated';

export interface LocalLinkSummary {
  counts: LocalLinkCounts;
  /** Vrai si des données locales sont importables (historique, programmes ou réglages modifiés). */
  hasData: boolean;
  fingerprint: string;
  status: LocalLinkStatus;
  linkedAt: number | null;
}

const DEFAULT_SETTINGS = { theme: 'dark', sound: true } as const;

function hasImportableData(state: AppState): boolean {
  if (state.history.length > 0 || state.programs.length > 0) return true;
  return (
    state.settings.theme !== DEFAULT_SETTINGS.theme ||
    state.settings.sound !== DEFAULT_SETTINGS.sound
  );
}

export interface LocalLinkSummaryOptions {
  record?: LocalLinkRecord | null;
  /** Compte courant ; `undefined` = ne pas filtrer, `null` = aucun compte. */
  userId?: string | null;
}

/** Résumé local (compteurs, statut de liaison) sans aucun accès réseau. */
export function getLocalLinkSummary(
  state: AppState,
  options: LocalLinkSummaryOptions = {}
): LocalLinkSummary {
  const counts: LocalLinkCounts = {
    sessions: state.history.length,
    programs: state.programs.length,
  };
  const fingerprint = localLinkFingerprint(state);
  const record = options.record ?? null;
  const matchesUser =
    record !== null && (options.userId === undefined || record.userId === options.userId);
  let status: LocalLinkStatus = 'unlinked';
  if (matchesUser) {
    status = record.fingerprint === fingerprint ? 'linked' : 'outdated';
  }
  return {
    counts,
    hasData: hasImportableData(state),
    fingerprint,
    status,
    linkedAt: matchesUser ? record.linkedAt : null,
  };
}

export function formatLinkDate(timestampMs: number): string {
  const date = new Date(timestampMs);
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${day}/${month}/${date.getFullYear()}`;
}

export function localLinkStatusLabel(summary: LocalLinkSummary): string {
  switch (summary.status) {
    case 'linked':
      return summary.linkedAt !== null
        ? `Importées le ${formatLinkDate(summary.linkedAt)}`
        : 'Importées';
    case 'outdated':
      return 'À mettre à jour';
    case 'unlinked':
      return 'Non importées';
  }
}

export interface LinkImportedCounts {
  /** Réglages (`theme`/`sound`) mis à jour dans `user_settings` (0 ou 1). */
  settings: number;
  /** Séances de programme personnalisé créées dans `program_sessions`. */
  sessions: number;
  /** Programmes personnalisés créés dans `programs`. */
  programs: number;
  /** Séances terminées créées dans `workout_logs`. */
  logs: number;
}

export type LinkLocalDataResult =
  | {
      ok: true;
      imported: LinkImportedCounts;
      alreadyLinked: boolean;
      linkedAt: number;
      counts: LocalLinkCounts;
      record: LocalLinkRecord;
    }
  | { ok: false; error: string };

export interface LinkLocalDataOptions {
  client?: AccountCloudClient | null;
  storage?: StorageAdapter;
  now?: number;
}

function failure(context: CloudErrorContext, error: unknown): { ok: false; error: string } {
  return { ok: false, error: mapCloudError(error, context) };
}

function emptyServerError(): CloudErrorLike {
  return { message: 'Réponse serveur vide' };
}

function normalizeClientKey(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed.length >= 1 && trimmed.length <= 64 ? trimmed : null;
}

function isValidTimestamp(value: unknown): value is number {
  return (
    typeof value === 'number' && Number.isFinite(value) && !Number.isNaN(new Date(value).getTime())
  );
}

interface PreparedProgram {
  program: CustomProgram;
  clientKey: string;
}

interface PreparedLog {
  log: WorkoutLog;
  clientKey: string;
}

type PreparedLocalData =
  { ok: true; programs: PreparedProgram[]; logs: PreparedLog[] } | { ok: false; error: string };

/**
 * Valide et normalise (trim, 1–64) les clés locales avant tout appel réseau :
 * une clé invalide ou un doublon de programme annule l'import sans écriture
 * partielle ; les logs en double (même clé normalisée) sont dédupliqués.
 */
function prepareLocalData(state: AppState): PreparedLocalData {
  const programs: PreparedProgram[] = [];
  const seenProgramKeys = new Set<string>();
  for (const program of state.programs) {
    const clientKey = normalizeClientKey(program.id);
    if (!clientKey) return { ok: false, error: ACCOUNT_CLOUD_ERRORS.invalidProgramKey };
    if (seenProgramKeys.has(clientKey)) {
      return { ok: false, error: ACCOUNT_CLOUD_ERRORS.duplicateProgramKey };
    }
    seenProgramKeys.add(clientKey);
    programs.push({ program, clientKey });
  }

  const logs: PreparedLog[] = [];
  const seenLogKeys = new Set<string>();
  for (const log of state.history) {
    const clientKey = normalizeClientKey(log.id);
    if (!clientKey) return { ok: false, error: ACCOUNT_CLOUD_ERRORS.invalidLogKey };
    if (seenLogKeys.has(clientKey)) continue;
    if (!isValidTimestamp(log.startedAt) || !isValidTimestamp(log.finishedAt)) {
      return { ok: false, error: ACCOUNT_CLOUD_ERRORS.invalidLogDate };
    }
    seenLogKeys.add(clientKey);
    logs.push({ log, clientKey });
  }

  return { ok: true, programs, logs };
}

function buildProgramRow(
  userId: string,
  program: CustomProgram,
  position: number,
  clientKey: string
): ProgramRow {
  return {
    user_id: userId,
    client_key: clientKey,
    name: program.name.trim(),
    position,
  };
}

function buildExerciseRows(
  sessionId: string,
  exercises: CustomProgram['sessions'][number]['exercises']
): ProgramExerciseRow[] {
  return exercises.map((exercise, position) => ({
    session_id: sessionId,
    exercise_id: exercise.exerciseId.trim(),
    sets: exercise.sets,
    reps: exercise.reps.trim(),
    rest: exercise.rest,
    position,
  }));
}

export function buildWorkoutLogRow(
  userId: string,
  log: WorkoutLog,
  clientKey: string = log.id
): WorkoutLogRow {
  const normalizedKey = normalizeClientKey(clientKey);
  if (!normalizedKey) {
    throw new RangeError(ACCOUNT_CLOUD_ERRORS.invalidLogKey);
  }
  if (!isValidTimestamp(log.startedAt) || !isValidTimestamp(log.finishedAt)) {
    throw new RangeError(ACCOUNT_CLOUD_ERRORS.invalidLogDate);
  }
  return {
    user_id: userId,
    client_key: normalizedKey,
    program_id: log.programId,
    program_name: log.programName.trim(),
    session: log.session,
    session_name: log.sessionName.trim(),
    started_at: new Date(log.startedAt).toISOString(),
    finished_at: new Date(log.finishedAt).toISOString(),
    duration_sec: Math.max(0, Math.round(log.durationSec)),
    sets_done: log.setsDone,
    sets_total: log.setsTotal,
    exercises_done: log.exercisesDone,
    exercises_total: log.exercisesTotal,
    skipped: log.skipped,
    exercises: null,
  };
}

/**
 * Import ponctuel des données locales vers le compte connecté (P1.3).
 * Idempotent : les programmes/logs déjà présents (même `client_key`) ne sont
 * pas recréés, et les séances/exercices manquants d'un programme existant sont
 * complétés (reprise après échec partiel). Ne modifie jamais l'état local ;
 * seule la clé de suivi `soma.account.link.v1` est mise à jour en cas de succès.
 */
export async function linkLocalDataToAccount(
  state: AppState,
  options: LinkLocalDataOptions = {}
): Promise<LinkLocalDataResult> {
  const client = options.client === undefined ? defaultAccountCloudClient : options.client;
  if (!client) return { ok: false, error: ACCOUNT_CLOUD_ERRORS.unconfigured };

  let userId: string | null = null;
  try {
    const { data, error } = await client.auth.getSession();
    if (error) return failure('link', error);
    const rawId = data.session?.user?.id;
    if (typeof rawId === 'string' && rawId.length > 0) userId = rawId;
  } catch (error) {
    return failure('link', error);
  }
  if (!userId) return { ok: false, error: ACCOUNT_CLOUD_ERRORS.sessionMissing };

  const prepared = prepareLocalData(state);
  if (!prepared.ok) return prepared;

  const imported: LinkImportedCounts = { settings: 0, sessions: 0, programs: 0, logs: 0 };

  try {
    // 1. Réglages : envoyés uniquement s'ils diffèrent de ceux du compte.
    const currentSettings = await client.getUserSettings(userId);
    if (currentSettings.error) return failure('link', currentSettings.error);
    const serverSettings = currentSettings.data;
    const settingsChanged =
      !serverSettings ||
      serverSettings.theme !== state.settings.theme ||
      serverSettings.sound !== state.settings.sound;
    if (settingsChanged) {
      const settingsResult = await client.upsertUserSettings({
        user_id: userId,
        theme: state.settings.theme,
        sound: state.settings.sound,
      });
      if (settingsResult.error) return failure('link', settingsResult.error);
      imported.settings = 1;
    }

    // 2. Programmes personnalisés : programmes → séances → exercices.
    const localProgramKeys = prepared.programs.map((item) => item.clientKey);
    let existingPrograms = new Map<string, string>();
    if (localProgramKeys.length > 0) {
      const existing = await client.listProgramsByClientKeys(userId, localProgramKeys);
      if (existing.error) return failure('link', existing.error);
      existingPrograms = new Map(
        (existing.data ?? []).map((item) => [item.client_key.trim(), item.id] as const)
      );
    }

    for (let programIndex = 0; programIndex < prepared.programs.length; programIndex += 1) {
      const preparedProgram = prepared.programs[programIndex];
      if (!preparedProgram) continue;
      const { program, clientKey } = preparedProgram;

      let serverProgramId = existingPrograms.get(clientKey) ?? null;
      const programExists = serverProgramId !== null;
      if (!serverProgramId) {
        const inserted = await client.insertProgram(
          buildProgramRow(userId, program, programIndex, clientKey)
        );
        if (inserted.error) return failure('link', inserted.error);
        if (!inserted.data?.id) return failure('link', emptyServerError());
        serverProgramId = inserted.data.id;
        imported.programs += 1;
      }

      let existingSessionIds = new Map<string, string>();
      if (programExists) {
        const sessionsResult = await client.listProgramSessions(serverProgramId);
        if (sessionsResult.error) return failure('link', sessionsResult.error);
        existingSessionIds = new Map(
          (sessionsResult.data ?? []).map(
            (session) => [session.name.trim().toLowerCase(), session.id] as const
          )
        );
      }

      for (let sessionIndex = 0; sessionIndex < program.sessions.length; sessionIndex += 1) {
        const session = program.sessions[sessionIndex];
        if (!session) continue;
        const normalizedName = session.name.trim();
        let serverSessionId = existingSessionIds.get(normalizedName.toLowerCase()) ?? null;
        const sessionIsNew = serverSessionId === null;
        if (sessionIsNew) {
          const insertedSession = await client.insertProgramSession({
            program_id: serverProgramId,
            name: normalizedName,
            position: sessionIndex,
          });
          if (insertedSession.error) return failure('link', insertedSession.error);
          if (!insertedSession.data?.id) return failure('link', emptyServerError());
          serverSessionId = insertedSession.data.id;
          imported.sessions += 1;
        }
        if (!serverSessionId) return failure('link', emptyServerError());

        let existingExerciseIds = new Set<string>();
        if (!sessionIsNew) {
          const exercisesResult = await client.listProgramExerciseIds(serverSessionId);
          if (exercisesResult.error) return failure('link', exercisesResult.error);
          existingExerciseIds = new Set(exercisesResult.data ?? []);
        }

        const exerciseRows = buildExerciseRows(serverSessionId, session.exercises).filter(
          (row) => !existingExerciseIds.has(row.exercise_id)
        );
        if (exerciseRows.length > 0) {
          const exercisesInserted = await client.insertProgramExercises(exerciseRows);
          if (exercisesInserted.error) return failure('link', exercisesInserted.error);
        }
      }
    }

    // 3. Historique dédupliqué : logs terminés uniquement (séance active exclue).
    let existingLogKeys = new Set<string>();
    const localLogKeys = prepared.logs.map((item) => item.clientKey);
    if (localLogKeys.length > 0) {
      const existing = await client.listWorkoutLogClientKeys(userId, localLogKeys);
      if (existing.error) return failure('link', existing.error);
      existingLogKeys = new Set((existing.data ?? []).map((key) => key.trim()));
    }
    const logRows = prepared.logs
      .filter((item) => !existingLogKeys.has(item.clientKey))
      .map((item) => buildWorkoutLogRow(userId, item.log, item.clientKey));
    if (logRows.length > 0) {
      const logsInserted = await client.insertWorkoutLogs(logRows);
      if (logsInserted.error) return failure('link', logsInserted.error);
      imported.logs = logRows.length;
    }

    // 4. Suivi local de la liaison, par utilisateur (état métier inchangé).
    const linkedAt = options.now ?? Date.now();
    const counts: LocalLinkCounts = {
      sessions: state.history.length,
      programs: state.programs.length,
    };
    const record: LocalLinkRecord = {
      userId,
      linkedAt,
      counts,
      fingerprint: localLinkFingerprint(state),
    };
    await saveLocalLinkRecord(record, options.storage ?? asyncStorageAdapter);

    return {
      ok: true,
      imported,
      alreadyLinked:
        imported.settings === 0 &&
        imported.programs === 0 &&
        imported.sessions === 0 &&
        imported.logs === 0,
      linkedAt,
      counts,
      record,
    };
  } catch (error) {
    return failure('link', error);
  }
}
