-- =============================================================================
-- Soma — lot P1.3 — Correctifs : index client_key normalisé + purge P4/P5
-- Fichier : supabase/migrations/20261226000002_p1_3_client_key_trim.sql
-- Date    : 2026-12-26
--
-- CIBLE : projet Supabase DÉDIÉ à Soma oxxdlmnhbnbvdblyafxx. NE JAMAIS
--         appliquer au projet CinéLyon nnudgmytwfmxsdwectzf.
--
-- La migration 20261226000001 est déjà appliquée : ce fichier la complète sans
-- la modifier. Contenu :
--   1. Normalisation (btrim) des `client_key` existantes sur `programs` et
--      `workout_logs` (uniquement si non NULL et différente après trim).
--   2. Recréation des index uniques partiels par utilisateur sur
--      `(user_id, btrim(client_key))` où `client_key IS NOT NULL AND
--      deleted_at IS NULL`, alignés sur la contrainte de format qui valide
--      déjà `btrim(client_key)`. Un doublon après trim (données corrompues)
--      fait échouer la transaction sans perte silencieuse.
--   3. Redéfinition de `public.delete_own_account()` avec une purge P4/P5
--      explicite et sûre (sans boucle générique) :
--        - `shares.owner_id` : partages possédés par l'utilisateur ;
--        - `share_imports.user_id` : uniquement les imports effectués par
--          l'utilisateur (jamais les imports d'autres comptes) ;
--        - `ai_conversations.user_id` et `ai_messages.conversation_id`
--          (messages des conversations de l'utilisateur, supprimés avant leurs
--          conversations ; les futures migrations P5 porteront la FK cascade) ;
--      les tables absentes (P4/P5 pas encore livrés) sont ignorées via
--      `to_regclass` + vérification de colonne.
--
-- Idempotence : toutes les instructions sont rejouables (drop/create index if
-- exists, update idempotent, create or replace function, revoke/grant).
-- Transactionnelle : begin; … commit;.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Normalisation des client_key existantes (trim)
-- -----------------------------------------------------------------------------
-- Les triggers updated_at/revision des tables concernées s'appliquent sur ces
-- UPDATE de maintenance (aucune ligne si la base est déjà propre).
update public.programs
   set client_key = btrim(client_key)
 where client_key is not null
   and client_key <> btrim(client_key);

update public.workout_logs
   set client_key = btrim(client_key)
 where client_key is not null
   and client_key <> btrim(client_key);

comment on column public.programs.client_key is
  'Clé locale d''origine du programme (CustomProgram.id, ex. « prog-… »), normalisée par btrim côté app et indexée sur btrim(client_key) ; NULL pour un programme créé sans clé locale.';
comment on column public.workout_logs.client_key is
  'Clé locale d''origine du log (WorkoutLog.id, ex. « s<horodatage> »), normalisée par btrim côté app et indexée sur btrim(client_key) ; NULL pour un log créé sans clé locale.';

-- -----------------------------------------------------------------------------
-- 2. Index uniques partiels sur (user_id, btrim(client_key))
-- -----------------------------------------------------------------------------
-- Les anciens index sur la valeur brute sont remplacés par les mêmes noms,
-- désormais alignés sur la contrainte (btrim 1–64).
drop index if exists public.programs_user_client_key_active_unique;
drop index if exists public.workout_logs_user_client_key_active_unique;

create unique index if not exists programs_user_client_key_active_unique
  on public.programs (user_id, btrim(client_key))
  where client_key is not null
    and deleted_at is null;

create unique index if not exists workout_logs_user_client_key_active_unique
  on public.workout_logs (user_id, btrim(client_key))
  where client_key is not null
    and deleted_at is null;

