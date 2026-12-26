import { useEffect } from 'react';
import { AccessibilityInfo, AppState } from 'react-native';

import { sessionFinished } from '@/domain';
import { stateStore } from '@/storage';

import { completeSession, resolveRest } from './engine';
import { playerFeedback } from './feedback';
import { showToast } from './notices';

let watcherCount = 0;
let playerVisibleCount = 0;
let interval: ReturnType<typeof setInterval> | null = null;
let unsubscribeStore: (() => void) | null = null;
let appStateSubscription: { remove: () => void } | null = null;
let ticking = false;

function announceRestEnd(): void {
  try {
    AccessibilityInfo.announceForAccessibility('Repos terminé');
  } catch {
    // Annonce vocale indisponible dans cet environnement.
  }
}

function announceCompletion(): void {
  try {
    AccessibilityInfo.announceForAccessibility('Séance enregistrée. Bien joué.');
  } catch {
    // Annonce vocale indisponible dans cet environnement.
  }
}

function tick(): void {
  if (ticking) return;
  ticking = true;
  try {
    // En arrière-plan (Android notamment), le minuteur continue mais on ne joue
    // aucun retour : le repos expiré sera résolu au retour au premier plan.
    if (AppState.currentState !== 'active') return;
    const current = stateStore.getState();
    const rest = current.active?.rest;
    if (!rest || rest.endsAt > Date.now()) return;
    const result = resolveRest(current);
    if (!result.resolved) return;
    let next = result.state;
    let completed = false;
    if (next.active && sessionFinished(next.active)) {
      const completion = completeSession(next, Date.now());
      next = completion.state;
      completed = completion.outcome === 'completion';
    }
    if (completed) {
      // Le surveillant ne rend pas de vue : il joue le retour de fin de séance
      // (carillon, haptique, annonce) et le log est enregistré dans l'historique.
      playerFeedback.haptic([20, 45, 20, 45, 30]);
      playerFeedback.playChime(true, current.settings.sound);
      if (playerVisibleCount > 0) {
        announceCompletion();
      } else {
        showToast('Séance terminée · bien joué');
      }
    } else {
      playerFeedback.haptic([18, 40, 18]);
      playerFeedback.playChime(false, current.settings.sound);
      if (playerVisibleCount > 0) {
        announceRestEnd();
      } else {
        showToast('Repos terminé · à toi de jouer');
      }
    }
    stateStore.setState(next);
  } finally {
    ticking = false;
  }
}

function syncTimer(): void {
  const hasRest = Boolean(stateStore.getState().active?.rest);
  if (hasRest) {
    if (interval === null) {
      interval = setInterval(tick, 200);
      tick();
    }
    return;
  }
  if (interval !== null) {
    clearInterval(interval);
    interval = null;
  }
}

function startMonitor(): void {
  unsubscribeStore = stateStore.subscribe(syncTimer);
  appStateSubscription = AppState.addEventListener('change', (next) => {
    if (next === 'active') tick();
  });
  syncTimer();
}

function stopMonitor(): void {
  if (interval !== null) {
    clearInterval(interval);
    interval = null;
  }
  unsubscribeStore?.();
  unsubscribeStore = null;
  appStateSubscription?.remove();
  appStateSubscription = null;
  ticking = false;
}

/**
 * Décompte global du repos : continue même si le lecteur est fermé ou minimisé,
 * résout le repos à l'échéance, joue le carillon et prévient l'utilisateur.
 * Le point de montage unique en production est `RestWatcher` dans `app/_layout.tsx` ;
 * le refcount permet aux tests isolés du lecteur de monter aussi `useRestMonitor`
 * sans créer un second intervalle.
 */
export function useRestMonitor(): void {
  useEffect(() => {
    watcherCount += 1;
    if (watcherCount === 1) startMonitor();
    return () => {
      watcherCount = Math.max(0, watcherCount - 1);
      if (watcherCount === 0) stopMonitor();
    };
  }, []);
}

/** Signale que le lecteur est ouvert (toast uniquement lorsqu'il est fermé). */
export function usePlayerPresence(): void {
  useEffect(() => {
    playerVisibleCount += 1;
    return () => {
      playerVisibleCount = Math.max(0, playerVisibleCount - 1);
    };
  }, []);
}

/** Point de montage racine du décompte de repos. */
export function RestWatcher(): null {
  useRestMonitor();
  return null;
}
