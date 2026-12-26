-- =============================================================================
-- Soma — lot P1.1 — Contrôles schéma et RLS (LECTURE SEULE)
-- Fichier : supabase/tests/p1_1_rls_checks.sql
--
-- À exécuter plus tard sur le projet Supabase DÉDIÉ à Soma (ou sur la base
-- locale `supabase db reset`), JAMAIS sur le projet CinéLyon nnudgmytwfmxsdwectzf.
-- Toutes les requêtes de ce fichier sont des SELECT en lecture seule : aucune
-- écriture, aucun DDL. Le scénario RLS actif est décrit en commentaire en fin de
-- fichier et devra être rejoué sur une base de test (puis annulé/rollback).
--
-- -----------------------------------------------------------------------------
-- CHECKLIST ATTENDUE APRÈS APPLICATION DE LA MIGRATION
-- -----------------------------------------------------------------------------
-- [ ]  1. Les 7 tables existent dans public : profiles, user_settings, programs,
--          program_sessions, program_exercises, workout_logs, consents.
-- [ ]  2. RLS activée (relrowsecurity = true) sur chacune des 7 tables.
-- [ ]  3. Aucune table P4/P5 n'existe encore : shares, share_imports,
--          ai_conversations, ai_messages (elles viendront avec leurs lots).
-- [ ]  4. 25 policies présentes (profiles 3, user_settings 4, programs 4,
--          program_sessions 4, program_exercises 4, workout_logs 4, consents 2),
--          toutes réservées au rôle authenticated, aucune pour anon/public.
-- [ ]  5. 15 triggers présents et activés : 1 trigger auth.users
--          (on_auth_user_created), updated_at sur 6 tables (profiles,
--          user_settings, programs, program_sessions, program_exercises,
--          workout_logs), revision sur 5 tables (user_settings, programs,
--          program_sessions, program_exercises, workout_logs), bornes sur
--          programs (20), program_sessions (10), program_exercises (15).
-- [ ]  6. Fonctions : set_updated_at, bump_revision, enforce_max_* en
--          search_path vide ; handle_new_user en security definer
--          search_path = public ; soma_owns_program et soma_owns_session en
--          security definer search_path vide ; anon ne peut exécuter aucune
--          fonction ; authenticated n'exécute que soma_owns_program(uuid),
--          soma_owns_session(uuid) et delete_own_account() (ajoutée par P1.3,
--          security definer, search_path vide).
-- [ ]  7. Index présents : user_id, updated_at, deleted_at partiels, positions
--          partielles, (user_id, updated_at), et les deux index uniques
--          partiels (session_id, exercise_id) et (program_id, nom de séance).
-- [ ]  8. Contraintes présentes : bornes de noms (1–60), sets 1–10, reps 1–30,
--          rest 0–300, compteurs de workout_logs, thème auto/light/dark,
--          unique (user_id, type, version) sur consents, clés étrangères en
--          cascade vers auth.users / parents.
-- [ ]  9. Privilèges : anon n'a aucun droit sur les tables ; authenticated a
--          SELECT/INSERT/UPDATE/DELETE sauf consents (SELECT/INSERT seulement)
--          et profiles (pas de DELETE) ; service_role a tous les droits.
-- [ ] 10. Commentaires français présents sur les 7 tables et toutes leurs
--          colonnes (table_has_comment = true, commented_columns = total_columns).
-- [ ] 11. Scénario RLS à deux comptes A/B et anon exécuté sur base de test :
--          tous les contrôles attendus ci-dessous passent (aucun accès croisé).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Tables attendues : existence + RLS activée
-- -----------------------------------------------------------------------------
with expected(tbl) as (
  values
    ('profiles'),
    ('user_settings'),
    ('programs'),
    ('program_sessions'),
    ('program_exercises'),
    ('workout_logs'),
    ('consents')
)
select
  e.tbl,
  c.oid is not null as table_exists,
  coalesce(c.relrowsecurity, false) as rls_enabled,
  case
    when c.oid is null then 'FAIL - table absente'
    when not c.relrowsecurity then 'FAIL - RLS desactivee'
    else 'OK'
  end as status
