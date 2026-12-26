import { useSyncExternalStore } from 'react';

import { authService, type AuthService, type AuthState } from './authService';

/** État d'authentification observé par les écrans (service partagé par défaut). */
export function useAuthState(service: AuthService = authService): AuthState {
  return useSyncExternalStore(service.subscribe, service.getState, service.getState);
}
