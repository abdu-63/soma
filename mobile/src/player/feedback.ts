import { playChimeSound, primeChimeAudio } from '@/feedback/audio';
import { triggerHaptic } from '@/feedback/haptics';
import { setPlayerKeepAwake } from '@/feedback/keepAwake';

/**
 * Points d'appel sensoriels du lecteur.
 *
 * P0.7 branche derrière cette interface les services natifs : `expo-audio`
 * (carillon), `expo-haptics` (retour haptique) et `expo-keep-awake`
 * (écran allumé). Le lecteur reste inchangé ; les tests peuvent espionner ces
 * méthodes ou mocker les modules natifs.
 */
export interface PlayerFeedback {
  /** Vibration courte ou motif (ex. `[18, 40, 18]`). */
  haptic(pattern: number | number[]): void;
  /** Prépare le moteur audio si le son est activé dans les réglages. */
  primeAudio(soundEnabled: boolean): void;
  /** Joue le carillon (deux notes, ou quatre pour fêter la fin) si `soundEnabled`. */
  playChime(celebrate: boolean, soundEnabled: boolean): void;
  /** Active ou relâche le maintien de l'écran allumé. */
  setKeepAwake(active: boolean): void;
}

export const playerFeedback: PlayerFeedback = {
  haptic(pattern) {
    triggerHaptic(pattern);
  },
  primeAudio(soundEnabled) {
    primeChimeAudio(soundEnabled);
  },
  playChime(celebrate, soundEnabled) {
    playChimeSound(celebrate, soundEnabled);
  },
  setKeepAwake(active) {
    setPlayerKeepAwake(active);
  },
};
