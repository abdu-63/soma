import { useSyncExternalStore } from 'react';
import { AccessibilityInfo } from 'react-native';

const TOAST_DURATION_MS = 2400;

let message: string | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): string | null {
  return message;
}

function announceToast(next: string): void {
  try {
    if (typeof AccessibilityInfo.announceForAccessibility === 'function') {
      AccessibilityInfo.announceForAccessibility(next);
    }
  } catch {
    // Annonce vocale indisponible dans cet environnement.
  }
}

/**
 * Affiche un message éphémère (ex. « Séance abandonnée ») et l'annonce une seule
 * fois aux lecteurs d'écran (iOS et Android).
 */
export function showToast(next: string, durationMs: number = TOAST_DURATION_MS): void {
  announceToast(next);
  message = next;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    message = null;
    emit();
  }, durationMs);
  emit();
}

export function hideToast(): void {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  if (message === null) return;
  message = null;
  emit();
}

export function useToastMessage(): string | null {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
