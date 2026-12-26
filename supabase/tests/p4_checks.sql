-- =============================================================================
-- Soma — contrôles en LECTURE SEULE du lot P4 (migrations 0009 et 0010)
-- Fichier : supabase/tests/p4_checks.sql
--
-- À exécuter dans le SQL Editor du projet Soma oxxdlmnhbnbvdblyafxx ou via une
-- connexion Postgres en lecture seule. Aucune écriture.
--
-- État de référence : 0009 (`20261226000009_p4_shares.sql`) APPLIQUÉE ; 0010
-- (`20261226000010_p4_fixes.sql`) PRÉPARÉE, NON APPLIQUÉE. Avant application de
-- 0010, les contrôles 1, 2, 3, 5, 6 et 7 affichent `OK` ; les contrôles 4 et 8
-- affichent `A_APPLIQUER_0010`. Avant application de 0009, les contrôles
-- concernés affichent `A_APPLIQUER_0009` sans erreur SQL (gardes to_regclass /
-- to_regprocedure). Après application de 0010 : les 8 contrôles `OK`.
--
-- Décisions vérifiées :
--   - `shares.token_hash` = SHA-256 hexadécimal (64) ; jeton jamais stocké clair.
--   - `shares.payload` = instantané JSON objet borné à 32 Ko, sans donnée perso.
--   - `share_imports` trace les imports par utilisateur (unique partage+user),
--     ne contient pas la copie locale.
--   - 0010 : `authenticated` n'a plus que SELECT sur `shares` (aucune policy
--     d'écriture directe) ; écritures uniquement via RPC `security definer`.
--   - RPC 0009 : create (authenticated + consentement actif), resolve (anon +
--     authenticated, erreur générique), revoke (authenticated propriétaire),
--     record import (authenticated, lien actif, idempotent) ; toutes
--     `security definer` avec `search_path = ''`.
--   - RPC 0010 : create durcie (types JSON stricts, clés inconnues/doublons
--     refusés, version courante `v1-2026-12-26` du consentement, plafond 50
--     partages actifs), `soma_revoke_consent` révoque les partages actifs lors
--     d'un retrait `privacy_policy`, `soma_purge_shares` purge les liens
--     révoqués/expirés au-delà de la rétention (30 j par défaut).
--
-- Scénario comportemental à rejouer dans une transaction annulée (begin; … rollback;)
-- ou sur une base de test, avec un compte authentifié A et un compte B, et un
-- appel `anon` séparé (clé anon / rôle anon) :
--   1. A sans consentement actif (ou avec une version obsolète) appelle
--      soma_create_share(payload valide) → erreur 42501 « Consentement requis… ».
--   2. A accepte la version courante (soma_accept_consent('privacy_policy',
--      'v1-2026-12-26',null)) puis appelle soma_create_share(payload) → réponse
--      jsonb avec `share_id`, `token` (32 hex), `created_at`, `expires_at`
--      (~90 j si p_expires_at NULL). Vérifier en base : 1 ligne shares de A,
--      token_hash = encode(digest(token,'sha256'),'hex') ≠ token, payload
--      identique, aucune trace du token en clair.
--      Payload invalide (0010) : clé inconnue, programName numérique, séance en
--      double, exercice en double dans une séance, sets = 11, > 32 Ko,
--      p_expires_at passée → 22023.
--      Plafond (0010) : avec 50 partages actifs de A, un 51e appel → 54000
--      « Limite de 50 partages actifs atteinte… » ; révoquer/expirer un lien
--      libère une place.
--   3. anon appelle soma_resolve_share(token) → payload + share_id + program_name
--      + dates, SANS owner_id ni token_hash. un exercice inconnu du catalogue est
--      accepté (chaîne 1–64) et résolu côté mobile en « Exercice retiré du catalogue ».
--   4. anon appelle soma_resolve_share('000…000') ou un token de format invalide
--      → même erreur générique 22023 « Lien de partage introuvable, expiré ou
--      révoqué » (aucune différence inconnu / expiré / révoqué).
--   5. B (authenticated) appelle soma_record_share_import(token) → ligne
--      share_imports (share_id, user_id = B, source_program_name) ; second appel
--      → idempotent (1 seule ligne, même imported_at).
--   6. B ne voit que ses propres lignes share_imports et ne voit aucune ligne
--      shares de A (RLS) ; B appelle soma_revoke_share(share_id de A) → false et
--      revoked_at reste NULL.
--   7. A appelle soma_revoke_share(share_id) → true ; revoked_at non NULL ;
--      second appel → false. soma_resolve_share(token) → erreur générique 22023.
--      soma_record_share_import(token) par B → erreur 22023 (nouveaux imports
--      bloqués). La copie locale déjà importée par B n'est pas concernée (hors DB).
--   8. A crée un partage avec p_expires_at = now() + interval '1 minute', forcer
--      expires_at dans le passé (UPDATE service_role / postgres) puis résoudre →
--      erreur générique 22023.
--   9. anon : EXECUTE refusé sur soma_create_share, soma_revoke_share,
--      soma_record_share_import, soma_purge_shares ; SELECT/INSERT/UPDATE/DELETE
--      directs refusés sur les tables. authenticated (0010) : SELECT seul sur
--      shares (INSERT/UPDATE/DELETE directs refusés : 42501), SELECT seul sur
--      share_imports ; impossible de dé-révoquer un partage ou d'en insérer un
--      sans passer par soma_create_share.
--  10. Retrait du consentement (0010) : A appelle soma_revoke_consent('privacy_policy',
--      null) → ses partages actifs reçoivent revoked_at (soma_resolve_share →
--      erreur générique) ; les partages de B restent intacts. Ré-accord possible.
--  11. Purge (0010) : sur un partage révoqué/expiré depuis plus de 30 jours,
--      A appelle soma_purge_shares() → ligne supprimée (share_imports en cascade),
--      retourne le nombre supprimé ; les liens récents et les liens d'autres
--      comptes ne sont pas touchés ; soma_purge_shares(0) → 22023.
--  12. delete_own_account() par A supprime ses shares (cascade share_imports) ;
--      par B supprime ses share_imports sans toucher aux partages de A.
-- =============================================================================

