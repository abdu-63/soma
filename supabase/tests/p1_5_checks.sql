-- =============================================================================
-- Soma — contrôles en LECTURE SEULE du lot P1.5 (migrations 0006 et 0007)
-- Fichier : supabase/tests/p1_5_checks.sql
--
-- À exécuter dans le SQL Editor du projet Soma oxxdlmnhbnbvdblyafxx. Aucune
-- écriture. La migration 0006 est appliquée ; la migration 0007
-- (20261226000007_p1_5_fixes.sql) est à appliquer par le coordinateur : le
-- contrôle 5 affiche `A_APPLIQUER_0007` tant qu'elle ne l'est pas, puis `OK`.
--
-- Scénario comportemental à rejouer dans une transaction annulée (begin; … rollback;)
-- ou sur une base de test, avec un compte authentifié A et un compte B :
--   1. A appelle soma_accept_consent('privacy_policy','v1-2026-12-26','https://…/privacy.html')
--      → 1 ligne consents (user_id = A, granted_at non null, revoked_at null).
--   2. A rappelle la même RPC → toujours 1 ligne (upsert idempotent), granted_at mis à jour.
--   3. A appelle soma_accept_consent('privacy_policy','v2-test',null) (0007) →
--      la version v1-2026-12-26 de A est révoquée (revoked_at non null) et
--      v2-test est active (revoked_at null). Les lignes de B sont intactes.
--   4. A appelle soma_revoke_consent('privacy_policy', null) → retourne le nombre
--      de versions actives révoquées (toutes versions du type) ; un second appel
--      retourne 0. Avec p_version fourni, seule cette version est révoquée.
--   5. A rappelle soma_accept_consent(version courante) → revoked_at redevient
--      null, granted_at mis à jour.
--   6. B ne voit ni ne modifie les lignes de A (SELECT/UPDATE filtrés par auth.uid()).
--   7. anon : EXECUTE refusé sur les deux RPC, SELECT/INSERT directs refusés (RLS).
--   8. delete_own_account() par A supprime toujours ses lignes consents (cascade).
-- =============================================================================

-- 1. Colonne revoked_at présente sur consents
select '1. consents.revoked_at présente' as controle,
       case when exists (
         select 1
           from information_schema.columns
          where table_schema = 'public'
            and table_name = 'consents'
            and column_name = 'revoked_at'
            and data_type = 'timestamp with time zone'
            and is_nullable = 'YES'
       ) then 'OK' else 'ECHEC' end as resultat;

-- 2. RPC présentes, signatures attendues, security definer, search_path vide
--    (proconfig contient `search_path=""` ou `search_path=` selon PostgreSQL).
select '2. RPC consentements (signatures, security definer, search_path)' as controle,
       case when count(*) = 2 then 'OK' else 'ECHEC' end as resultat
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and ((p.proname = 'soma_accept_consent'
         and pg_get_function_identity_arguments(p.oid) =
             'p_type text, p_version text, p_document_url text'
         and p.prorettype = 'void'::regtype
         and pg_get_function_arguments(p.oid) ilike '%p_document_url text DEFAULT NULL::text')
     or (p.proname = 'soma_revoke_consent'
         and pg_get_function_identity_arguments(p.oid) = 'p_type text, p_version text'
         and p.prorettype = 'integer'::regtype
         and pg_get_function_arguments(p.oid) ilike '%p_version text DEFAULT NULL::text'))
   and p.prosecdef
   and exists (
     select 1
       from unnest(coalesce(p.proconfig, '{}'::text[])) as cfg
      where cfg like 'search_path=%'
   );

