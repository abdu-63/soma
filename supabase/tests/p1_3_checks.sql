-- =============================================================================
-- Soma — lot P1.3 — Contrôles schéma et RPC (LECTURE SEULE)
-- Fichier : supabase/tests/p1_3_checks.sql
--
-- À exécuter sur le projet Supabase DÉDIÉ à Soma (ou base de test), JAMAIS sur
-- le projet CinéLyon nnudgmytwfmxsdwectzf. Uniquement des SELECT : aucune
-- écriture, aucun DDL.
--
-- CHECKLIST ATTENDUE APRÈS APPLICATION DES MIGRATIONS P1.3
-- (20261226000001 puis 20261226000002) :
-- [ ] 1. Colonnes `client_key` présentes sur public.programs et
--        public.workout_logs, commentées, avec contrainte de format NULL ou
--        btrim 1–64.
-- [ ] 2. Index uniques partiels `programs_user_client_key_active_unique` et
--        `workout_logs_user_client_key_active_unique` présents sur
--        `(user_id, btrim(client_key)) where client_key is not null and
--        deleted_at is null`.
-- [ ] 3. RPC `public.delete_own_account()` présente, sans argument,
--        `prosecdef = true`, `proconfig` contient `search_path=""` (ou
--        équivalent vide), `anon` ne peut pas l'exécuter, `authenticated` oui.
-- [ ] 4. Aucun `client_key` non trim restant sur les lignes existantes.
-- [ ] 5. Test manuel post-application : supprimer un compte de test via
--        supabase.rpc('delete_own_account') et vérifier la disparition de
--        auth.users et des 7 tables public.* pour cet utilisateur uniquement.
-- =============================================================================

-- 1. Colonnes client_key : existence, commentaire, contrainte
with expected(tbl) as (
  values ('programs'), ('workout_logs')
)
select
  e.tbl,
  a.attname,
  a.attnotnull,
  pg_catalog.col_description(a.attrelid, a.attnum) is not null as has_comment,
  exists (
    select 1
    from pg_catalog.pg_constraint con
    where con.conrelid = a.attrelid
      and con.contype = 'c'
      and con.conname = e.tbl || '_client_key_check'
  ) as has_check,
  case
    when a.attname is null then 'FAIL - colonne absente'
    when pg_catalog.col_description(a.attrelid, a.attnum) is null then 'FAIL - commentaire absent'
    when not exists (
      select 1
      from pg_catalog.pg_constraint con
      where con.conrelid = a.attrelid
        and con.contype = 'c'
        and con.conname = e.tbl || '_client_key_check'
    ) then 'FAIL - contrainte absente'
    else 'OK'
  end as status
from expected e
left join pg_catalog.pg_attribute a
  on a.attrelid = format('public.%I', e.tbl)::regclass
 and a.attname = 'client_key'
 and a.attnum > 0
 and not a.attisdropped
order by e.tbl;

-- 2. Index uniques partiels sur (user_id, btrim(client_key))
with expected(idx) as (
  values
    ('programs_user_client_key_active_unique'),
    ('workout_logs_user_client_key_active_unique')
)
select
  e.idx,
  i.indexdef is not null as found,
  i.indexdef,
  case
    when i.indexdef is null then 'FAIL - index absent'
    when i.indexdef not ilike '%btrim(client_key)%' then 'FAIL - index non normalisé (btrim)'
    when i.indexdef not ilike '%deleted_at IS NULL%' then 'FAIL - prédicat deleted_at manquant'
    else 'OK'
  end as status
from expected e
left join pg_catalog.pg_indexes i
  on i.schemaname = 'public'
 and i.indexname = e.idx
order by e.idx;

-- 3. RPC delete_own_account : sécurité et privilèges EXECUTE
with fn as (
  select p.*
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname = 'delete_own_account'
)
select
  coalesce(f.proname, 'delete_own_account') as function_name,
  pg_catalog.pg_get_function_identity_arguments(f.oid) as arguments,
  f.prosecdef as security_definer,
  f.proconfig as settings,
  pg_catalog.has_function_privilege('anon'::name, f.oid, 'EXECUTE') as anon_can_execute,
  pg_catalog.has_function_privilege(
    'authenticated'::name, f.oid, 'EXECUTE'
  ) as authenticated_can_execute,
  case
    when f.oid is null then 'FAIL - fonction absente'
    when not f.prosecdef then 'FAIL - pas security definer'
    when not exists (
      select 1
      from pg_catalog.unnest(coalesce(f.proconfig, '{}'::text[])) cfg
      where cfg in ('search_path=', 'search_path=""')
    ) then 'FAIL - search_path vide non configuré'
    when pg_catalog.has_function_privilege('anon'::name, f.oid, 'EXECUTE') then
      'FAIL - anon peut exécuter'
    when not pg_catalog.has_function_privilege(
      'authenticated'::name, f.oid, 'EXECUTE'
    ) then 'FAIL - authenticated ne peut pas exécuter'
    else 'OK'
  end as status
from (values (1)) anchor(x)
left join fn f on true
order by arguments;

-- 4. Données existantes : aucune client_key non trim (0 ligne attendue)
select
  'programs' as tbl,
  id,
  client_key
from public.programs
where client_key is not null
  and client_key <> btrim(client_key)
union all
select
  'workout_logs' as tbl,
  id,
  client_key
from public.workout_logs
where client_key is not null
  and client_key <> btrim(client_key);