-- 1. Tables, colonnes, types et nullabilité
select '1. tables shares et share_imports (colonnes, types, nullabilité)' as controle,
       case when to_regclass('public.shares') is null
                  or to_regclass('public.share_imports') is null then 'A_APPLIQUER_0009'
            when (
              select count(*)
                from information_schema.columns
               where table_schema = 'public'
                 and (
                   (table_name = 'shares' and (
                     (column_name = 'id' and data_type = 'uuid' and is_nullable = 'NO')
                     or (column_name = 'owner_id' and data_type = 'uuid' and is_nullable = 'NO')
                     or (column_name = 'token_hash' and data_type = 'text' and is_nullable = 'NO')
                     or (column_name = 'program_key' and data_type = 'text' and is_nullable = 'YES')
                     or (column_name = 'program_name' and data_type = 'text' and is_nullable = 'NO')
                     or (column_name = 'payload' and data_type = 'jsonb' and is_nullable = 'NO')
                     or (column_name = 'created_at' and data_type = 'timestamp with time zone' and is_nullable = 'NO')
                     or (column_name = 'expires_at' and data_type = 'timestamp with time zone' and is_nullable = 'YES')
                     or (column_name = 'revoked_at' and data_type = 'timestamp with time zone' and is_nullable = 'YES')
                   ))
                   or (table_name = 'share_imports' and (
                     (column_name = 'id' and data_type = 'uuid' and is_nullable = 'NO')
                     or (column_name = 'share_id' and data_type = 'uuid' and is_nullable = 'NO')
                     or (column_name = 'user_id' and data_type = 'uuid' and is_nullable = 'NO')
                     or (column_name = 'source_program_name' and data_type = 'text' and is_nullable = 'YES')
                     or (column_name = 'imported_at' and data_type = 'timestamp with time zone' and is_nullable = 'NO')
                   ))
                 )
            ) = 14 then 'OK' else 'ECHEC' end as resultat;