from expected e
left join pg_class c
  on c.relname = e.tbl
 and c.relnamespace = 'public'::regnamespace
 and c.relkind = 'r'
order by e.tbl;

-- -----------------------------------------------------------------------------
-- 2. Tables P4/P5 : doivent être absentes (0 ligne attendue)
-- -----------------------------------------------------------------------------
select
  n.nspname as schema,
  c.relname as unexpected_table
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in ('shares', 'share_imports', 'ai_conversations', 'ai_messages')
order by c.relname;

-- -----------------------------------------------------------------------------
-- 3. Policies : liste complète
-- -----------------------------------------------------------------------------
select
  tablename,
  policyname,
  cmd,
  permissive,
  roles,
  qual,
  with_check
from pg_policies
where schemaname = 'public'
  and tablename in (
    'profiles', 'user_settings', 'programs', 'program_sessions',
    'program_exercises', 'workout_logs', 'consents'
  )
order by tablename, cmd, policyname;

-- -----------------------------------------------------------------------------
-- 4. Policies : nombre attendu par table
-- -----------------------------------------------------------------------------
with expected(tbl, expected_policies) as (
  values
    ('profiles', 3),
    ('user_settings', 4),
    ('programs', 4),
    ('program_sessions', 4),
    ('program_exercises', 4),
    ('workout_logs', 4),
    ('consents', 2)
),
actual as (
  select tablename, count(*)::integer as policies
  from pg_policies
  where schemaname = 'public'
  group by tablename
)
select
  e.tbl,
  e.expected_policies,
  coalesce(a.policies, 0) as actual_policies,
  case
    when coalesce(a.policies, 0) = e.expected_policies then 'OK'
    else 'FAIL'
  end as status
from expected e
left join actual a on a.tablename = e.tbl
order by e.tbl;

-- -----------------------------------------------------------------------------
-- 5. Policies : aucune ne doit viser anon ni public (0 ligne attendue)
-- -----------------------------------------------------------------------------
select
  tablename,
  policyname,
  roles
from pg_policies
where schemaname = 'public'
  and ('anon' = any (roles) or 'public' = any (roles))
order by tablename, policyname;

-- -----------------------------------------------------------------------------
-- 6. Triggers attendus (15 lignes, toutes found = true, tgenabled = 'O')
-- -----------------------------------------------------------------------------
with expected(tbl, trg) as (
  values
    ('public.profiles', 'trg_profiles_set_updated_at'),
    ('public.user_settings', 'trg_user_settings_set_updated_at'),
    ('public.user_settings', 'trg_user_settings_bump_revision'),
    ('public.programs', 'trg_programs_set_updated_at'),
    ('public.programs', 'trg_programs_bump_revision'),
    ('public.programs', 'trg_programs_enforce_max_per_user'),
    ('public.program_sessions', 'trg_program_sessions_set_updated_at'),
    ('public.program_sessions', 'trg_program_sessions_bump_revision'),
    ('public.program_sessions', 'trg_program_sessions_enforce_max_per_program'),
    ('public.program_exercises', 'trg_program_exercises_set_updated_at'),
    ('public.program_exercises', 'trg_program_exercises_bump_revision'),
    ('public.program_exercises', 'trg_program_exercises_enforce_max_per_session'),
    ('public.workout_logs', 'trg_workout_logs_set_updated_at'),
    ('public.workout_logs', 'trg_workout_logs_bump_revision'),
    ('auth.users', 'on_auth_user_created')
),
found as (
  select
    case when n.nspname = 'auth' then 'auth.users' else 'public.' || c.relname end as tbl,
    t.tgname as trg,
    t.tgenabled as enabled
  from pg_trigger t
  join pg_class c on c.oid = t.tgrelid
  join pg_namespace n on n.oid = c.relnamespace
  where not t.tgisinternal
)
select
  e.tbl,
  e.trg,
  f.trg is not null as found,
  f.enabled,
  case
    when f.trg is null then 'FAIL - trigger absent'
    when f.enabled <> 'O' then 'FAIL - trigger desactive'
    else 'OK'
  end as status
from expected e
left join found f on f.tbl = e.tbl and f.trg = e.trg
order by e.tbl, e.trg;

