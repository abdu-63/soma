import { useEffect, useState } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';

/**
 * Équivalents natifs des préférences CSS de la PWA.
 * - Mouvement réduit : API système disponible sur iOS et Android.
 * - Transparence réduite : API iOS uniquement (Android n'expose pas ce réglage).
 * - Contraste élevé : « Augmenter le contraste » sur iOS, « Texte à contraste élevé »
 *   sur Android ; c'est la meilleure approximation native de `prefers-contrast: more`.
 * Les valeurs sont initialisées à false puis synchronisées dès la première requête.
 */

function subscribe(
  eventName:
    | 'reduceMotionChanged'
    | 'reduceTransparencyChanged'
    | 'darkerSystemColorsChanged'
    | 'highTextContrastChanged',
  onChange: (enabled: boolean) => void
): () => void {
  try {
    const subscription = AccessibilityInfo.addEventListener(eventName, onChange);
    return () => subscription.remove();
  } catch {
    // API indisponible dans certains environnements (tests, anciennes versions) : on garde false.
    return () => {};
  }
}

export function useReduceMotionEnabled(): boolean {
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.resolve()
      .then(() => AccessibilityInfo.isReduceMotionEnabled())
      .then((value) => {
        if (active) setEnabled(Boolean(value));
      })
      .catch(() => {
        // Requête indisponible : on conserve la valeur par défaut.
      });
    const unsubscribe = subscribe('reduceMotionChanged', (value) => setEnabled(Boolean(value)));
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  return enabled;
}

export function useReduceTransparencyEnabled(): boolean {
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    let active = true;
    Promise.resolve()
      .then(() => AccessibilityInfo.isReduceTransparencyEnabled())
      .then((value) => {
        if (active) setEnabled(Boolean(value));
      })
      .catch(() => {
        // Requête indisponible : on conserve la valeur par défaut.
      });
    const unsubscribe = subscribe('reduceTransparencyChanged', (value) =>
      setEnabled(Boolean(value))
    );
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  return enabled;
}

export function useHighContrastEnabled(): boolean {
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    if (Platform.OS !== 'ios' && Platform.OS !== 'android') return;
    let active = true;

    if (Platform.OS === 'ios') {
      Promise.resolve()
        .then(() => AccessibilityInfo.isDarkerSystemColorsEnabled())
        .then((value) => {
          if (active) setEnabled(Boolean(value));
        })
        .catch(() => {
          // Requête indisponible : on conserve la valeur par défaut.
        });
      const unsubscribe = subscribe('darkerSystemColorsChanged', (value) =>
        setEnabled(Boolean(value))
      );
      return () => {
        active = false;
        unsubscribe();
      };
    }

    Promise.resolve()
      .then(() => AccessibilityInfo.isHighTextContrastEnabled())
      .then((value) => {
        if (active) setEnabled(Boolean(value));
      })
      .catch(() => {
        // Requête indisponible : on conserve la valeur par défaut.
      });
    const unsubscribe = subscribe('highTextContrastChanged', (value) => setEnabled(Boolean(value)));
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  return enabled;
}
