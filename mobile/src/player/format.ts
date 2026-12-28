import type { ActiveWorkout, Exercise, SessionId } from '@/domain';
import { nextPresetSessionId } from '@/domain';

export function setsLabel(exercise: Exercise): string {
  return `${exercise.sets} × ${exercise.reps}`;
}

/** Indication d'objectif des séries (`.sets-hint`, miroir de `targetHint` PWA). */
export function targetHint(exercise: Exercise): string {
  if (exercise.reps === 'max') return 'Objectif : maximum de répétitions';
  if (/^max\s*-\s*\d+$/.test(exercise.reps))
    return `Objectif : maximum − ${exercise.reps.replace(/^max\s*-\s*/, '')} répétitions`;
  const timed = /^(\d+)(?:\s*-\s*(\d+))?\s*s(?:\s+par\s+(bras|jambe|côté))?$/.exec(exercise.reps);
  if (timed) {
    const duration = timed[2] ? `${timed[1]} à ${timed[2]}` : timed[1];
    return `Objectif : ${duration} seconde${timed[2] ? 's' : timed[1] === '1' ? '' : 's'}${
      timed[3] ? ` par ${timed[3]}` : ''
    }`;
  }
  const per = /^(.+?) par (bras|jambe|côté)$/.exec(exercise.reps);
  if (per) return `Objectif : ${per[1].replace('-', ' à ')} répétitions par ${per[2]}`;
  if (/^\d+$/.test(exercise.reps))
    return `Objectif : ${exercise.reps} répétition${exercise.reps === '1' ? '' : 's'}`;
  return `Objectif : ${exercise.reps.replace('-', ' à ')} répétitions`;
}

export function setsCountLabel(doneCount: number, total: number): string {
  return `${doneCount} sur ${total} validée${doneCount === 1 ? '' : 's'}`;
}

export function completeSetLabel(sets: readonly boolean[]): string {
  const firstUndone = sets.indexOf(false);
  return firstUndone < 0 ? 'Série terminée' : `Valider la série ${firstUndone + 1}`;
}

export function restNextLabel(active: ActiveWorkout): string {
  const rest = active.rest;
  if (!rest) return '';
  const exercises = active.exercises;
  if (rest.advanceTo === rest.origin) {
    const exercise = exercises[rest.origin];
    const nextSet = active.done[rest.origin]?.indexOf(false) ?? -1;
    if (!exercise) return '';
    return `Série ${Math.max(1, nextSet + 1)} sur ${exercise.sets} · ${exercise.name}`;
  }
  const nextExercise = exercises[rest.advanceTo];
  return nextExercise ? `Ensuite · ${nextExercise.name}` : '';
}

export function restHint(remainingMs: number): string {
  if (remainingMs <= 3000) return 'C’est reparti';
  if (remainingMs <= 10000) return 'Prépare la suite';
  return 'Respire, ça revient';
}

export function holdStatusLabel(elapsedMs: number, targetSec: number, running: boolean): string {
  const targetMs = targetSec * 1000;
  if (elapsedMs >= targetMs) {
    const over = Math.floor((elapsedMs - targetMs) / 1000);
    return over > 0 ? `Objectif atteint · +${over} s` : `Objectif atteint · ${targetSec} s`;
  }
  if (running) return 'En cours';
  if (elapsedMs > 0) return 'En pause';
  return `Prêt · objectif ${targetSec} s`;
}

export function holdToggleLabel(running: boolean, elapsedMs: number): string {
  if (running) return 'Pause';
  return elapsedMs > 0 ? 'Reprendre' : 'Démarrer';
}

const dateFormatter = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

const timeFormatter = new Intl.DateTimeFormat('fr-FR', {
  hour: '2-digit',
  minute: '2-digit',
});

export function formatFinishedWhen(timestamp: number): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '';
  const day = dateFormatter.format(date);
  const capitalized = day.charAt(0).toUpperCase() + day.slice(1);
  return `${capitalized} · ${timeFormatter.format(date)}`;
}

export function nextSessionAfter(session: SessionId): SessionId {
  return nextPresetSessionId(session);
}
