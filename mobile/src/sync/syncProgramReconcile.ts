import type {
  CloudProgramAggregateRow,
  CloudProgramExerciseRow,
  CloudProgramSessionRow,
  SyncExerciseInsert,
  SyncExerciseUpdate,
  SyncProgramUpdate,
  SyncSessionUpdate,
} from '@/cloud';
import {
  MAX_EXERCISES_PER_SESSION,
  MAX_SESSION_NAME_LENGTH,
  MAX_SESSIONS_PER_PROGRAM,
} from '@/domain';

import {
  fingerprintExerciseFields,
  normalizeEntityKey,
  parseIsoDateMs,
  type ProgramPayload,
} from './syncMapping';
import type { SyncExerciseVersion, SyncProgramBase, SyncSessionVersion } from './syncTypes';

export interface CanonicalProgramExercise {
  clientKey: string;
  exercise_id: string;
  sets: number;
  reps: string;
  rest: number;
  position: number;
}

export interface CanonicalProgramSession {
  clientKey: string;
  name: string;
  position: number;
  exercises: CanonicalProgramExercise[];
}

export interface CanonicalProgram {
  clientKey: string;
  name: string;
  position: number;
  sessions: CanonicalProgramSession[];
}

export interface ProgramReconcilePlan {
  canonical: CanonicalProgram;
  programPatch: SyncProgramUpdate | null;
  programExpectedRevision: number | null;
  sessionDeletes: { id: string; expectedRevision: number }[];
  sessionUpdates: { id: string; expectedRevision: number; patch: SyncSessionUpdate }[];
  sessionInserts: {
    clientKey: string;
    name: string;
    position: number;
    exercises: CanonicalProgramExercise[];
  }[];
  exerciseDeletes: { sessionId: string; id: string; expectedRevision: number }[];
  exerciseUpdates: {
    sessionId: string;
    id: string;
    expectedRevision: number;
    patch: SyncExerciseUpdate;
  }[];
  exerciseInserts: {
    sessionId: string;
    exercise: SyncExerciseInsert;
  }[];
  conflicts: number;
  deferred: boolean;
  /** Toutes les séances ont disparu (tombstones distants) : tombstone programme. */
  deleteProgram: boolean;
}

export interface ReconcileProgramInput {
  local: ProgramPayload;
  localMutationAt: number;
  server: CloudProgramAggregateRow;
  base: SyncProgramBase | undefined;
  /** Id local (client_key) de la séance active si la séance en cours joue ce programme. */
  activeSessionKey: string | null;
}

interface ExerciseWork {
  clientKey: string;
  exercise_id: string;
  sets: number;
  reps: string;
  rest: number;
  position: number;
  sortKey: number;
  serverId: string | null;
  serverRevision: number | null;
  original: CloudProgramExerciseRow | null;
  insert: boolean;
}

interface SessionWork {
  clientKey: string;
  name: string;
  position: number;
  sortKey: number;
  serverId: string | null;
  serverRevision: number | null;
  original: CloudProgramSessionRow | null;
  insert: boolean;
  exercises: ExerciseWork[];
}

interface PendingSessionDelete {
  id: string;
  expectedRevision: number;
  serverName: string;
}

interface PendingExerciseDelete {
  sessionId: string;
  id: string;
  expectedRevision: number;
}

function normalizedName(value: string): string {
  return value.trim().toLowerCase();
}

function serverTimestampMs(value: string): number {
  return parseIsoDateMs(value) ?? -Infinity;
}

function truncateName(name: string, maxLength: number): string {
  return name.length <= maxLength ? name : name.slice(0, Math.max(0, maxLength));
}

const MAX_CHILD_KEY_LENGTH = 64;

/** Renomme une séance en collision avec un suffixe « (2) », « (3) »… borné à 60 caractères. */
export function uniqueSessionName(
  desired: string,
  usedNormalizedNames: ReadonlySet<string>
): string {
  const base = desired.trim();
  if (!usedNormalizedNames.has(normalizedName(base))) return base;
  let suffixNumber = 2;
  for (;;) {
    const suffix = ` (${suffixNumber})`;
    const candidate = `${truncateName(base, MAX_SESSION_NAME_LENGTH - suffix.length)}${suffix}`;
    if (!usedNormalizedNames.has(normalizedName(candidate))) return candidate;
    suffixNumber += 1;
  }
}

