import { supabase } from '@/auth/supabase';

import { createSupabaseAccountClient, type AccountCloudClient } from './types';

/** Client cloud par défaut de l'app, ou `null` si Supabase n'est pas configuré. */
export const defaultAccountCloudClient: AccountCloudClient | null = supabase
  ? createSupabaseAccountClient(supabase)
  : null;
