-- =============================================================================
-- Soma — lot P1.4a — Contrôles schéma sync continue (LECTURE SEULE)
-- Fichier : supabase/tests/p1_4a_checks.sql
--
-- À exécuter sur le projet Supabase DÉDIÉ à Soma (ou base de test), JAMAIS sur
-- le projet CinéLyon nnudgmytwfmxsdwectzf. Uniquement des SELECT : aucune
-- écriture, aucun DDL.
--
-- CHECKLIST ATTENDUE APRÈS APPLICATION DE
-- 20261226000003_p1_4a_sync_support.sql puis 20261226000004_p1_4a_fixes.sql :
-- [ ] 1. Colonnes `client_key` présentes sur public.program_sessions et
--        public.program_exercises, commentées, contrainte NULL ou btrim 1–64.
-- [ ] 2. Index uniques partiels par parent
--        `program_sessions_program_client_key_active_unique` et
--        `program_exercises_session_client_key_active_unique`.
-- [ ] 3. Aucune `client_key` NULL restante sur public.programs et
--        public.workout_logs (rattrapage id::text).
-- [ ] 4. Triggers de propagation `trg_program_sessions_touch_program` et
--        `trg_program_exercises_touch_session` présents.
-- [ ] 5. RPC `public.soma_sync_server_time()` présente, exécutable par
--        authenticated, non exécutable par anon, stable, retour timestamptz.
-- [ ] 6. Fonctions de propagation en `clock_timestamp()` avec garde
--        `is not distinct from`, `set_updated_at()` en `clock_timestamp()`,
--        défaut `user_settings.theme = 'dark'`.
-- [ ] 7. Scénario comportemental (commentaire en fin de fichier) rejoué sur
--        une base de test ou dans une transaction `begin; … rollback;` :
--        INSERT/UPDATE enfant par `authenticated` sous RLS → updated_at et
--        revision du parent remontent ; la RPC renvoie un timestamptz.
-- =============================================================================