/**
 * Dérive une clé enfant unique et déterministe lorsqu'une création
 * concurrente réutilise le même `client_key` pour deux entités distinctes.
 */
export function uniqueChildKey(baseKey: string, usedKeys: ReadonlySet<string>): string {
  if (!usedKeys.has(baseKey) && baseKey.length <= MAX_CHILD_KEY_LENGTH) return baseKey;
  let suffixNumber = 2;
  for (;;) {
    const suffix = `~${suffixNumber}`;
    const candidate = `${truncateName(baseKey, MAX_CHILD_KEY_LENGTH - suffix.length)}${suffix}`;
    if (!usedKeys.has(candidate)) return candidate;
    suffixNumber += 1;
  }
}

function buildLocalNewSessionWork(
  localSession: ProgramPayload['sessions'][number],
  clientKey: string,
  sessionIndex: number
): SessionWork {
  const exercises: ExerciseWork[] = [];
  const seenKeys = new Set<string>();
  localSession.exercises.forEach((localExercise, exerciseIndex) => {
    const key = normalizeEntityKey(localExercise.clientKey);
    if (!key || seenKeys.has(key)) return;
    seenKeys.add(key);
    exercises.push({
      clientKey: key,
      exercise_id: localExercise.exercise_id,
      sets: localExercise.sets,
      reps: localExercise.reps,
      rest: localExercise.rest,
      position: localExercise.position,
      sortKey: exerciseIndex,
      serverId: null,
      serverRevision: null,
      original: null,
      insert: true,
    });
  });
  return {
    clientKey,
    name: localSession.name,
    position: localSession.position,
    sortKey: sessionIndex,
    serverId: null,
    serverRevision: null,
    original: null,
    insert: true,
    exercises,
  };
}

function buildAdoptedServerExerciseWork(
  serverExercise: CloudProgramExerciseRow,
  sortKey: number
): ExerciseWork | null {
  if (serverExercise.deleted_at !== null) return null;
  const key =
    normalizeEntityKey(serverExercise.client_key) ?? normalizeEntityKey(serverExercise.id);
  const exerciseId = serverExercise.exercise_id.trim();
  if (!key || !exerciseId) return null;
  return {
    clientKey: key,
    exercise_id: exerciseId,
    sets: serverExercise.sets,
    reps: serverExercise.reps.trim(),
    rest: serverExercise.rest,
    position: serverExercise.position,
    sortKey,
    serverId: serverExercise.id,
    serverRevision: serverExercise.revision,
    original: serverExercise,
    insert: false,
  };
}

function buildAdoptedServerSessionWork(
  serverSession: CloudProgramSessionRow,
  clientKey: string,
  sortKey: number
): SessionWork {
  const exercises: ExerciseWork[] = [];
  const seenKeys = new Set<string>();
  const seenIds = new Set<string>();
  for (const serverExercise of serverSession.program_exercises) {
    const work = buildAdoptedServerExerciseWork(serverExercise, serverExercise.position + 0.5);
    if (!work || seenKeys.has(work.clientKey) || seenIds.has(work.exercise_id)) continue;
    seenKeys.add(work.clientKey);
    seenIds.add(work.exercise_id);
    exercises.push(work);
  }
  return {
    clientKey,
    name: serverSession.name.trim(),
    position: serverSession.position,
    sortKey,
    serverId: serverSession.id,
    serverRevision: serverSession.revision,
    original: serverSession,
    insert: false,
    exercises,
  };
}

function localExerciseFingerprint(
  exercise: ProgramPayload['sessions'][number]['exercises'][number]
) {
  return fingerprintExerciseFields(
    exercise.exercise_id,
    exercise.sets,
    exercise.reps,
    exercise.rest,
    exercise.position
  );
}

