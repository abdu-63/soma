import { clamp } from '@/domain';

/** Circonférences de référence de la PWA (rayons 52 et 96), simulées par un anneau à pastilles. */
export const HOLD_CIRCUMFERENCE = 2 * Math.PI * 52;
export const REST_CIRCUMFERENCE = 2 * Math.PI * 96;

export const HOLD_RING_SIZE = 112;
export const HOLD_RING_STROKE = 8;
export const REST_RING_SIZE = 212;
export const REST_RING_STROKE = 9;

/** Décalage de trait du chrono de tenue : l'anneau se remplit jusqu'à l'objectif. */
export function holdDashOffset(elapsedMs: number, targetMs: number): number {
  const frac = targetMs > 0 ? clamp(elapsedMs / targetMs, 0, 1) : 0;
  return HOLD_CIRCUMFERENCE * (1 - frac);
}

export function holdRingProgress(elapsedMs: number, targetMs: number): number {
  if (targetMs <= 0) return 0;
  return clamp(1 - holdDashOffset(elapsedMs, targetMs) / HOLD_CIRCUMFERENCE, 0, 1);
}

/** Décalage de trait du repos : l'anneau se vide au fil du compte à rebours. */
export function restDashOffset(remainingMs: number, totalMs: number): number {
  const frac = totalMs > 0 ? clamp(remainingMs / totalMs, 0, 1) : 0;
  return REST_CIRCUMFERENCE * (1 - frac);
}

export function restRingProgress(remainingMs: number, totalMs: number): number {
  if (totalMs <= 0) return 0;
  return clamp(1 - restDashOffset(remainingMs, totalMs) / REST_CIRCUMFERENCE, 0, 1);
}