-- -----------------------------------------------------------------------------
-- 7. Triggers : définitions effectives (tables public + auth.users)
-- -----------------------------------------------------------------------------
select
  n.nspname as schema,
  c.relname as table_name,
  t.tgname as trigger_name,
  t.tgenabled,
  pg_get_triggerdef(t.oid) as definition
from pg_trigger t
join pg_class c on c.oid = t.tgrelid
join pg_namespace n on n.oid = c.relnamespace
where not t.tgisinternal
  and (
    (n.nspname = 'public' and c.relname in (
      'profiles', 'user_settings', 'programs', 'program_sessions',
      'program_exercises', 'workout_logs', 'consents'
    ))
    or (n.nspname = 'auth' and c.relname = 'users')
  )
order by n.nspname, c.relname, t.tgname;

-- -----------------------------------------------------------------------------
-- 8. Fonctions : security definer, search_path et droits EXECUTE
-- -----------------------------------------------------------------------------
select
  p.proname as function_name,
  pg_get_function_identity_arguments(p.oid) as arguments,
  p.prosecdef as security_definer,
  p.proconfig as settings,
  has_function_privilege('anon'::name, p.oid, 'EXECUTE') as anon_can_execute,
  has_function_privilege('authenticated'::name, p.oid, 'EXECUTE') as authenticated_can_execute,
  has_function_privilege('service_role'::name, p.oid, 'EXECUTE') as service_role_can_execute
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'set_updated_at',
    'bump_revision',
    'handle_new_user',
    'soma_owns_program',
    'soma_owns_session',
    'delete_own_account',
    'enforce_max_programs_per_user',
    'enforce_max_sessions_per_program',
    'enforce_max_exercises_per_session'
  )
order by p.proname, arguments;

-- -----------------------------------------------------------------------------
-- 9. Index (y compris les deux index uniques partiels)
-- -----------------------------------------------------------------------------
select
  tablename,
  indexname,
  indexdef
from pg_indexes
where schemaname = 'public'
  and tablename in (
    'profiles', 'user_settings', 'programs', 'program_sessions',
    'program_exercises', 'workout_logs', 'consents'
  )
order by tablename, indexname;

-- -----------------------------------------------------------------------------
-- 10. Contraintes (CHECK, PK, UNIQUE, FK)
-- -----------------------------------------------------------------------------
select
  c.relname as table_name,
  con.conname as constraint_name,
  con.contype as constraint_type,
  pg_get_constraintdef(con.oid) as definition
from pg_constraint con
join pg_class c on c.oid = con.conrelid
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in (
    'profiles', 'user_settings', 'programs', 'program_sessions',
    'program_exercises', 'workout_logs', 'consents'
  )
order by c.relname, con.contype, con.conname;

-- -----------------------------------------------------------------------------
-- 11. Privilèges tables par rôle (anon = tout false ; service_role = tout true)
-- -----------------------------------------------------------------------------
with expected(tbl) as (
  values
    ('profiles'),
    ('user_settings'),
    ('programs'),
    ('program_sessions'),
    ('program_exercises'),
    ('workout_logs'),
    ('consents')
),
roles(role_name) as (
  values ('anon'::name), ('authenticated'::name), ('service_role'::name)
)
select
  e.tbl,
  r.role_name,
  has_table_privilege(r.role_name, format('public.%I', e.tbl), 'SELECT') as can_select,
  has_table_privilege(r.role_name, format('public.%I', e.tbl), 'INSERT') as can_insert,
  has_table_privilege(r.role_name, format('public.%I', e.tbl), 'UPDATE') as can_update,
  has_table_privilege(r.role_name, format('public.%I', e.tbl), 'DELETE') as can_delete
from expected e
cross join roles r
order by e.tbl, r.role_name;

-- -----------------------------------------------------------------------------
-- 12. Commentaires français sur tables et colonnes
-- -----------------------------------------------------------------------------
with expected(tbl) as (
  values
    ('profiles'),
    ('user_settings'),
    ('programs'),
    ('program_sessions'),
    ('program_exercises'),
    ('workout_logs'),
    ('consents')
)
select
  e.tbl,
  obj_description(format('public.%I', e.tbl)::regclass, 'pg_class') is not null as table_has_comment,
  (
    select count(*)
    from pg_attribute a
    where a.attrelid = format('public.%I', e.tbl)::regclass
      and a.attnum > 0
      and not a.attisdropped
      and col_description(a.attrelid, a.attnum) is not null
  ) as commented_columns,
  (
    select count(*)
    from pg_attribute a
    where a.attrelid = format('public.%I', e.tbl)::regclass
      and a.attnum > 0
      and not a.attisdropped
  ) as total_columns