-- 2. Contraintes (format hash, unicité, bornes, FK cascade) — robuste sans 0009
select '2. contraintes shares et share_imports' as controle,
       case when to_regclass('public.shares') is null
                  or to_regclass('public.share_imports') is null then 'A_APPLIQUER_0009'
            when (
              select count(*)
                from pg_constraint c
                join pg_class t on t.oid = c.conrelid
                join pg_namespace n on n.oid = t.relnamespace
               where n.nspname = 'public'
                 and t.relname in ('shares', 'share_imports')
                 and c.conname in (
                   'shares_token_hash_format_check',
                   'shares_program_key_check',
                   'shares_program_name_check',
                   'shares_payload_object_check',
                   'shares_payload_size_check',
                   'shares_expires_after_created_check',
                   'share_imports_share_user_unique',
                   'share_imports_source_program_name_check'
                 )
            ) = 8
            and exists (
              select 1
                from pg_constraint c
                join pg_class t on t.oid = c.conrelid
                join pg_namespace n on n.oid = t.relnamespace
               where n.nspname = 'public'
                 and t.relname = 'shares'
                 and c.conname = 'shares_token_hash_key'
                 and c.contype = 'u'
            )
            and exists (
              select 1
                from pg_constraint c
                join pg_class t on t.oid = c.conrelid
                join pg_namespace n on n.oid = t.relnamespace
               where n.nspname = 'public'
                 and t.relname = 'shares'
                 and c.conname = 'shares_owner_id_fkey'
                 and c.confrelid = to_regclass('auth.users')
                 and c.confdeltype = 'c'
            )
            and exists (
              select 1
                from pg_constraint c
                join pg_class t on t.oid = c.conrelid
                join pg_namespace n on n.oid = t.relnamespace
               where n.nspname = 'public'
                 and t.relname = 'share_imports'
                 and c.conname = 'share_imports_share_id_fkey'
                 and c.confrelid = to_regclass('public.shares')
                 and c.confdeltype = 'c'
            )
            and exists (
              select 1
                from pg_constraint c
                join pg_class t on t.oid = c.conrelid
                join pg_namespace n on n.oid = t.relnamespace
               where n.nspname = 'public'
                 and t.relname = 'share_imports'
                 and c.conname = 'share_imports_user_id_fkey'
                 and c.confrelid = to_regclass('auth.users')
                 and c.confdeltype = 'c'
            )
            then 'OK' else 'ECHEC' end as resultat;

-- 3. Index attendus
select '3. index shares et share_imports' as controle,
       case when to_regclass('public.shares') is null
                  or to_regclass('public.share_imports') is null then 'A_APPLIQUER_0009'
            when (
              select count(*)
                from pg_indexes
               where schemaname = 'public'
                 and indexname in (
                   'shares_owner_created_idx',
                   'shares_owner_program_idx',
                   'shares_active_expires_idx',
                   'share_imports_user_imported_idx',
                   'share_imports_share_idx'
                 )
            ) = 5 then 'OK' else 'ECHEC' end as resultat;

-- 4. RLS durcie 0010 : lecture seule propriétaire sur shares, aucun accès anon
select '4. RLS durcie et privilèges directs (0010)' as controle,
       case when to_regclass('public.shares') is null
                  or to_regclass('public.share_imports') is null then 'A_APPLIQUER_0009'
            when
              (select relrowsecurity from pg_class where oid = 'public.shares'::regclass)
              and (select relrowsecurity from pg_class where oid = 'public.share_imports'::regclass)
              and (select count(*) from pg_policies
                    where schemaname = 'public' and tablename = 'shares'
                      and policyname = 'shares_select_own') = 1
              and (select count(*) from pg_policies
                    where schemaname = 'public' and tablename = 'shares') = 1
              and (select count(*) from pg_policies
                    where schemaname = 'public' and tablename = 'share_imports'
                      and policyname = 'share_imports_select_own') = 1
              and not has_table_privilege('anon', 'public.shares', 'select')
              and not has_table_privilege('anon', 'public.shares', 'insert')
              and not has_table_privilege('anon', 'public.shares', 'update')
              and not has_table_privilege('anon', 'public.shares', 'delete')
              and not has_table_privilege('anon', 'public.share_imports', 'select')
              and not has_table_privilege('anon', 'public.share_imports', 'insert')
              and has_table_privilege('authenticated', 'public.shares', 'select')
              and not has_table_privilege('authenticated', 'public.shares', 'insert')
              and not has_table_privilege('authenticated', 'public.shares', 'update')
              and not has_table_privilege('authenticated', 'public.shares', 'delete')
              and has_table_privilege('authenticated', 'public.share_imports', 'select')
              and not has_table_privilege('authenticated', 'public.share_imports', 'insert')
              and has_table_privilege('service_role', 'public.shares', 'select')
              and has_table_privilege('service_role', 'public.share_imports', 'select')
            then 'OK'
            when
              has_table_privilege('authenticated', 'public.shares', 'insert')
              or (select count(*) from pg_policies
                    where schemaname = 'public' and tablename = 'shares') = 4
            then 'A_APPLIQUER_0010'
            else 'ECHEC' end as resultat;

