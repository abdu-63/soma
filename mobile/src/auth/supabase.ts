import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import { secureStoreAdapter } from './secureStorage';

const SUPABASE_URL_PATTERN = /^https?:\/\/[^\s/]+(?:[/?#]\S*)?$/i;

/**
 * Construit le client Supabase si la configuration publique est valide.
 * Une URL malformée ou une erreur de `createClient` renvoie `null` sans
 * journaliser la clé : l'app reste utilisable en local.
 */
export function createSupabaseClient(
  urlValue: string | undefined,
  keyValue: string | undefined,
  factory: typeof createClient = createClient
): SupabaseClient | null {
  const url = urlValue?.trim() ?? '';
  const key = keyValue?.trim() ?? '';
  if (url.length === 0 || key.length === 0) return null;
  if (!SUPABASE_URL_PATTERN.test(url)) return null;
  try {
    return factory(url, key, {
      auth: {
        storage: secureStoreAdapter,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
      },
    });
  } catch {
    return null;
  }
}

/** Client partagé, ou `null` si les variables `EXPO_PUBLIC_*` sont absentes/invalides. */
export const supabase: SupabaseClient | null = createSupabaseClient(
  process.env.EXPO_PUBLIC_SUPABASE_URL,
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY
);
