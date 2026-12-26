import * as Haptics from 'expo-haptics';

/**
 * Retour haptique du lecteur.
 *
 * La PWA utilisait `navigator.vibrate` avec des motifs (nombre ou tableau).
 * Sur natif : un nombre correspond à un impact léger (validation de série,
 * ajustement, navigation), un tableau aux moments forts (fin de repos,
 * objectif de gainage atteint, fin de séance) et déclenche un succès.
 */
export function triggerHaptic(pattern: number | number[]): void {
  try {
    if (Array.isArray(pattern)) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      return;
    }
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  } catch {
    // Appareil sans moteur haptique ou module indisponible : aucun crash.
  }
}