-- 5. RPC 0009 : signatures, security definer, search_path vide
select '5. RPC partage 0009 (signatures, security definer, search_path)' as controle,
       case when count(*) = 4 then 'OK'
            when to_regprocedure('public.soma_create_share(jsonb, timestamptz, text)') is null
            then 'A_APPLIQUER_0009'
            else 'ECHEC' end as resultat
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and ((p.proname = 'soma_create_share'
         and pg_get_function_identity_arguments(p.oid) =
             'p_payload jsonb, p_expires_at timestamp with time zone, p_program_key text'
         and p.prorettype = 'jsonb'::regtype
         and pg_get_function_arguments(p.oid) ilike '%p_expires_at timestamp with time zone DEFAULT NULL%'
         and pg_get_function_arguments(p.oid) ilike '%p_program_key text DEFAULT NULL%')
     or (p.proname = 'soma_resolve_share'
         and pg_get_function_identity_arguments(p.oid) = 'p_token text'
         and p.prorettype = 'jsonb'::regtype)
     or (p.proname = 'soma_revoke_share'
         and pg_get_function_identity_arguments(p.oid) = 'p_share_id uuid'
         and p.prorettype = 'boolean'::regtype)
     or (p.proname = 'soma_record_share_import'
         and pg_get_function_identity_arguments(p.oid) = 'p_token text'
         and p.prorettype = 'jsonb'::regtype))
   and p.prosecdef
   and exists (
     select 1
       from unnest(coalesce(p.proconfig, '{}'::text[])) as cfg
      where cfg like 'search_path=%'
   );

-- 6. Privilèges EXECUTE des RPC 0009 (anon : resolve uniquement)
select '6. privilèges EXECUTE des RPC partage 0009' as controle,
       case when to_regprocedure('public.soma_create_share(jsonb, timestamptz, text)') is null
                  or to_regprocedure('public.soma_resolve_share(text)') is null
                  or to_regprocedure('public.soma_revoke_share(uuid)') is null
                  or to_regprocedure('public.soma_record_share_import(text)') is null
            then 'A_APPLIQUER_0009'
            when
              not has_function_privilege('anon', 'public.soma_create_share(jsonb, timestamptz, text)', 'execute')
              and has_function_privilege('authenticated', 'public.soma_create_share(jsonb, timestamptz, text)', 'execute')
              and has_function_privilege('service_role', 'public.soma_create_share(jsonb, timestamptz, text)', 'execute')
              and has_function_privilege('anon', 'public.soma_resolve_share(text)', 'execute')
              and has_function_privilege('authenticated', 'public.soma_resolve_share(text)', 'execute')
              and has_function_privilege('service_role', 'public.soma_resolve_share(text)', 'execute')
              and not has_function_privilege('anon', 'public.soma_revoke_share(uuid)', 'execute')
              and has_function_privilege('authenticated', 'public.soma_revoke_share(uuid)', 'execute')
              and has_function_privilege('service_role', 'public.soma_revoke_share(uuid)', 'execute')
              and not has_function_privilege('anon', 'public.soma_record_share_import(text)', 'execute')
              and has_function_privilege('authenticated', 'public.soma_record_share_import(text)', 'execute')
              and has_function_privilege('service_role', 'public.soma_record_share_import(text)', 'execute')
            then 'OK' else 'ECHEC' end as resultat;