-- 1. Colonnes client_key des enfants : existence, commentaire, contrainte
with expected(tbl) as (
  values ('program_sessions'), ('program_exercises')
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

-- 2. Index uniques partiels par parent sur (parent_id, btrim(client_key))
with expected(idx) as (
  values
    ('program_sessions_program_client_key_active_unique'),
    ('program_exercises_session_client_key_active_unique')
)
select
  e.idx,
  i.indexdef is not null as found,
  i.indexdef,
  case
    when i.indexdef is null then 'FAIL - index absent'
    when i.indexdef not ilike '%btrim(client_key)%' then 'FAIL - index non normalisé (btrim)'
    when i.indexdef not ilike '%deleted_at IS NULL%' then 'FAIL - prédicat deleted_at manquant'
    when not i.indexdef ilike '%UNIQUE%' then 'FAIL - index non unique'
    else 'OK'
  end as status
from expected e
left join pg_catalog.pg_indexes i
  on i.schemaname = 'public'
 and i.indexname = e.idx
order by e.idx;

-- 3. Rattrapage : aucune client_key NULL (0 ligne attendue)
select 'programs' as tbl, count(*) as null_client_keys
from public.programs
where client_key is null
union all
select 'workout_logs' as tbl, count(*) as null_client_keys
from public.workout_logs
where client_key is null;

-- 4. Triggers de propagation enfants → parent
with expected(trg, tbl) as (
  values
    ('trg_program_sessions_touch_program', 'program_sessions'),
    ('trg_program_exercises_touch_session', 'program_exercises')
)
select
  e.tbl,
  e.trg,
  t.tgname is not null as found,
  case
    when t.tgname is null then 'FAIL - trigger absent'
    else 'OK'
  end as status
from expected e
left join pg_catalog.pg_trigger t
  on t.tgrelid = format('public.%I', e.tbl)::regclass
 and t.tgname = e.trg
 and not t.tgisinternal
order by e.tbl;

-- 5. RPC soma_sync_server_time : existence et privilèges EXECUTE
with fn as (
  select p.*
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname = 'soma_sync_server_time'
    and pg_catalog.pg_get_function_identity_arguments(p.oid) = ''
)
select
  coalesce(f.proname, 'soma_sync_server_time') as function_name,
  f.prorettype is not null as has_return_type,
  pg_catalog.format_type(f.prorettype, null) as return_type,
  pg_catalog.has_function_privilege('anon'::name, f.oid, 'EXECUTE') as anon_can_execute,
  pg_catalog.has_function_privilege(
    'authenticated'::name, f.oid, 'EXECUTE'
  ) as authenticated_can_execute,
  case
    when f.oid is null then 'FAIL - fonction absente'
    when f.prorettype <> 'timestamptz'::regtype then 'FAIL - type de retour inattendu'
    when pg_catalog.has_function_privilege('anon'::name, f.oid, 'EXECUTE') then
      'FAIL - anon peut exécuter'
    when not pg_catalog.has_function_privilege(
      'authenticated'::name, f.oid, 'EXECUTE'
    ) then 'FAIL - authenticated ne peut pas exécuter'
    else 'OK'
  end as status
from (values (1)) anchor(x)
left join fn f on true;

-- 6. Corrections 0004 : prosrc / volatilité / défauts
with expected(fn_name, must_contain) as (
  values
    ('soma_touch_program_from_session', 'clock_timestamp()'),
    ('soma_touch_program_from_session', 'is not distinct from'),
    ('soma_touch_session_from_exercise', 'clock_timestamp()'),
    ('soma_touch_session_from_exercise', 'is not distinct from'),
    ('set_updated_at', 'clock_timestamp()')
)
select
  e.fn_name,
  e.must_contain,
  p.proname is not null as found,
  p.prosrc ilike '%' || e.must_contain || '%' as contains_expected,
  case
    when p.oid is null then 'FAIL - fonction absente'
    when p.prosrc not ilike '%' || e.must_contain || '%' then
      'FAIL - corps sans ' || e.must_contain
    else 'OK'
  end as status
from expected e
left join pg_catalog.pg_namespace n on n.nspname = 'public'
left join pg_catalog.pg_proc p
  on p.pronamespace = n.oid
 and p.proname = e.fn_name
 and pg_catalog.pg_get_function_identity_arguments(p.oid) = ''
order by e.fn_name, e.must_contain;

select
  pg_catalog.pg_get_expr(c.adbin, c.adrelid) as column_default,
  case
    when pg_catalog.pg_get_expr(c.adbin, c.adrelid) is null then 'FAIL - défaut absent'
    when pg_catalog.pg_get_expr(c.adbin, c.adrelid) not ilike '%''dark''%' then
      'FAIL - défaut différent de dark'
    else 'OK'
  end as status
from pg_catalog.pg_attribute a
join pg_catalog.pg_attrdef c
  on c.adrelid = a.attrelid
 and c.adnum = a.attnum
where a.attrelid = 'public.user_settings'::regclass
  and a.attname = 'theme'
  and a.attnum > 0
  and not a.attisdropped;

-- =============================================================================
-- 7. SCÉNARIO COMPORTEMENTAL À REJOUER (base de test / transaction annulée)
-- =============================================================================
-- Préparer deux comptes de test A (authenticated) et B, un programme et une
-- séance de A, puis :

-- [ ] RPC serveur : en tant qu'utilisateur authentifié A,
--     `select public.soma_sync_server_time();` renvoie une valeur de type
--     `timestamptz` non NULL (et l'appel `anon` est refusé).
-- [ ] INSERT enfant sous RLS : mémoriser `programs.updated_at` et
--     `programs.revision` de A ; insérer une séance dans un programme de A
--     sous le rôle `authenticated` (auth.uid() = A) ; vérifier que
--     `programs.updated_at` a augmenté et `programs.revision` a été
--     incrémentée (trigger AFTER INSERT).
-- [ ] UPDATE enfant sous RLS : mémoriser `programs.updated_at/revision` ;
--     renommer la séance de A sous `authenticated` ; vérifier que le parent
--     programme a de nouveau été touché ; renommer l'exercice de cette séance
--     et vérifier que `program_sessions` puis `programs` ont augmenté
--     (`updated_at` et `revision`).
-- [ ] UPDATE sans changement réel : rejouer un UPDATE de séance avec les
--     mêmes valeurs métier que celles déjà en base ; vérifier que
--     `programs.updated_at` et `programs.revision` n'ont PAS bougé (garde
--     `is not distinct from` du trigger 0004).
-- [ ] RLS croisée : tenter les mêmes INSERT/UPDATE avec auth.uid() = B sur un
--     programme/séance de A → refusé (0 ligne / erreur RLS), aucun trigger ne
--     contourne RLS.
-- [ ] Nouveau compte : créer un utilisateur auth de test puis vérifier que
--     la ligne `user_settings` créée par `handle_new_user()` a
--     `theme = 'dark'` ; un ancien compte `user_settings(theme='auto',
--     sound=true, revision=1)` est rattrapé en `dark` (`revision` ≥ 2) par
--     la migration 0004.
