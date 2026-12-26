import { useEffect } from 'react';
import { AppState } from 'react-native';

import { ensureScreenAwakeAvailability, setAppForeground, setGlobalKeepAwake } from './keepAwake';

/** Maintient l'écran allumé tant que l'app est au premier plan. */
export function useScreenAwake(): void {
  useEffect(() => {
    setAppForeground(AppState.currentState === 'active' || AppState.currentState == null);
    setGlobalKeepAwake(true);
    void ensureScreenAwakeAvailability();
    const subscription = AppState.addEventListener('change', (next) => {
      setAppForeground(next === 'active');
    });
    return () => {
      subscription.remove();
      setGlobalKeepAwake(false);
    };
  }, []);
}
