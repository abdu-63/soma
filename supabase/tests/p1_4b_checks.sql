-- =============================================================================
-- Soma — contrôles P1.4b (migration 20261226000005_p1_4b_conflicts.sql)
-- Lecture seule. Cible : projet Soma oxxdlmnhbnbvdblyafxx uniquement.
--
-- À exécuter après application de la migration 0005. Chaque requête retourne
-- une colonne `check_name` et `status` = 'OK' ou 'KO'.
-- =============================================================================

-- 1. Fonction de purge présente avec le bon type de retour.
select
  'soma_purge_tombstones_signature' as check_name,
  case
    when exists (
      select 1
      from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.proname = 'soma_purge_tombstones'
        and pg_catalog.pg_get_function_identity_arguments(p.oid) = 'p_retention_days integer'
        and pg_catalog.pg_get_function_result(p.oid) = 'integer'
    ) then 'OK'
    else 'KO'
  end as status;

-- 2. Security definer + search_path vide + corps conforme (rétention, ordre de purge).
select
  'soma_purge_tombstones_body' as check_name,
  case
    when exists (
      select 1
      from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.proname = 'soma_purge_tombstones'
        and p.prosecdef
        and exists (
          select 1
          from unnest(coalesce(p.proconfig, array[]::text[])) cfg
          where cfg in ('search_path=', 'search_path=""')
        )
        and pg_catalog.pg_get_functiondef(p.oid) ilike '%auth.uid()%'
        and pg_catalog.pg_get_functiondef(p.oid) ilike '%deleted_at < v_cutoff%'
        and pg_catalog.pg_get_functiondef(p.oid) ilike '%program_exercises%'
        and pg_catalog.pg_get_functiondef(p.oid) ilike '%program_sessions%'
        and pg_catalog.pg_get_functiondef(p.oid) ilike '%workout_logs%'
    ) then 'OK'
    else 'KO'
  end as status;

-- 3. Privilèges : anon/public révoqués, authenticated et service_role autorisés.
select
  'soma_purge_tombstones_privileges' as check_name,
  case
    when not pg_catalog.has_function_privilege('anon', 'public.soma_purge_tombstones(integer)', 'EXECUTE')
     and pg_catalog.has_function_privilege('authenticated', 'public.soma_purge_tombstones(integer)', 'EXECUTE')
     and pg_catalog.has_function_privilege('service_role', 'public.soma_purge_tombstones(integer)', 'EXECUTE')
    then 'OK'
    else 'KO'
  end as status;

-- 4. Index partiels de purge et d'unicité toujours présents (référence P1.4b).
select
  'p1_4b_indexes' as check_name,
  case
    when to_regclass('public.programs_deleted_at_idx') is not null
     and to_regclass('public.program_sessions_deleted_at_idx') is not null
     and to_regclass('public.program_exercises_deleted_at_idx') is not null
     and to_regclass('public.workout_logs_deleted_at_idx') is not null
     and to_regclass('public.programs_user_client_key_active_unique') is not null
     and to_regclass('public.program_sessions_program_name_active_unique') is not null
     and to_regclass('public.program_exercises_session_exercise_active_unique') is not null
    then 'OK'
    else 'KO'
  end as status;

-- 5. Triggers d'horodatage/révision toujours en place (CAS côté app).
select
  'p1_4b_triggers' as check_name,
  case
    when (
      select count(*)
      from pg_catalog.pg_trigger t
      join pg_catalog.pg_class c on c.oid = t.tgrelid
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public'
        and not t.tgisinternal
        and t.tgname like '%bump_revision%'
    ) >= 5 then 'OK'
    else 'KO'
  end as status;

-- -----------------------------------------------------------------------------
-- Scénario comportemental attendu (à rejouer dans une transaction annulée /
-- base de test, jamais sur les données réelles) :
--   1. Deux comptes A et B ; A crée un programme + séance + exercice + log.
--   2. En tant que A, supprimer logiquement (update deleted_at = clock_timestamp())
--      programme, séance, exercice et log.
--   3. Appeler public.soma_purge_tombstones(30) en tant que A : retour 0 tant que
--      les tombstones sont récents.
--   4. Avancer deleted_at de 31 jours (update dans la transaction de test) puis
--      rappeler la RPC : les lignes de A sont supprimées physiquement, les
--      lignes de B sont intactes, et un appel anon est refusé (42501/401).
--   5. Vérifier que les tombstones actifs (< 30 jours) restent visibles/exportés.
-- -----------------------------------------------------------------------------