/**
 * Fusionne un programme local dirty avec l'état serveur frais (agrégat) :
 * - base absente : le local est autoritaire (première synchro / adoption P1.3) ;
 * - base présente : chaque champ/enfant distant inchangé cède au local, chaque
 *   enfant local inchangé cède au distant, et un vrai conflit se tranche par
 *   horodatage (local strictement plus récent gagne, sinon serveur) ;
 * - un tombstone distant (programme, séance ou exercice) gagne toujours sur une
 *   édition locale, sauf séance active (différé) ;
 * - les collisions d'unicité (nom de séance, même exercice du catalogue) sont
 *   fusionnées/renommées de façon déterministe sans bloquer la synchro.
 */
export function reconcileProgramAggregate(input: ReconcileProgramInput): ProgramReconcilePlan {
  const { local, server, base, localMutationAt } = input;
  const hasBase = base !== undefined;
  const baseSessions: Record<string, SyncSessionVersion> = base?.sessions ?? {};
  const baseExercises: Record<string, SyncExerciseVersion> = base?.exercises ?? {};
  let conflicts = 0;
  let deferred = false;

  const serverActiveSessions = server.program_sessions.filter(
    (session) => session.deleted_at === null
  );
  const serverTombstoneSessions = server.program_sessions.filter(
    (session) => session.deleted_at !== null
  );

  const serverName = server.name.trim();
  const localName = local.program.name;
  const localPosition = local.program.position;
  let programName = localName;
  let programPosition = localPosition;
  if (localName !== serverName) {
    if (!hasBase) {
      programName = localName;
    } else {
      const localChanged = localName !== base?.name;
      const serverChanged = serverName !== base?.name;
      if (localChanged && serverChanged) {
        conflicts += 1;
        programName =
          localMutationAt > serverTimestampMs(server.updated_at) ? localName : serverName;
      } else if (serverChanged) {
        programName = serverName;
      } else {
        programName = localName;
      }
    }
  }
  if (localPosition !== server.position) {
    if (!hasBase) {
      programPosition = localPosition;
    } else {
      const localChanged = localPosition !== base?.position;
      const serverChanged = server.position !== base?.position;
      if (localChanged && serverChanged) {
        conflicts += 1;
        programPosition =
          localMutationAt > serverTimestampMs(server.updated_at) ? localPosition : server.position;
      } else if (serverChanged) {
        programPosition = server.position;
      } else {
        programPosition = localPosition;
      }
    }
  }

  const claimedSessionIds = new Set<string>();
  const sessionDeletes: PendingSessionDelete[] = [];
  const exerciseDeletes: PendingExerciseDelete[] = [];
  const sessions: SessionWork[] = [];
  const usedSessionKeys = new Set<string>();
  for (const serverSession of serverActiveSessions) {
    const key =
      normalizeEntityKey(serverSession.client_key) ?? normalizeEntityKey(serverSession.id);
    if (key) usedSessionKeys.add(key);
  }
  for (const localSession of local.sessions) {
    const key = normalizeEntityKey(localSession.clientKey);
    if (key) usedSessionKeys.add(key);
  }

  local.sessions.forEach((localSession, sessionIndex) => {
    const localKey = normalizeEntityKey(localSession.clientKey);
    if (!localKey) return;
    const match =
      serverActiveSessions.find(
        (candidate) =>
          !claimedSessionIds.has(candidate.id) &&
          candidate.client_key !== null &&
          normalizeEntityKey(candidate.client_key) === localKey
      ) ??
      serverActiveSessions.find(
        (candidate) =>
          !claimedSessionIds.has(candidate.id) &&
          candidate.client_key === null &&
          normalizedName(candidate.name) === normalizedName(localSession.name)
      ) ??
      serverActiveSessions.find(
        (candidate) =>
          !claimedSessionIds.has(candidate.id) &&
          candidate.client_key === null &&
          candidate.position === localSession.position
      ) ??
      null;

    if (!match) {
      const tombstone = serverTombstoneSessions.find(
        (candidate) => normalizeEntityKey(candidate.client_key) === localKey
      );
      if (tombstone) {
        conflicts += 1;
        if (input.activeSessionKey === localKey) deferred = true;
        return;
      }
      sessions.push(buildLocalNewSessionWork(localSession, localKey, sessionIndex));
      return;
    }

    claimedSessionIds.add(match.id);
    const serverSessionName = match.name.trim();
    const serverKey = normalizeEntityKey(match.client_key);
    const baseEntry = baseSessions[match.id];
    const concurrentSessionCreation =
      hasBase && match.client_key !== null && baseEntry === undefined;

    if (
      concurrentSessionCreation &&
      normalizedName(serverSessionName) !== normalizedName(localSession.name)
    ) {
      // Création concurrente avec le même client_key et des noms différents :
      // les deux séances sont conservées (clé locale dérivée unique).
      conflicts += 1;
      sessions.push(
        buildAdoptedServerSessionWork(
          match,
          serverKey ?? normalizeEntityKey(match.id) ?? localKey,
          match.position + 0.25
        )
      );
      const newKey = uniqueChildKey(localKey, usedSessionKeys);
      usedSessionKeys.add(newKey);
      sessions.push(buildLocalNewSessionWork(localSession, newKey, sessionIndex));
      return;
    }

    let sessionName = localSession.name.trim();
    let sessionPosition = localSession.position;
    if (
      match.client_key === null ||
      serverSessionName !== sessionName ||
      match.position !== localSession.position ||
      concurrentSessionCreation
    ) {
      if (match.client_key === null || !hasBase) {
        sessionName = localSession.name.trim();
        sessionPosition = localSession.position;
      } else if (concurrentSessionCreation) {
        conflicts += 1;
        const localWins = localMutationAt > serverTimestampMs(match.updated_at);
        sessionName = localWins ? localSession.name.trim() : serverSessionName;
        sessionPosition = localWins ? localSession.position : match.position;
      } else if (!baseEntry) {
        sessionName = localSession.name.trim();
        sessionPosition = localSession.position;
      } else {
        const localChanged =
          localSession.name.trim() !== baseEntry.name ||
          localSession.position !== baseEntry.position;
        const serverChanged =
          serverSessionName !== baseEntry.name || match.position !== baseEntry.position;
        if (localChanged && serverChanged) {
          conflicts += 1;
          const localWins = localMutationAt > serverTimestampMs(match.updated_at);
          sessionName = localWins ? localSession.name.trim() : serverSessionName;
          sessionPosition = localWins ? localSession.position : match.position;
        } else if (serverChanged) {
          sessionName = serverSessionName;
          sessionPosition = match.position;
        } else {
          sessionName = localSession.name.trim();
          sessionPosition = localSession.position;
        }
      }
    }

    const serverActiveExercises = match.program_exercises.filter(
      (exercise) => exercise.deleted_at === null
    );
    const serverTombstoneExercises = match.program_exercises.filter(
      (exercise) => exercise.deleted_at !== null
    );
    const claimedExerciseIds = new Set<string>();
    const exercises: ExerciseWork[] = [];
    const seenExerciseKeys = new Set<string>();
    const seenExerciseIds = new Set<string>();
    const usedExerciseKeys = new Set<string>();
    for (const serverExercise of serverActiveExercises) {
      const key =
        normalizeEntityKey(serverExercise.client_key) ?? normalizeEntityKey(serverExercise.id);
      if (key) usedExerciseKeys.add(key);
    }
    for (const localExercise of localSession.exercises) {
      const key = normalizeEntityKey(localExercise.clientKey);
      if (key) usedExerciseKeys.add(key);
    }

    localSession.exercises.forEach((localExercise, exerciseIndex) => {
      const localKeyRaw = normalizeEntityKey(localExercise.clientKey);
      if (!localKeyRaw) return;
      const localExerciseId = localExercise.exercise_id.trim();
      const exerciseMatch =
        serverActiveExercises.find(
          (candidate) =>
            !claimedExerciseIds.has(candidate.id) &&
            candidate.client_key !== null &&
            normalizeEntityKey(candidate.client_key) === localKeyRaw
        ) ??
        serverActiveExercises.find(
          (candidate) =>
            !claimedExerciseIds.has(candidate.id) &&
            candidate.exercise_id.trim() === localExerciseId
        ) ??
        serverActiveExercises.find(
          (candidate) =>
            !claimedExerciseIds.has(candidate.id) &&
            candidate.client_key === null &&
            candidate.position === localExercise.position
        ) ??
        null;

      if (!exerciseMatch) {
        const tombstone = serverTombstoneExercises.find(
          (candidate) => normalizeEntityKey(candidate.client_key) === localKeyRaw
        );
        if (tombstone) {
          conflicts += 1;
          return;
        }
        if (seenExerciseKeys.has(localKeyRaw) || seenExerciseIds.has(localExerciseId)) return;
        seenExerciseKeys.add(localKeyRaw);
        seenExerciseIds.add(localExerciseId);
        exercises.push({
          clientKey: localKeyRaw,
          exercise_id: localExerciseId,
          sets: localExercise.sets,
          reps: localExercise.reps.trim(),
          rest: localExercise.rest,
          position: localExercise.position,
          sortKey: exerciseIndex,
          serverId: null,
          serverRevision: null,
          original: null,
          insert: true,
        });
        return;
      }

      claimedExerciseIds.add(exerciseMatch.id);
      const serverKey = normalizeEntityKey(exerciseMatch.client_key);
      const serverExerciseId = exerciseMatch.exercise_id.trim();
      const baseEntry = baseExercises[exerciseMatch.id];
      const concurrentExerciseCreation =
        hasBase && exerciseMatch.client_key !== null && baseEntry === undefined;

      if (
        concurrentExerciseCreation &&
        serverKey !== null &&
        serverKey === localKeyRaw &&
        serverExerciseId !== localExerciseId
      ) {
        // Création concurrente avec le même client_key mais un exercice
        // différent : les deux lignes sont conservées (clé locale dérivée).
        conflicts += 1;
        const adopted = buildAdoptedServerExerciseWork(exerciseMatch, exerciseMatch.position + 0.5);
        if (
          adopted &&
          !seenExerciseKeys.has(adopted.clientKey) &&
          !seenExerciseIds.has(adopted.exercise_id)
        ) {
          seenExerciseKeys.add(adopted.clientKey);
          seenExerciseIds.add(adopted.exercise_id);
          exercises.push(adopted);
        }
        const newKey = uniqueChildKey(localKeyRaw, usedExerciseKeys);
        usedExerciseKeys.add(newKey);
        if (!seenExerciseKeys.has(newKey) && !seenExerciseIds.has(localExerciseId)) {
          seenExerciseKeys.add(newKey);
          seenExerciseIds.add(localExerciseId);
          exercises.push({
            clientKey: newKey,
            exercise_id: localExerciseId,
            sets: localExercise.sets,
            reps: localExercise.reps.trim(),
            rest: localExercise.rest,
            position: localExercise.position,
            sortKey: exerciseIndex,
            serverId: null,
            serverRevision: null,
            original: null,
            insert: true,
          });
        }
        return;
      }

      let canonicalKey = localKeyRaw;
      if (exerciseMatch.client_key !== null && serverKey && serverKey !== localKeyRaw) {
        canonicalKey = localKeyRaw < serverKey ? localKeyRaw : serverKey;
        if (!concurrentExerciseCreation) conflicts += 1;
      }
      if (seenExerciseIds.has(serverExerciseId) && canonicalKey !== localKeyRaw) return;

      const localFieldsWinnerBase = {
        exercise_id: localExerciseId,
        sets: localExercise.sets,
        reps: localExercise.reps.trim(),
        rest: localExercise.rest,
        position: localExercise.position,
      };
      const serverFields = {
        exercise_id: serverExerciseId,
        sets: exerciseMatch.sets,
        reps: exerciseMatch.reps.trim(),
        rest: exerciseMatch.rest,
        position: exerciseMatch.position,
      };
      let winner: 'local' | 'server' = 'local';
      if (exerciseMatch.client_key === null || !hasBase) {
        winner = 'local';
      } else if (concurrentExerciseCreation) {
        conflicts += 1;
        winner = localMutationAt > serverTimestampMs(exerciseMatch.updated_at) ? 'local' : 'server';
      } else if (!baseEntry) {
        winner = 'local';
      } else {
        const localFp = localExerciseFingerprint(localExercise);
        const serverFp = fingerprintExerciseFields(
          exerciseMatch.exercise_id,
          exerciseMatch.sets,
          exerciseMatch.reps,
          exerciseMatch.rest,
          exerciseMatch.position
        );
        const localChanged = localFp !== baseEntry.fingerprint;
        const serverChanged =
          exerciseMatch.revision !== baseEntry.revision || serverFp !== baseEntry.fingerprint;
        if (localChanged && serverChanged) {
          conflicts += 1;
          winner =
            localMutationAt > serverTimestampMs(exerciseMatch.updated_at) ? 'local' : 'server';
        } else if (serverChanged) {
          winner = 'server';
        } else if (localChanged) {
          winner = 'local';
        } else {
          winner = 'server';
        }
      }
      const chosen = winner === 'local' ? localFieldsWinnerBase : serverFields;
      if (seenExerciseKeys.has(canonicalKey) || seenExerciseIds.has(chosen.exercise_id)) return;
      seenExerciseKeys.add(canonicalKey);
      seenExerciseIds.add(chosen.exercise_id);
      exercises.push({
        clientKey: canonicalKey,
        exercise_id: chosen.exercise_id,
        sets: chosen.sets,
        reps: chosen.reps,
        rest: chosen.rest,
        position: chosen.position,
        sortKey: exerciseIndex,
        serverId: exerciseMatch.id,
        serverRevision: exerciseMatch.revision,
        original: exerciseMatch,
        insert: false,
      });
    });

    for (const serverExercise of serverActiveExercises) {
      if (claimedExerciseIds.has(serverExercise.id)) continue;
      const baseEntry = baseExercises[serverExercise.id];
      if (!hasBase || baseEntry) {
        // Local a supprimé cet exercice (ou première synchro autoritaire).
        if (baseEntry && serverExercise.revision !== baseEntry.revision) conflicts += 1;
        exerciseDeletes.push({
          sessionId: match.id,
          id: serverExercise.id,
          expectedRevision: serverExercise.revision,
        });
        continue;
      }
      const adopted = buildAdoptedServerExerciseWork(serverExercise, serverExercise.position + 0.5);
      if (!adopted) continue;
      if (seenExerciseKeys.has(adopted.clientKey) || seenExerciseIds.has(adopted.exercise_id)) {
        continue;
      }
      seenExerciseKeys.add(adopted.clientKey);
      seenExerciseIds.add(adopted.exercise_id);
      exercises.push(adopted);
    }

    sessions.push({
      clientKey: localKey,
      name: sessionName,
      position: sessionPosition,
      sortKey: sessionIndex,
      serverId: match.id,
      serverRevision: match.revision,
      original: match,
      insert: false,
      exercises,
    });
  });

  for (const serverSession of serverActiveSessions) {
    if (claimedSessionIds.has(serverSession.id)) continue;
    const baseEntry = baseSessions[serverSession.id];
    if (!hasBase || baseEntry) {
      if (baseEntry && serverSession.revision !== baseEntry.revision) conflicts += 1;
      sessionDeletes.push({
        id: serverSession.id,
        expectedRevision: serverSession.revision,
        serverName: serverSession.name,
      });
      continue;
    }
    // Séance distante ajoutée concurremment : adoptée localement.
    const adoptedKey =
      normalizeEntityKey(serverSession.client_key) ?? normalizeEntityKey(serverSession.id);
    if (!adoptedKey) continue;
    // L'adoption d'une séance distante n'écrase rien localement : pas de conflit.
    sessions.push(
      buildAdoptedServerSessionWork(serverSession, adoptedKey, serverSession.position + 0.25)
    );
  }

  // Plafonne les séances au quota serveur (10) en privilégiant les lignes déjà
  // présentes côté serveur ; les créations locales en trop sont écartées avec
  // un conflit compté (aucun 23514 bloquant).
  if (sessions.length > MAX_SESSIONS_PER_PROGRAM) {
    const sorted = sessions.slice().sort((a, b) => {
      const aServer = a.serverId !== null ? 0 : 1;
      const bServer = b.serverId !== null ? 0 : 1;
      if (aServer !== bServer) return aServer - bServer;
      return a.sortKey - b.sortKey || a.clientKey.localeCompare(b.clientKey);
    });
    const kept = sorted.slice(0, MAX_SESSIONS_PER_PROGRAM);
    const dropped = sorted.slice(MAX_SESSIONS_PER_PROGRAM);
    conflicts += dropped.length;
    if (dropped.some((session) => session.clientKey === input.activeSessionKey)) {
      deferred = true;
    }
    sessions.length = 0;
    sessions.push(...kept);
  }

  // Plafonne les exercices de chaque séance au quota serveur (15), même règle.
  for (const session of sessions) {
    if (session.exercises.length <= MAX_EXERCISES_PER_SESSION) continue;
    const sorted = session.exercises.slice().sort((a, b) => {
      const aServer = a.serverId !== null ? 0 : 1;
      const bServer = b.serverId !== null ? 0 : 1;
      if (aServer !== bServer) return aServer - bServer;
      return a.sortKey - b.sortKey || a.clientKey.localeCompare(b.clientKey);
    });
    const kept = sorted.slice(0, MAX_EXERCISES_PER_SESSION);
    conflicts += sorted.length - kept.length;
    session.exercises = kept;
  }

  if (sessions.length === 0) {
    if (conflicts === 0) conflicts += 1;
    return {
      canonical: {
        clientKey: local.program.client_key,
        name: programName,
        position: programPosition,
        sessions: [],
      },
      programPatch: null,
      programExpectedRevision: null,
      sessionDeletes: [],
      sessionUpdates: [],
      sessionInserts: [],
      exerciseDeletes: [],
      exerciseUpdates: [],
      exerciseInserts: [],
      conflicts,
      deferred,
      deleteProgram: true,
    };
  }

  // Unicité des noms : le client_key le plus petit garde le nom, les autres sont suffixés.
  const sessionsByKey = sessions.slice().sort((a, b) => a.clientKey.localeCompare(b.clientKey));
  const usedNames = new Set<string>();
  for (const session of sessionsByKey) {
    const finalName = uniqueSessionName(session.name, usedNames);
    if (normalizedName(finalName) !== normalizedName(session.name)) {
      conflicts += 1;
      session.name = finalName;
    } else {
      session.name = finalName;
    }
    usedNames.add(normalizedName(finalName));
  }

  sessions.sort((a, b) => a.sortKey - b.sortKey || a.clientKey.localeCompare(b.clientKey));
  sessions.forEach((session, sessionPosition) => {
    session.position = sessionPosition;
    session.exercises.sort(
      (a, b) => a.sortKey - b.sortKey || a.clientKey.localeCompare(b.clientKey)
    );
    session.exercises.forEach((exercise, exercisePosition) => {
      exercise.position = exercisePosition;
    });
  });

  const programPatch: SyncProgramUpdate = {};
  if (programName !== serverName) programPatch.name = programName;
  if (programPosition !== server.position) programPatch.position = programPosition;
  const hasProgramPatch = Object.keys(programPatch).length > 0;

  const sessionUpdates: { id: string; expectedRevision: number; patch: SyncSessionUpdate }[] = [];
  const sessionInserts: ProgramReconcilePlan['sessionInserts'] = [];
  const exerciseUpdates: ProgramReconcilePlan['exerciseUpdates'] = [];
  const exerciseInserts: ProgramReconcilePlan['exerciseInserts'] = [];

  const canonicalSessions: CanonicalProgramSession[] = [];

  for (const session of sessions) {
    const canonicalExercises: CanonicalProgramExercise[] = session.exercises.map((exercise) => ({
      clientKey: exercise.clientKey,
      exercise_id: exercise.exercise_id,
      sets: exercise.sets,
      reps: exercise.reps,
      rest: exercise.rest,
      position: exercise.position,
    }));
    canonicalSessions.push({
      clientKey: session.clientKey,
      name: session.name,
      position: session.position,
      exercises: canonicalExercises,
    });

    if (session.insert || !session.serverId) {
      sessionInserts.push({
        clientKey: session.clientKey,
        name: session.name,
        position: session.position,
        exercises: canonicalExercises,
      });
      continue;
    }

    const sessionPatch: SyncSessionUpdate = {};
    if (session.original && session.original.client_key !== session.clientKey) {
      sessionPatch.client_key = session.clientKey;
    }
    if (session.original && session.original.name.trim() !== session.name) {
      sessionPatch.name = session.name;
    }
    if (session.original && session.original.position !== session.position) {
      sessionPatch.position = session.position;
    }
    if (Object.keys(sessionPatch).length > 0 && session.serverRevision !== null) {
      sessionUpdates.push({
        id: session.serverId,
        expectedRevision: session.serverRevision,
        patch: sessionPatch,
      });
    }

    for (const exercise of session.exercises) {
      if (exercise.insert || !exercise.serverId) {
        exerciseInserts.push({
          sessionId: session.serverId,
          exercise: {
            session_id: session.serverId,
            client_key: exercise.clientKey,
            exercise_id: exercise.exercise_id,
            sets: exercise.sets,
            reps: exercise.reps,
            rest: exercise.rest,
            position: exercise.position,
          },
        });
        continue;
      }
      const original = exercise.original;
      if (!original) continue;
      const patch: SyncExerciseUpdate = {};
      if (original.client_key !== exercise.clientKey) patch.client_key = exercise.clientKey;
      if (original.exercise_id.trim() !== exercise.exercise_id) {
        patch.exercise_id = exercise.exercise_id;
      }
      if (original.sets !== exercise.sets) patch.sets = exercise.sets;
      if (original.reps.trim() !== exercise.reps) patch.reps = exercise.reps;
      if (original.rest !== exercise.rest) patch.rest = exercise.rest;
      if (original.position !== exercise.position) patch.position = exercise.position;
      if (Object.keys(patch).length > 0 && exercise.serverRevision !== null) {
        exerciseUpdates.push({
          sessionId: session.serverId,
          id: exercise.serverId,
          expectedRevision: exercise.serverRevision,
          patch,
        });
      }
    }
  }

  // Ordonne les renommages de séances pour éviter les collisions transitoires d'index unique.
  const orderedSessionUpdates = orderSessionUpdates(
    sessionUpdates,
    serverActiveSessions,
    sessionDeletes
  );

  return {
    canonical: {
      clientKey: local.program.client_key,
      name: programName,
      position: programPosition,
      sessions: canonicalSessions,
    },
    programPatch: hasProgramPatch ? programPatch : null,
    programExpectedRevision: hasProgramPatch ? server.revision : null,
    sessionDeletes: sessionDeletes.map((entry) => ({
      id: entry.id,
      expectedRevision: entry.expectedRevision,
    })),
    sessionUpdates: orderedSessionUpdates,
    sessionInserts,
    exerciseDeletes,
    exerciseUpdates,
    exerciseInserts,
    conflicts,
    deferred,
    deleteProgram: false,
  };
}