from expected e
order by e.tbl;

-- =============================================================================
-- SCÉNARIO DE TEST RLS ATTENDU (à exécuter plus tard sur la base de TEST Soma,
-- jamais sur la production CinéLyon ; utiliser une transaction annulée par
-- ROLLBACK ou un projet Supabase de test dédié)
-- =============================================================================
--
-- PRÉPARATION
--   * Créer deux comptes auth.users A et B (Admin API avec la clé service_role
--     ou inscription OTP), relever leurs UUID.
--   * Vérifier qu'à la création, le trigger on_auth_user_created a bien créé :
--       1 ligne profiles (id = A) et 1 ligne user_settings (user_id = A, theme = auto,
--       sound = true, revision = 1, deleted_at IS NULL) ; idem pour B.
--   * Pour simuler un utilisateur en SQL (transaction locale, puis ROLLBACK) :
--       begin;
--       select set_config('request.jwt.claims',
--         json_build_object('sub', '<uuid-A>', 'role', 'authenticated')::text, true);
--       set local role authenticated;
--       ... requêtes ...
--       rollback;
--     (auth.uid() lit request.jwt.claims->>'sub'.)
--
-- 1. UTILISATEUR A (role authenticated, sub = A)
--    a. insert into public.programs (name) values ('Programme A') returning id;
--       → OK, user_id = A par défaut (auth.uid()), revision = 1, updated_at/created_at
--         posés par le serveur, deleted_at NULL.
--    b. insert into public.program_sessions (program_id, name) values (<progA>, 'Séance A')
--       returning id;
--       → OK (soma_owns_program(<progA>) = true).
--    c. insert into public.program_exercises (session_id, exercise_id, sets, reps, rest, position)
--       values (<sessA>, 'squat', 4, '8', 90, 0) returning id;
--       → OK (soma_owns_session(<sessA>) = true).
--    d. insert into public.workout_logs
--       (program_id, program_name, session, session_name, started_at, finished_at,
--        duration_sec, sets_done, sets_total, exercises_done, exercises_total, skipped)
--       values ('full-body-maison', 'Full body maison', 'A', 'Séance A', now() - interval '30 minutes',
--               now(), 1800, 12, 14, 4, 5, 0)
--       returning id;
--       → OK, user_id = A.
--    e. insert into public.consents (type, version, document_url)
--       values ('privacy', '2026-12-25', 'https://example.org/confidentialite')
--       returning id;
--       → OK, user_id = A.
--    f. Mettre à jour A lui-même :
--       update public.programs set name = 'Programme A2' where id = <progA>;
--       → 1 ligne ; revision passe de 1 à 2 ; updated_at avancé par le serveur même
--         si le client tente de fournir une autre valeur (trigger).
--    g. Suppression logique (tombstone) :
--       update public.program_exercises set deleted_at = now() where id = <exA>;
--       → 1 ligne, revision +1 ; la ligne reste lisible par A (pull), mais ne compte
--         plus dans la limite des 15 exercices.
--    h. Ré-ajout du même exercice dans la même séance après suppression logique :
--       insert ... (session_id = <sessA>, exercise_id = 'squat', ...) → OK (index unique partiel).
--       Un second insert actif avec le même (session_id, exercise_id) → REFUS 23505
--         (program_exercises_session_exercise_active_unique).
--    i. Bornes : un 16e exercice actif dans <sessA> → REFUS check_violation ;
--       une 11e séance active dans <progA> → REFUS check_violation ;
--       un 21e programme actif pour A → REFUS check_violation ;
--       sets = 0 ou 11 → REFUS check_violation ; rest = 301 → REFUS ; reps = '' → REFUS ;
--       name de programme > 60 caractères → REFUS ; nom de séance dupliqué (même
--       programme, casse/espaces ignorés) → REFUS 23505.
--    j. Consentements append-only :
--       update public.consents set document_url = 'https://evil.example' where id = <consentA>;
--       → REFUS « permission denied for table consents » ; delete from public.consents
--         where id = <consentA>; → REFUS également (aucun grant UPDATE/DELETE pour
--         authenticated, aucune policy UPDATE/DELETE).
--    k. Profil : update public.profiles set display_name = 'A' where id = A → 1 ligne ;
--       delete from public.profiles where id = A → REFUS « permission denied » (pas de
--       grant DELETE authenticated, pas de policy DELETE).
--    l. user_settings : update public.user_settings set theme = 'dark' where user_id = A
--       → 1 ligne, revision +1 ; insert d'une 2e ligne avec user_id = A → REFUS 23505 (PK).
--
-- 2. UTILISATEUR B (role authenticated, sub = B) — AUCUN ACCÈS CROISÉ
--    a. select * from public.programs / program_sessions / program_exercises /
--       workout_logs / consents / user_settings → 0 ligne de A (seules les lignes de B
--       apparaissent, le cas échéant).
--    b. select * from public.profiles where id = A → 0 ligne.
--    c. update public.programs set name = 'pirate' where id = <progA> → 0 ligne ;
--       delete from public.programs where id = <progA> → 0 ligne ;
--       idem update/delete sur program_sessions, program_exercises, workout_logs,
--       user_settings de A → 0 ligne (filtrés par RLS) ; sur consents → REFUS
--       « permission denied » (B n'a pas le privilège UPDATE/DELETE sur consents).
--    d. insert into public.programs (user_id, name) values (A, 'pirate') → REFUS RLS
--       (with check auth.uid() = user_id).
--    e. insert into public.program_sessions (program_id, name) values (<progA>, 'pirate')
--       → REFUS RLS (soma_owns_program(<progA>) = false).
--    f. insert into public.program_exercises (session_id, exercise_id, sets, reps, rest)
--       values (<sessA>, 'squat', 3, '10', 60) → REFUS RLS (soma_owns_session = false).
--    g. insert into public.workout_logs (..., user_id = A) → REFUS RLS ;
--       insert into public.consents (user_id = A, ...) → REFUS RLS ;
--       insert into public.user_settings (user_id = A) → REFUS RLS ;
--       insert into public.profiles (id) values (A) → REFUS RLS.
--    h. B ne peut pas « déplacer » une de ses lignes vers A : update ... set user_id = A
--       ou set program_id = <progA> / session_id = <sessA> → REFUS (with check).
--    i. B ne peut pas lire les tombstones de A (deleted_at non NULL) : 0 ligne.
--
-- 3. ANON (sans JWT, role anon)
--    a. select / insert / update / delete sur les 7 tables → REFUS « permission denied
--       for table » (aucun grant, aucune policy).
--    b. execute des fonctions public.* → REFUS (aucun EXECUTE pour anon).
--    c. accès aux vues/objets auth.* → hors périmètre, géré par Supabase.
--
-- 4. SERVICE_ROLE (clé serveur uniquement, jamais dans l'app)
--    a. select / insert / update / delete sur toutes les tables → OK (bypassrls + grant all).
--    b. peut supprimer physiquement des tombstones (purge P1.4b) et créer des
--       consentements ou profils pour autrui.
--
-- 5. SUPPRESSION DE COMPTE (RGPD, P1.3)
--    a. En tant que service_role / Admin API : delete from auth.users where id = A;
--    b. Vérifier qu'il reste 0 ligne pour A dans profiles, user_settings, programs,
--       program_sessions (cascade), program_exercises (cascade), workout_logs, consents.
--    c. Les lignes de B restent intactes.
--
-- 6. IDEMPOTENCE DE LA MIGRATION (sur base de test vide)
--    a. `supabase db reset` rejoue 20261225000001_soma_initial_schema.sql sans erreur.
--    b. Ré-exécuter le fichier de migration sur une base déjà migrée ne produit
--       aucune erreur (create table/extension/index if not exists, create or replace,
--       drop … if exists avant triggers/policies, on conflict do nothing).
-- =============================================================================
