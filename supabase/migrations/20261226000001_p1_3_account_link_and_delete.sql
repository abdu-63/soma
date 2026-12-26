-- =============================================================================
-- Soma — lot P1.3 — Liaison local → compte et suppression de compte (RGPD)
-- Fichier : supabase/migrations/20261226000001_p1_3_account_link_and_delete.sql
-- Date    : 2026-12-26
--
-- CIBLE : projet Supabase DÉDIÉ à Soma oxxdlmnhbnbvdblyafxx. NE JAMAIS
--         appliquer au projet CinéLyon nnudgmytwfmxsdwectzf (production).
--         Ce fichier est versionné ; il est appliqué sur le projet Soma via
--         `npx supabase@latest db push --remote="$DATABASE_URL" --yes`
--         (voir supabase/README.md, section P1.3).
--
-- Contenu :
--   1. Colonnes `client_key` sur `programs` et `workout_logs` (clé locale
--      d'origine, pour l'idempotence de l'import P1.3).
--   2. Contraintes de format (1–64 caractères après trim, ou NULL).
--   3. Index uniques partiels par utilisateur `(user_id, client_key)` limités
--      aux lignes actives (`client_key IS NOT NULL AND deleted_at IS NULL`).
--      Note : un ON CONFLICT PostgREST ne peut pas inférer un index partiel
--      sans prédicat ; l'app P1.3 fait donc un SELECT puis INSERT (idempotent)
--      et ces index servent de garde-fou serveur.
--   4. RPC `public.delete_own_account()` (security definer, search_path vide) :
--      supprime les données Soma de auth.uid() puis la ligne auth.users.
--      Les tables P4/P5 (shares, share_imports, ai_conversations,
--      ai_messages), si elles existent déjà, sont purgées par utilisateur
--      lorsqu'elles exposent une colonne `user_id` ou `owner_id` ; à défaut,
--      leurs futures migrations devront ajouter une FK ON DELETE CASCADE vers
--      auth.users (ou compléter cette fonction).
--
-- Prérequis d'exécution de la RPC : la fonction est créée par le rôle qui
-- applique la migration (rôle `postgres` sur Supabase). Un DELETE sur
-- `auth.users` exige que ce rôle (owner de la fonction security definer) ait
-- le privilège DELETE sur auth.users (et les droits de cascade sur le schéma
-- auth). C'est le cas du rôle `postgres`/propriétaire de migration Supabase ;
-- à vérifier après application : appeler la RPC avec un compte de test et
-- contrôler que la ligne auth.users et toutes les lignes public.* ont disparu.
-- Si le rôle de migration n'avait pas ce privilège, basculer la suppression du
-- compte sur l'Admin API via une Edge Function service_role.
--
-- Idempotence : toutes les instructions sont rejouables (add column if not
-- exists, create unique index if not exists, DO conditionnels, create or
-- replace, revoke/grant). Transactionnelle : begin; … commit;.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Colonnes client_key (clé locale d'origine pour l'idempotence de l'import)
-- -----------------------------------------------------------------------------
alter table public.programs
  add column if not exists client_key text;

alter table public.workout_logs
  add column if not exists client_key text;

comment on column public.programs.client_key is
  'Clé locale d''origine du programme (CustomProgram.id, ex. « prog-… ») pour l''import idempotent P1.3 ; NULL pour un programme créé directement côté serveur.';
comment on column public.workout_logs.client_key is
  'Clé locale d''origine du log (WorkoutLog.id, ex. « s<horodatage> ») pour l''import idempotent P1.3 ; NULL pour un log créé sans clé locale.';

-- -----------------------------------------------------------------------------
-- 2. Contraintes de format de client_key (1–64 caractères après trim, ou NULL)
-- -----------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1
    from pg_catalog.pg_constraint
    where conname = 'programs_client_key_check'
      and conrelid = 'public.programs'::regclass
  ) then
    alter table public.programs
      add constraint programs_client_key_check check (
        client_key is null
        or char_length(btrim(client_key)) between 1 and 64
      );
  end if;

  if not exists (
    select 1
    from pg_catalog.pg_constraint
    where conname = 'workout_logs_client_key_check'
      and conrelid = 'public.workout_logs'::regclass
  ) then
    alter table public.workout_logs
      add constraint workout_logs_client_key_check check (
        client_key is null
        or char_length(btrim(client_key)) between 1 and 64
      );
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Index uniques partiels par utilisateur (lignes actives uniquement)
-- -----------------------------------------------------------------------------
-- Un tombstone (deleted_at non NULL) ou une ligne sans client_key (créée
-- directement côté serveur) n'entre pas en conflit : aucune donnée existante
-- n'est cassée (client_key NULL par défaut).
create unique index if not exists programs_user_client_key_active_unique
  on public.programs (user_id, client_key)
  where client_key is not null
    and deleted_at is null;

create unique index if not exists workout_logs_user_client_key_active_unique
  on public.workout_logs (user_id, client_key)
  where client_key is not null
    and deleted_at is null;

-- -----------------------------------------------------------------------------
-- 4. RPC de suppression du compte courant (RGPD)
-- -----------------------------------------------------------------------------
-- Supprime toutes les données de auth.uid() dans les tables Soma puis la ligne
-- auth.users (la cascade des FK couvre les éventuelles lignes P4/P5 restantes).
-- security definer + search_path vide : la fonction agit avec les droits de
-- son propriétaire (rôle de migration) et toutes les tables sont qualifiées.
create or replace function public.delete_own_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_table text;
  v_column text;
begin
  if v_uid is null then
    raise exception 'Authentification requise pour supprimer le compte'
      using errcode = 'insufficient_privilege';
  end if;

  -- 4.1 Tables Soma P1.1 : enfants avant parents.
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

  -- 4.2 Tables P4/P5 si leurs migrations sont déjà appliquées : purge
  -- conditionnelle par user_id / owner_id quand la table et la colonne existent.
  -- Les lignes restantes (ex. ai_messages rattachées à une conversation) sont
  -- supprimées par la cascade de auth.users ou par les futures migrations.
  foreach v_table in array array[
    'shares',
    'share_imports',
    'ai_conversations',
    'ai_messages'
  ]
  loop
    if to_regclass(format('public.%I', v_table)) is not null then
      foreach v_column in array array['user_id', 'owner_id']
      loop
        if exists (
          select 1
          from pg_catalog.pg_attribute a
          join pg_catalog.pg_class c on c.oid = a.attrelid
          join pg_catalog.pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'public'
            and c.relname = v_table
            and a.attname = v_column
            and a.attnum > 0
            and not a.attisdropped
        ) then
          execute format('delete from public.%I where %I = $1', v_table, v_column)
            using v_uid;
        end if;
      end loop;
    end if;
  end loop;

  -- 4.3 Compte Auth : la suppression cascade sur les FK auth.users restantes.
  delete from auth.users
   where id = v_uid;
end;
$$;

comment on function public.delete_own_account() is
  'RPC RGPD (security definer, search_path vide) : supprime toutes les données Soma de auth.uid() puis la ligne auth.users du compte courant.';

revoke all on function public.delete_own_account() from public, anon;
grant execute on function public.delete_own_account() to authenticated;

-- -----------------------------------------------------------------------------
-- 5. Rechargement du cache de schéma PostgREST et validation de transaction
-- -----------------------------------------------------------------------------
notify pgrst, 'reload schema';

commit;