-- -----------------------------------------------------------------------------
-- 3. RPC delete_own_account() : purge P4/P5 explicite par utilisateur
-- -----------------------------------------------------------------------------
create or replace function public.delete_own_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Authentification requise pour supprimer le compte'
      using errcode = 'insufficient_privilege';
  end if;

  -- 3.1 Tables Soma P1.1 : enfants avant parents.
  delete from public.program_exercises
   where session_id in (
     select s.id
     from public.program_sessions s
     join public.programs p on p.id = s.program_id
     where p.user_id = v_uid
   );

  delete from public.program_sessions
   where program_id in (
     select p.id
     from public.programs p
     where p.user_id = v_uid
   );

  delete from public.programs
   where user_id = v_uid;

  delete from public.workout_logs
   where user_id = v_uid;

  delete from public.user_settings
   where user_id = v_uid;

  delete from public.consents
   where user_id = v_uid;

  delete from public.profiles
   where id = v_uid;

  -- 3.2 Tables P4/P5 si elles existent déjà (migrations dédiées à venir) :
  -- purge ciblée sur les seules lignes de l'utilisateur, jamais celles des
  -- autres comptes. Les colonnes attendues sont précisées dans les commentaires
  -- de migration P4/P5 (share_imports.user_id, ai_messages.conversation_id).
  if to_regclass('public.shares') is not null
     and exists (
       select 1
       from pg_catalog.pg_attribute a
       join pg_catalog.pg_class c on c.oid = a.attrelid
       join pg_catalog.pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public'
         and c.relname = 'shares'
         and a.attname = 'owner_id'
         and a.attnum > 0
         and not a.attisdropped
     ) then
    execute 'delete from public.shares where owner_id = $1' using v_uid;
  end if;

  if to_regclass('public.share_imports') is not null
     and exists (
       select 1
       from pg_catalog.pg_attribute a
       join pg_catalog.pg_class c on c.oid = a.attrelid
       join pg_catalog.pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public'
         and c.relname = 'share_imports'
         and a.attname = 'user_id'
         and a.attnum > 0
         and not a.attisdropped
     ) then
    -- Uniquement les imports effectués par l'utilisateur supprimé ; les imports
    -- d'autres comptes ne sont pas touchés par ce DELETE.
    execute 'delete from public.share_imports where user_id = $1' using v_uid;
  end if;

  if to_regclass('public.ai_messages') is not null
     and to_regclass('public.ai_conversations') is not null
     and exists (
       select 1
       from pg_catalog.pg_attribute a
       join pg_catalog.pg_class c on c.oid = a.attrelid
       join pg_catalog.pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public'
         and c.relname = 'ai_messages'
         and a.attname = 'conversation_id'
         and a.attnum > 0
         and not a.attisdropped
     )
     and exists (
       select 1
       from pg_catalog.pg_attribute a
       join pg_catalog.pg_class c on c.oid = a.attrelid
       join pg_catalog.pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public'
         and c.relname = 'ai_conversations'
         and a.attname = 'user_id'
         and a.attnum > 0
         and not a.attisdropped
     ) then
    execute
      'delete from public.ai_messages
        where conversation_id in (
          select id from public.ai_conversations where user_id = $1
        )'
      using v_uid;
  end if;

  if to_regclass('public.ai_conversations') is not null
     and exists (
       select 1
       from pg_catalog.pg_attribute a
       join pg_catalog.pg_class c on c.oid = a.attrelid
       join pg_catalog.pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public'
         and c.relname = 'ai_conversations'
         and a.attname = 'user_id'
         and a.attnum > 0
         and not a.attisdropped
     ) then
    execute 'delete from public.ai_conversations where user_id = $1' using v_uid;
  end if;

  -- 3.3 Compte Auth : la suppression cascade sur les FK auth.users restantes.
  delete from auth.users
   where id = v_uid;
end;
$$;

comment on function public.delete_own_account() is
  'RPC RGPD (security definer, search_path vide) : supprime toutes les données Soma de auth.uid() (dont P4/P5 par colonnes explicites) puis la ligne auth.users du compte courant.';

revoke all on function public.delete_own_account() from public, anon;
grant execute on function public.delete_own_account() to authenticated;

-- -----------------------------------------------------------------------------
-- 4. Rechargement du cache de schéma PostgREST et validation de transaction
-- -----------------------------------------------------------------------------
notify pgrst, 'reload schema';

commit;