function orderSessionUpdates(
  updates: { id: string; expectedRevision: number; patch: SyncSessionUpdate }[],
  serverSessions: readonly CloudProgramSessionRow[],
  deletes: readonly PendingSessionDelete[]
): { id: string; expectedRevision: number; patch: SyncSessionUpdate }[] {
  const deletedIds = new Set(deletes.map((entry) => entry.id));
  const currentNames = new Map<string, string>();
  for (const session of serverSessions) {
    if (session.deleted_at === null && !deletedIds.has(session.id)) {
      currentNames.set(session.id, normalizedName(session.name));
    }
  }
  const pending = updates.slice();
  const ordered: typeof pending = [];
  while (pending.length > 0) {
    let pickedIndex = -1;
    for (let index = 0; index < pending.length; index += 1) {
      const candidate = pending[index];
      if (!candidate || candidate.patch.name === undefined) {
        pickedIndex = index;
        break;
      }
      const target = normalizedName(candidate.patch.name);
      let blocked = false;
      for (const [id, name] of currentNames.entries()) {
        if (id !== candidate.id && name === target) {
          blocked = true;
          break;
        }
      }
      if (!blocked) {
        pickedIndex = index;
        break;
      }
    }
    const chosen = pending.splice(pickedIndex >= 0 ? pickedIndex : 0, 1)[0];
    if (!chosen) break;
    if (chosen.patch.name !== undefined) {
      currentNames.set(chosen.id, normalizedName(chosen.patch.name));
    }
    ordered.push(chosen);
  }
  return ordered;
}