-- 7. Corps des RPC 0009 : hash SHA-256, jeton aléatoire, consentement, erreur générique
select '7. corps des RPC partage (hash, jeton, consentement, erreur générique)' as controle,
       case when to_regprocedure('public.soma_create_share(jsonb, timestamptz, text)') is null
                  or to_regprocedure('public.soma_resolve_share(text)') is null
                  or to_regprocedure('public.soma_revoke_share(uuid)') is null
                  or to_regprocedure('public.soma_record_share_import(text)') is null
            then 'A_APPLIQUER_0009'
            when
              (select position('extensions.digest' in pg_get_functiondef(p.oid)) > 0
                 and position('sha256' in lower(pg_get_functiondef(p.oid))) > 0
                 and position('extensions.gen_random_bytes(16)' in pg_get_functiondef(p.oid)) > 0
                 and position('auth.uid()' in lower(pg_get_functiondef(p.oid))) > 0
                 and position('privacy_policy' in pg_get_functiondef(p.oid)) > 0
                 and position('revoked_at is null' in lower(pg_get_functiondef(p.oid))) > 0
                 and position('365 days' in lower(pg_get_functiondef(p.oid))) > 0
               from pg_proc p
               join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = 'soma_create_share')
              and
              (select position('extensions.digest' in pg_get_functiondef(p.oid)) > 0
                 and position('revoked_at is not null' in lower(pg_get_functiondef(p.oid))) > 0
                 and position('expires_at <= v_now' in lower(pg_get_functiondef(p.oid))) > 0
                 and position('Lien de partage introuvable, expiré ou révoqué' in pg_get_functiondef(p.oid)) > 0
                 and position('''owner_id''' in pg_get_functiondef(p.oid)) = 0
                 and position('v_share.owner_id' in lower(pg_get_functiondef(p.oid))) = 0
                 and position('token_hash' in pg_get_functiondef(p.oid)) > 0
               from pg_proc p
               join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = 'soma_resolve_share')
              and
              (select position('owner_id = v_user' in lower(pg_get_functiondef(p.oid))) > 0
                 and position('revoked_at is null' in lower(pg_get_functiondef(p.oid))) > 0
                 and position('clock_timestamp()' in lower(pg_get_functiondef(p.oid))) > 0
               from pg_proc p
               join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = 'soma_revoke_share')
              and
              (select position('on conflict (share_id, user_id) do nothing' in lower(pg_get_functiondef(p.oid))) > 0
                 and position('revoked_at is not null' in lower(pg_get_functiondef(p.oid))) > 0
                 and position('Lien de partage introuvable, expiré ou révoqué' in pg_get_functiondef(p.oid)) > 0
               from pg_proc p
               join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = 'soma_record_share_import')
            then 'OK' else 'ECHEC' end as resultat;

-- 8. Correctifs 0010 : validation durcie, version consentement, plafond 50,
--    révocation des partages au retrait du consentement, purge dédiée
select '8. correctifs 0010 (validation, plafond, retrait consentement, purge)' as controle,
       case when to_regprocedure('public.soma_create_share(jsonb, timestamptz, text)') is null
                  or to_regprocedure('public.soma_revoke_consent(text, text)') is null
                  or to_regprocedure('public.soma_purge_shares(integer)') is null
            then 'A_APPLIQUER_0010'
            when
              (select position('v1-2026-12-26' in pg_get_functiondef(p.oid)) > 0
                 and position('jsonb_typeof' in lower(pg_get_functiondef(p.oid))) > 0
                 and position('champ inattendu' in lower(pg_get_functiondef(p.oid))) > 0
                 and position('dupliqué' in lower(pg_get_functiondef(p.oid))) > 0
                 and position('>= 50' in pg_get_functiondef(p.oid)) > 0
                 and position('54000' in pg_get_functiondef(p.oid)) > 0
               from pg_proc p
               join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = 'soma_create_share')
              and
              (select position('update public.shares' in lower(pg_get_functiondef(p.oid))) > 0
                 and position('revoked_at = v_now' in lower(pg_get_functiondef(p.oid))) > 0
                 and position('privacy_policy' in pg_get_functiondef(p.oid)) > 0
               from pg_proc p
               join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = 'soma_revoke_consent')
              and
              (select position('delete from public.shares' in lower(pg_get_functiondef(p.oid))) > 0
                 and position('owner_id = v_user' in lower(pg_get_functiondef(p.oid))) > 0
                 and position('make_interval' in lower(pg_get_functiondef(p.oid))) > 0
                 and p.prosecdef
                 and exists (
                   select 1
                     from unnest(coalesce(p.proconfig, '{}'::text[])) as cfg
                    where cfg like 'search_path=%'
                 )
               from pg_proc p
               join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = 'soma_purge_shares')
              and
              not has_function_privilege('anon', 'public.soma_purge_shares(integer)', 'execute')
              and has_function_privilege('authenticated', 'public.soma_purge_shares(integer)', 'execute')
              and has_function_privilege('service_role', 'public.soma_purge_shares(integer)', 'execute')
            then 'OK' else 'A_APPLIQUER_0010' end as resultat;
