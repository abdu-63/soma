-- =============================================================================
-- Soma — lot P3.1 — réglages des rappels de séance sur user_settings
-- Fichier : supabase/migrations/20261226000008_p3_reminders.sql
-- Date    : 2026-12-26
--
-- CIBLE : projet Supabase DÉDIÉ à Soma oxxdlmnhbnbvdblyafxx. NE JAMAIS
--         appliquer au projet CinéLyon nnudgmytwfmxsdwectzf.
--         Cette migration est PRÉPARÉE par le lot P3.1 et PAS ENCORE APPLIQUÉE :
--         elle sera poussée par le coordinateur via
--         `npx supabase@latest db push --remote="$DATABASE_URL" --yes`
--         (voir supabase/README.md).
--
-- Contexte : `user_settings` (migration 0001) porte déjà `timezone text`
-- nullable, réservé à P3.1. Cette migration ajoute les champs de rappels :
--   - reminders_enabled boolean NOT NULL DEFAULT false ;
--   - reminder_days smallint[] NOT NULL DEFAULT '{}' (jours ISO 0 = lundi …
--     6 = dimanche, alignés sur le mobile) ;
--   - reminder_time text NOT NULL DEFAULT '18:00' (HH:MM, 24 h) ;
--   - reminder_program_id text NULL (PRESET_PROGRAM_ID ou id local d'un
--     programme personnalisé, 1–64 caractères après trim) ;
--   - reminder_session_id text NULL (A/B pour le prédéfini ou id de séance
--     personnalisée, 1–64 caractères ; exige reminder_program_id non NULL).
--   `timezone` (déjà présente) stocke le fuseau IANA du rappel ; NULL = fuseau
--   de l'appareil (détecté côté mobile).
--
-- Rétrocompatibilité :
--   - les anciens clients qui n'envoient que theme/sound (INSERT/UPDATE) ne
--     touchent pas ces colonnes : les DEFAULT s'appliquent à l'insertion et les
--     valeurs existantes sont conservées à la mise à jour ;
--   - les anciens clients qui ne lisent que theme/sound continuent de
--     fonctionner (colonnes supplémentaires ignorées) ;
--   - les lignes existantes reçoivent automatiquement les valeurs par défaut
--     (rappels désactivés, aucun jour, 18:00, fuseau NULL).
--   Le mobile P3 utilise en plus un repli sans ces colonnes si la migration
--   n'est pas encore appliquée (pull/select legacy et push sans rappels).
--
-- Idempotence : `add column if not exists`, contraintes ajoutées uniquement si
-- absentes (blocs DO), `comment on`, `notify pgrst`.
-- Transactionnelle : begin; … commit;.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Colonnes de rappels (timezone existe déjà depuis 0001)
-- -----------------------------------------------------------------------------
alter table public.user_settings
  add column if not exists reminders_enabled boolean not null default false,
  add column if not exists reminder_days smallint[] not null default '{}'::smallint[],
  add column if not exists reminder_time text not null default '18:00',
  add column if not exists reminder_program_id text,
  add column if not exists reminder_session_id text;

comment on column public.user_settings.reminders_enabled is
  'Rappels de séance activés (P3.1) ; false par défaut (aucun rappel sans consentement explicite).';
comment on column public.user_settings.reminder_days is
  'Jours ISO des rappels : 0 = lundi … 6 = dimanche (smallint[], dédupliqués et triés côté app) ; vide par défaut.';
comment on column public.user_settings.reminder_time is
  'Heure locale des rappels au format HH:MM (24 h), 00:00 à 23:59 ; défaut 18:00.';
comment on column public.user_settings.reminder_program_id is
  'Programme visé par les rappels (full-body-maison ou id local de programme personnalisé, 1–64) ; NULL = séance suivante suggérée.';
comment on column public.user_settings.reminder_session_id is
  'Séance visée dans reminder_program_id (A/B ou id de séance personnalisée, 1–64) ; NULL = séance suivante du programme.';
comment on column public.user_settings.timezone is
  'Fuseau IANA des rappels (ex. Europe/Paris, 1–64) ; NULL = fuseau de l''appareil détecté côté mobile.';

-- -----------------------------------------------------------------------------
-- 2. Contraintes (alignées sur le schéma Zod mobile)
-- -----------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1
      from pg_constraint
     where conname = 'user_settings_reminder_days_check'
       and conrelid = 'public.user_settings'::regclass
  ) then
    alter table public.user_settings
      add constraint user_settings_reminder_days_check check (
        cardinality(reminder_days) <= 7
        and reminder_days <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]
      );
  end if;

  if not exists (
    select 1
      from pg_constraint
     where conname = 'user_settings_reminder_enabled_days_check'
       and conrelid = 'public.user_settings'::regclass
  ) then
    alter table public.user_settings
      add constraint user_settings_reminder_enabled_days_check check (
        not reminders_enabled or cardinality(reminder_days) >= 1
      );
  end if;

  if not exists (
    select 1
      from pg_constraint
     where conname = 'user_settings_reminder_time_check'
       and conrelid = 'public.user_settings'::regclass
  ) then
    alter table public.user_settings
      add constraint user_settings_reminder_time_check check (
        reminder_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      );
  end if;

  if not exists (
    select 1
      from pg_constraint
     where conname = 'user_settings_reminder_program_id_check'
       and conrelid = 'public.user_settings'::regclass
  ) then
    alter table public.user_settings
      add constraint user_settings_reminder_program_id_check check (
        reminder_program_id is null
        or char_length(btrim(reminder_program_id)) between 1 and 64
      );
  end if;

  if not exists (
    select 1
      from pg_constraint
     where conname = 'user_settings_reminder_session_id_check'
       and conrelid = 'public.user_settings'::regclass
  ) then
    alter table public.user_settings
      add constraint user_settings_reminder_session_id_check check (
        reminder_session_id is null
        or char_length(btrim(reminder_session_id)) between 1 and 64
      );
  end if;

  if not exists (
    select 1
      from pg_constraint
     where conname = 'user_settings_reminder_target_check'
       and conrelid = 'public.user_settings'::regclass
  ) then
    alter table public.user_settings
      add constraint user_settings_reminder_target_check check (
        reminder_session_id is null or reminder_program_id is not null
      );
  end if;
end
$$;

-- -----------------------------------------------------------------------------
-- 3. Rechargement du cache de schéma PostgREST
-- -----------------------------------------------------------------------------
notify pgrst, 'reload schema';

commit;
