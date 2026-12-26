-- =============================================================================
-- Soma — lot P1.4a — Correctifs post-revue (migration 4)
-- Fichier : supabase/migrations/20261226000004_p1_4a_fixes.sql
-- Date    : 2026-12-26
--
-- CIBLE : projet Supabase DÉDIÉ à Soma oxxdlmnhbnbvdblyafxx. NE JAMAIS
--         appliquer au projet CinéLyon nnudgmytwfmxsdwectzf.
--         Les migrations 0001/0002/0003 sont déjà appliquées ; ce fichier est
--         PRÉPARÉ et PAS ENCORE APPLIQUÉ (à pousser par le coordinateur).
--
-- Contenu :
--   1. Alignement du défaut des réglages sur le défaut local de l'app
--      (`theme = 'dark'`) : défaut de colonne, `handle_new_user()`, et
--      rattrapage des lignes jamais modifiées (`theme='auto'`, `sound=true`,
--      `revision=1` → `dark`, ce qui passe leur revision à 2 et notifie les
--      clients via `updated_at`).
--   2. Précision temporelle : `set_updated_at()` utilise `clock_timestamp()`
--      (au lieu de `now()` figé au début de transaction) pour que le curseur
--      `updated_at` distingue les écritures successives d'une même transaction.
--   3. Triggers de propagation enfants → parent (`soma_touch_program_from_session`,
--      `soma_touch_session_from_exercise`) réécrits avec `clock_timestamp()` et
--      garde `IS DISTINCT FROM` sur les colonnes métier : aucun UPDATE parent
--      inutile si la ligne enfant n'a pas réellement changé.
--
-- Idempotence : toutes les instructions sont rejouables (alter column set
-- default, update conditionnel, create or replace function, revoke/grant).
-- Transactionnelle : begin; … commit;.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Précision des horodatages serveur (updated_at / revision)
-- -----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end;
$$;

comment on function public.set_updated_at() is
  'Trigger BEFORE INSERT OR UPDATE : pose updated_at avec clock_timestamp() (horodatage serveur précis, même par transaction).';

revoke all on function public.set_updated_at() from public, anon, authenticated;
grant execute on function public.set_updated_at() to service_role;

-- -----------------------------------------------------------------------------
-- 2. Défaut des réglages aligné sur l'app (dark)
-- -----------------------------------------------------------------------------
alter table public.user_settings
  alter column theme set default 'dark';

comment on column public.user_settings.theme is
  'Préférence de thème : auto, light ou dark (défaut dark, aligné sur le défaut local de l''app).';

-- Rattrapage des comptes créés avant ce correctif : la ligne initiale
-- auto/true/revision=1 n'a jamais été modifiée ; on l'aligne sur dark.
update public.user_settings
   set theme = 'dark'
 where theme = 'auto'
   and sound = true
   and revision = 1
   and deleted_at is null;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id)
  values (new.id)
  on conflict (id) do nothing;

  insert into public.user_settings (user_id, theme)
  values (new.id, 'dark')
  on conflict (user_id) do nothing;

  return new;
end;
$$;

comment on function public.handle_new_user() is
  'Trigger AFTER INSERT sur auth.users : crée la ligne profiles et la ligne user_settings du nouveau compte (thème par défaut dark, on conflict do nothing).';

revoke all on function public.handle_new_user() from public, anon, authenticated;
grant execute on function public.handle_new_user() to service_role;

-- -----------------------------------------------------------------------------
-- 3. Triggers de propagation enfants → parent sans UPDATE inutile
-- -----------------------------------------------------------------------------
create or replace function public.soma_touch_program_from_session()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if old.program_id is not distinct from new.program_id
       and old.client_key is not distinct from new.client_key
       and old.name is not distinct from new.name
       and old.position is not distinct from new.position
       and old.deleted_at is not distinct from new.deleted_at then
      return new;
    end if;
  end if;

  if tg_op = 'UPDATE' then
    if old.program_id is distinct from new.program_id then
      update public.programs
         set updated_at = clock_timestamp()
       where id = old.program_id;
    end if;
  end if;

  update public.programs
     set updated_at = clock_timestamp()
   where id = new.program_id;

  return new;
end;
$$;

comment on function public.soma_touch_program_from_session() is
  'Trigger AFTER INSERT OR UPDATE sur program_sessions : remonte updated_at/revision du programme parent uniquement si la séance a réellement changé (clock_timestamp).';

revoke all on function public.soma_touch_program_from_session() from public, anon, authenticated;
grant execute on function public.soma_touch_program_from_session() to service_role;

create or replace function public.soma_touch_session_from_exercise()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if old.session_id is not distinct from new.session_id
       and old.client_key is not distinct from new.client_key
       and old.exercise_id is not distinct from new.exercise_id
       and old.sets is not distinct from new.sets
       and old.reps is not distinct from new.reps
       and old.rest is not distinct from new.rest
       and old.position is not distinct from new.position
       and old.deleted_at is not distinct from new.deleted_at then
      return new;
    end if;
  end if;

  if tg_op = 'UPDATE' then
    if old.session_id is distinct from new.session_id then
      update public.program_sessions
         set updated_at = clock_timestamp()
       where id = old.session_id;
    end if;
  end if;

  update public.program_sessions
     set updated_at = clock_timestamp()
   where id = new.session_id;

  return new;
end;
$$;

comment on function public.soma_touch_session_from_exercise() is
  'Trigger AFTER INSERT OR UPDATE sur program_exercises : remonte updated_at/revision de la séance parente uniquement si l''exercice a réellement changé (clock_timestamp).';

revoke all on function public.soma_touch_session_from_exercise() from public, anon, authenticated;
grant execute on function public.soma_touch_session_from_exercise() to service_role;

-- -----------------------------------------------------------------------------
-- 4. Rechargement du cache de schéma PostgREST et validation de transaction
-- -----------------------------------------------------------------------------
notify pgrst, 'reload schema';

commit;