-- 3. Privilèges EXECUTE : anon refusé, authenticated et service_role autorisés
select '3. privilèges RPC consentements' as controle,
       case when
         not has_function_privilege('anon', 'public.soma_accept_consent(text, text, text)', 'execute')
         and has_function_privilege('authenticated', 'public.soma_accept_consent(text, text, text)', 'execute')
         and has_function_privilege('service_role', 'public.soma_accept_consent(text, text, text)', 'execute')
         and not has_function_privilege('anon', 'public.soma_revoke_consent(text, text)', 'execute')
         and has_function_privilege('authenticated', 'public.soma_revoke_consent(text, text)', 'execute')
         and has_function_privilege('service_role', 'public.soma_revoke_consent(text, text)', 'execute')
       then 'OK' else 'ECHEC' end as resultat;

-- 4. Corps de base : upsert de consentement, auth.uid(), retrait horodaté
select '4. corps RPC (upsert, auth.uid, revoked_at)' as controle,
       case when
         (select position('on conflict (user_id, type, version) do update' in lower(pg_get_functiondef(p.oid))) > 0
            and position('revoked_at = null' in lower(pg_get_functiondef(p.oid))) > 0
            and position('auth.uid()' in lower(pg_get_functiondef(p.oid))) > 0
          from pg_proc p
          join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public' and p.proname = 'soma_accept_consent' and p.pronargs = 3)
         and
         (select position('set revoked_at =' in lower(pg_get_functiondef(p.oid))) > 0
            and (position('v_now' in lower(pg_get_functiondef(p.oid))) > 0
                 or position('clock_timestamp()' in lower(pg_get_functiondef(p.oid))) > 0)
            and position('c.user_id = v_user' in lower(pg_get_functiondef(p.oid))) > 0
            and position('auth.uid()' in lower(pg_get_functiondef(p.oid))) > 0
          from pg_proc p
          join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public' and p.proname = 'soma_revoke_consent' and p.pronargs = 2)
       then 'OK' else 'ECHEC' end as resultat;

-- 5. Migration 0007 : acceptation d'une version révoque les versions antérieures actives
select '5. portée multi-versions de soma_accept_consent (0007)' as controle,
       case when exists (
         select 1
           from pg_proc p
           join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public'
            and p.proname = 'soma_accept_consent'
            and p.pronargs = 3
            and position('c.version <> v_version' in lower(pg_get_functiondef(p.oid))) > 0
            and position('c.revoked_at is null' in lower(pg_get_functiondef(p.oid))) > 0
       ) then 'OK' else 'A_APPLIQUER_0007' end as resultat;

-- 6. soma_revoke_consent : p_version NULL révoque toutes les versions actives du type
select '6. portée multi-versions de soma_revoke_consent (p_version null)' as controle,
       case when exists (
         select 1
           from pg_proc p
           join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public'
            and p.proname = 'soma_revoke_consent'
            and p.pronargs = 2
            and pg_get_function_arguments(p.oid) ilike '%p_version text DEFAULT NULL::text'
            and position('v_version is null or c.version = v_version' in lower(pg_get_functiondef(p.oid))) > 0
       ) then 'OK' else 'ECHEC' end as resultat;

-- 7. consents reste append-only en accès direct (SELECT + INSERT seulement)
select '7. policies consents append-only (SELECT + INSERT)' as controle,
       case when
         (select count(*) from pg_policies
           where schemaname = 'public' and tablename = 'consents' and cmd = 'SELECT') = 1
         and (select count(*) from pg_policies
           where schemaname = 'public' and tablename = 'consents' and cmd = 'INSERT') = 1
         and (select count(*) from pg_policies
           where schemaname = 'public' and tablename = 'consents' and cmd in ('UPDATE', 'DELETE', 'ALL')) = 0
       then 'OK' else 'ECHEC' end as resultat;

-- 8. Privilèges table consents : authenticated limité à SELECT + INSERT
select '8. privilèges table consents' as controle,
       case when
         has_table_privilege('authenticated', 'public.consents', 'select')
         and has_table_privilege('authenticated', 'public.consents', 'insert')
         and not has_table_privilege('authenticated', 'public.consents', 'update')
         and not has_table_privilege('authenticated', 'public.consents', 'delete')
         and not has_table_privilege('anon', 'public.consents', 'select')
       then 'OK' else 'ECHEC' end as resultat;
