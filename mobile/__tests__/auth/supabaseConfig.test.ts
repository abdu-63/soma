import type { createClient } from '@supabase/supabase-js';

import { createSupabaseClient } from '@/auth/supabase';

describe('Configuration du client Supabase', () => {
  it('retourne null si la configuration est absente ou l’URL malformée', () => {
    expect(createSupabaseClient(undefined, undefined)).toBeNull();
    expect(createSupabaseClient('   ', 'cle-publique-test')).toBeNull();
    expect(createSupabaseClient('https://example.supabase.co', '')).toBeNull();
    expect(createSupabaseClient('pas-une-url', 'cle-publique-test')).toBeNull();
    expect(createSupabaseClient('ftp://example.supabase.co', 'cle-publique-test')).toBeNull();
    expect(createSupabaseClient('https://', 'cle-publique-test')).toBeNull();
  });

  it('retourne null sans logguer si createClient lève', () => {
    const logSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const factory = (() => {
      throw new Error('configuration invalide');
    }) as unknown as typeof createClient;

    expect(
      createSupabaseClient('https://example.supabase.co', 'cle-publique-test', factory)
    ).toBeNull();
    expect(logSpy).not.toHaveBeenCalled();
    logSpy.mockRestore();
  });

  it('crée un client pour une URL valide', () => {
    const client = createSupabaseClient('https://example.supabase.co', 'cle-publique-test');
    expect(client).not.toBeNull();
  });
});
