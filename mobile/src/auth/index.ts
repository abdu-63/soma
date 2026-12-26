export {
  AUTH_ERRORS,
  AuthService,
  authService,
  authStatusLabel,
  isValidCode,
  isValidEmail,
  mapAuthError,
  normalizeEmail,
  type AuthActionResult,
  type AuthClient,
  type AuthErrorContext,
  type AuthState,
  type AuthStatus,
} from './authService';
export {
  createSecureStoreAdapter,
  SECURE_STORE_CHUNK_BYTES,
  secureStoreAdapter,
  splitUtf8Chunks,
  type SecureChunkedStorage,
  type SecureKeyValueBackend,
} from './secureStorage';
export { supabase } from './supabase';
export { useAuthState } from './useAuthState';
