-- =============================================================================
-- Soma — lot P1.1 — Schéma Supabase initial
-- Fichier : supabase/migrations/20261225000001_soma_initial_schema.sql
-- Date    : 2026-12-25
--
-- CIBLE : projet Supabase DÉDIÉ à Soma. NE JAMAIS appliquer au projet CinéLyon
--         nnudgmytwfmxsdwectzf (base de production : showtimes, film_catalog,
--         reservations…). Cette migration n'a PAS été exécutée à distance par
--         le lot P1.1 : elle est versionnée puis appliquée plus tard sur le
--         projet Soma dédié (voir supabase/README.md).
--
-- Périmètre (aligné sur mobile/src/domain/types.ts et schemas.ts) :
--   profiles, user_settings, programs, program_sessions, program_exercises,
--   workout_logs, consents.
-- Hors périmètre volontaire :
--   - P4 : shares, share_imports → migration dédiée du lot P4.1a ;
--   - P5 : ai_conversations, ai_messages → migration dédiée des lots P5.1/P5.2b ;
--   - la séance en cours (ActiveWorkout) reste locale sur l'appareil, jamais
--     synchronisée ni stockée ici ;
--   - le catalogue d'exercices reste embarqué dans l'app (P2.1) : seule la
--     référence texte exercise_id est stockée.
--
-- Idempotence : toutes les instructions sont rejouables (if not exists,
-- create or replace, drop … if exists). Transactionnelle : begin; … commit;.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Extension
-- -----------------------------------------------------------------------------
-- gen_random_uuid() est natif depuis PostgreSQL 13 ; pgcrypto reste créée
-- (convention Supabase) pour les usages ultérieurs.
create extension if not exists pgcrypto with schema extensions;

-- -----------------------------------------------------------------------------
-- 2. Fonctions génériques de synchronisation (updated_at et revision)
-- -----------------------------------------------------------------------------
-- Choix de modélisation :
--   * updated_at est toujours posé par le serveur (now() = début de transaction)
--     à l'insertion et à chaque mise à jour ; toute valeur envoyée par le client
--     est écrasée. C'est l'horodatage de référence pour le pull P1.4a.
--   * revision démarre à 1 et est incrémentée par le serveur à chaque UPDATE ;
--     le client ne peut pas la fixer ni la rétrograder. C'est un numéro de
--     version monotone par ligne, exploité par P1.4b (comparaison / écriture
--     conditionnelle) conjointement à updated_at.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

comment on function public.set_updated_at() is
  'Trigger BEFORE INSERT OR UPDATE : pose updated_at avec l''heure serveur.';

revoke all on function public.set_updated_at() from public, anon, authenticated;
grant execute on function public.set_updated_at() to service_role;

create or replace function public.bump_revision()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.revision := 1;
  else
    new.revision := coalesce(old.revision, 0) + 1;
  end if;
  return new;
end;
$$;

comment on function public.bump_revision() is
  'Trigger BEFORE INSERT OR UPDATE : revision = 1 à l''insertion, old.revision + 1 à chaque mise à jour serveur.';

revoke all on function public.bump_revision() from public, anon, authenticated;
grant execute on function public.bump_revision() to service_role;

-- -----------------------------------------------------------------------------
-- 3. Tables
-- -----------------------------------------------------------------------------

-- 3.1 profiles — profil minimal, une ligne par compte auth.users --------------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_display_name_check check (
    display_name is null
    or char_length(btrim(display_name)) between 1 and 80
  )
);

comment on table public.profiles is
  'Profil minimal d''un compte Soma ; id = auth.users.id, supprimé en cascade avec le compte.';
comment on column public.profiles.id is
  'Identifiant du compte, égal à auth.users.id (clé primaire, cascade à la suppression du compte).';
comment on column public.profiles.display_name is
  'Pseudonyme facultatif (1 à 80 caractères après trim) ; non utilisé par l''app tant que P1.2 ne l''expose pas.';
comment on column public.profiles.created_at is
  'Date de création de la ligne (heure serveur).';
comment on column public.profiles.updated_at is
  'Dernière mise à jour (heure serveur, trigger set_updated_at).';

-- 3.2 user_settings — réglages synchronisés (un seul enregistrement/compte) ---
create table if not exists public.user_settings (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  theme text not null default 'auto',
  sound boolean not null default true,
  timezone text,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint user_settings_theme_check check (theme in ('auto', 'light', 'dark')),
  constraint user_settings_timezone_check check (
    timezone is null
    or char_length(btrim(timezone)) between 1 and 64
  ),
  constraint user_settings_revision_check check (revision >= 1)
);

comment on table public.user_settings is
  'Réglages synchronisables d''un compte (thème, son, fuseau pour P3) ; une ligne par utilisateur.';
comment on column public.user_settings.user_id is
  'Compte propriétaire, égal à auth.users.id (clé primaire).';
comment on column public.user_settings.theme is
  'Préférence de thème : auto, light ou dark (défaut auto).';
comment on column public.user_settings.sound is
  'Son activé (carillon de fin de repos) ; défaut true.';
comment on column public.user_settings.timezone is
  'Fuseau IANA facultatif (ex. Europe/Paris) réservé aux rappels P3.1 ; NULL tant que non renseigné.';
comment on column public.user_settings.revision is
  'Version serveur monotone (1 à l''insertion, +1 par mise à jour via trigger bump_revision).';
comment on column public.user_settings.created_at is
  'Date de création (heure serveur).';
comment on column public.user_settings.updated_at is
  'Dernière mise à jour (heure serveur, trigger set_updated_at) ; curseur de pull P1.4a.';
comment on column public.user_settings.deleted_at is
  'Tombstone (date de suppression logique) ; NULL si le réglage est actif.';

-- 3.3 programs — programmes personnalisés (le prédéfini reste dans l'app) -----
create table if not exists public.programs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  position integer not null default 0,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint programs_name_check check (char_length(btrim(name)) between 1 and 60),
  constraint programs_position_check check (position >= 0),
  constraint programs_revision_check check (revision >= 1)
);

comment on table public.programs is
  'Programmes personnalisés d''un compte (le programme prédéfini « Full body maison » reste local et n''est pas stocké).';
comment on column public.programs.id is
  'Identifiant UUID du programme (généré par le client en UUID ou par gen_random_uuid()).';
comment on column public.programs.user_id is
  'Compte propriétaire (auth.users.id) ; porte la condition RLS.';
comment on column public.programs.name is
  'Nom du programme, 1 à 60 caractères après trim (MAX_PROGRAM_NAME_LENGTH).';
comment on column public.programs.position is
  'Position d''affichage dans « Mes programmes » (entier >= 0, 0 = première place).';
comment on column public.programs.revision is
  'Version serveur monotone (1 à l''insertion, +1 par mise à jour via trigger bump_revision).';
comment on column public.programs.created_at is
  'Date de création (heure serveur).';
comment on column public.programs.updated_at is
  'Dernière mise à jour (heure serveur, trigger set_updated_at) ; curseur de pull P1.4a.';
comment on column public.programs.deleted_at is
  'Tombstone (date de suppression logique) ; NULL si le programme est actif.';

-- 3.4 program_sessions — séances d'un programme (10 actives max) --------------
create table if not exists public.program_sessions (
  id uuid primary key default gen_random_uuid(),
  program_id uuid not null references public.programs (id) on delete cascade,
  name text not null,
  position integer not null default 0,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint program_sessions_name_check check (char_length(btrim(name)) between 1 and 60),
  constraint program_sessions_position_check check (position >= 0),
  constraint program_sessions_revision_check check (revision >= 1)
);

comment on table public.program_sessions is
  'Séances d''un programme personnalisé (10 actives maximum vérifiées par trigger ; la présence d''au moins une séance reste une règle de l''app).';
comment on column public.program_sessions.id is
  'Identifiant UUID de la séance (référencé par program_exercises.session_id).';
comment on column public.program_sessions.program_id is
  'Programme parent (public.programs.id), supprimé en cascade.';
comment on column public.program_sessions.name is
  'Nom de la séance, 1 à 60 caractères après trim (MAX_SESSION_NAME_LENGTH).';
comment on column public.program_sessions.position is
  'Position de la séance dans le programme (entier >= 0).';
comment on column public.program_sessions.revision is
  'Version serveur monotone (1 à l''insertion, +1 par mise à jour via trigger bump_revision).';
comment on column public.program_sessions.created_at is
  'Date de création (heure serveur).';
comment on column public.program_sessions.updated_at is
  'Dernière mise à jour (heure serveur, trigger set_updated_at) ; curseur de pull P1.4a.';
comment on column public.program_sessions.deleted_at is
  'Tombstone (date de suppression logique) ; NULL si la séance est active.';

-- 3.5 program_exercises — lignes d'exercices d'une séance (0 à 15 actives) ---
create table if not exists public.program_exercises (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.program_sessions (id) on delete cascade,
  exercise_id text not null,
  sets integer not null,
  reps text not null,
  rest integer not null,
  position integer not null default 0,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint program_exercises_exercise_id_check check (
    char_length(btrim(exercise_id)) between 1 and 64
  ),
  constraint program_exercises_sets_check check (sets between 1 and 10),
  constraint program_exercises_reps_check check (char_length(btrim(reps)) between 1 and 30),
  constraint program_exercises_rest_check check (rest between 0 and 300),
  constraint program_exercises_position_check check (position >= 0),
  constraint program_exercises_revision_check check (revision >= 1)
);

comment on table public.program_exercises is
  'Lignes d''exercices d''une séance personnalisée ; unicité partielle (session_id, exercise_id) sur les lignes actives, max 15 actives par séance.';
comment on column public.program_exercises.id is
  'Identifiant UUID de la ligne d''exercice (équivalent de CustomProgramExercise.id).';
comment on column public.program_exercises.session_id is
  'Séance parente (public.program_sessions.id), supprimée en cascade.';
comment on column public.program_exercises.exercise_id is
  'Identifiant texte du catalogue local d''exercices (pas de FK : le catalogue P2.1 est embarqué dans l''app).';
comment on column public.program_exercises.sets is
  'Nombre de séries, entier de 1 à 10 (MAX_EXERCISE_SETS).';
comment on column public.program_exercises.reps is
  'Répétitions ou durée affichée (ex. « 8-12 », « 40 s »), 1 à 30 caractères après trim (MAX_EXERCISE_REPS_LENGTH).';
comment on column public.program_exercises.rest is
  'Repos en secondes, entier de 0 à 300 (MAX_EXERCISE_REST_SEC).';
comment on column public.program_exercises.position is
  'Position de la ligne dans la séance (entier >= 0).';
comment on column public.program_exercises.revision is
  'Version serveur monotone (1 à l''insertion, +1 par mise à jour via trigger bump_revision).';
comment on column public.program_exercises.created_at is
  'Date de création (heure serveur).';
comment on column public.program_exercises.updated_at is
  'Dernière mise à jour (heure serveur, trigger set_updated_at) ; curseur de pull P1.4a.';
comment on column public.program_exercises.deleted_at is
  'Tombstone (date de suppression logique) ; NULL si la ligne est active.';

-- 3.6 workout_logs — historique générique des séances terminées ---------------
create table if not exists public.workout_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  program_id text not null,
  program_name text not null,
  session text not null,
  session_name text not null,
  started_at timestamptz not null,
  finished_at timestamptz not null,
  duration_sec integer not null,
  sets_done integer not null,
  sets_total integer not null,
  exercises_done integer not null,
  exercises_total integer not null,
  skipped integer not null default 0,
  exercises jsonb,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint workout_logs_program_id_check check (
    char_length(btrim(program_id)) between 1 and 64
  ),
  constraint workout_logs_program_name_check check (
    char_length(btrim(program_name)) between 1 and 60
  ),
  constraint workout_logs_session_check check (
    char_length(btrim(session)) between 1 and 64
  ),
  constraint workout_logs_session_name_check check (
    char_length(btrim(session_name)) between 1 and 60
  ),
  constraint workout_logs_duration_check check (duration_sec >= 0),
  constraint workout_logs_sets_check check (
    sets_done >= 0 and sets_total > 0 and sets_done <= sets_total
  ),
  constraint workout_logs_exercises_count_check check (
    exercises_done >= 0 and exercises_total >= 0 and exercises_done <= exercises_total
  ),
  constraint workout_logs_skipped_check check (skipped >= 0),
  constraint workout_logs_exercises_jsonb_check check (
    exercises is null or jsonb_typeof(exercises) = 'array'
  ),
  constraint workout_logs_revision_check check (revision >= 1)
);

comment on table public.workout_logs is
  'Historique des séances terminées (WorkoutLog) pour tout programme prédéfini ou personnalisé ; instantané dénormalisé.';
comment on column public.workout_logs.id is
  'Identifiant UUID du log (les ids locaux de type « s<horodatage> » sont convertis en UUID à la liaison au compte, P1.3).';
comment on column public.workout_logs.user_id is
  'Compte propriétaire (auth.users.id) ; porte la condition RLS.';
comment on column public.workout_logs.program_id is
  'Identifiant texte instantané du programme joué (« full-body-maison » ou UUID d''un programme personnalisé) ; volontairement sans FK pour survivre à la suppression du programme et couvrir le prédéfini.';
comment on column public.workout_logs.program_name is
  'Nom du programme au moment de la séance (instantané, 1 à 60 caractères).';
comment on column public.workout_logs.session is
  'Identifiant de la séance dans son programme (« A », « B », « session-1 »…), 1 à 64 caractères.';
comment on column public.workout_logs.session_name is
  'Nom de la séance au moment de la séance (instantané, 1 à 60 caractères).';
comment on column public.workout_logs.started_at is
  'Début de la séance (epoch ms local converti en timestamptz par la synchro).';
comment on column public.workout_logs.finished_at is
  'Fin de la séance (epoch ms local converti en timestamptz par la synchro).';
comment on column public.workout_logs.duration_sec is
  'Durée en secondes entières (>= 0).';
comment on column public.workout_logs.sets_done is
  'Séries validées (0 <= sets_done <= sets_total).';
comment on column public.workout_logs.sets_total is
  'Séries prévues (> 0).';
comment on column public.workout_logs.exercises_done is
  'Exercices terminés (0 <= exercises_done <= exercises_total).';
comment on column public.workout_logs.exercises_total is
  'Exercices prévus dans la séance (>= 0).';
comment on column public.workout_logs.skipped is
  'Nombre d''exercices passés (>= 0) ; présent dans WorkoutLog côté app.';
comment on column public.workout_logs.exercises is
  'Instantané JSON facultatif des exercices (tableau) ; réservé, non utilisé par le schéma v3 actuel.';
comment on column public.workout_logs.revision is
  'Version serveur monotone (1 à l''insertion, +1 par mise à jour via trigger bump_revision).';
comment on column public.workout_logs.created_at is
  'Date de création (heure serveur).';
comment on column public.workout_logs.updated_at is
  'Dernière mise à jour (heure serveur, trigger set_updated_at) ; curseur de pull P1.4a.';
comment on column public.workout_logs.deleted_at is
  'Tombstone (date de suppression logique) ; NULL si le log est actif.';

-- 3.7 consents — consentements horodatés (append-only, P1.5) ------------------
create table if not exists public.consents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  type text not null,
  version text not null,
  granted_at timestamptz not null default now(),
  document_url text,
  created_at timestamptz not null default now(),
  constraint consents_type_check check (char_length(btrim(type)) between 1 and 64),
  constraint consents_version_check check (char_length(btrim(version)) between 1 and 32),
  constraint consents_document_url_check check (
    document_url is null
    or (char_length(document_url) <= 2048 and document_url ~ '^https?://')
  ),
  constraint consents_user_type_version_key unique (user_id, type, version)
);

comment on table public.consents is
  'Consentements par compte (ex. politique de confidentialité, traitement des données de santé), append-only : pas d''UPDATE/DELETE pour authenticated.';
comment on column public.consents.id is
  'Identifiant UUID de la ligne de consentement.';
comment on column public.consents.user_id is
  'Compte ayant consenti (auth.users.id) ; porte la condition RLS.';
comment on column public.consents.type is
  'Type de consentement (texte libre borné, ex. privacy, terms, health_data).';
comment on column public.consents.version is
  'Version du document accepté (ex. 2026-12-25 ou 1.0), 1 à 32 caractères.';
comment on column public.consents.granted_at is
  'Date et heure du consentement (heure serveur par défaut).';
comment on column public.consents.document_url is
  'URL https du document accepté (facultative, <= 2048 caractères).';
comment on column public.consents.created_at is
  'Date d''insertion de la ligne (heure serveur).';

-- -----------------------------------------------------------------------------
-- 4. Helpers RLS pour les tables enfants (security definer, search_path vide)
-- -----------------------------------------------------------------------------
create or replace function public.soma_owns_program(p_program_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.programs p
    where p.id = p_program_id
      and p.user_id = auth.uid()
  );
$$;

comment on function public.soma_owns_program(uuid) is
  'Helper RLS (security definer, search_path vide) : vrai si auth.uid() possède le programme indiqué, tombstones inclus.';

revoke all on function public.soma_owns_program(uuid) from public, anon, authenticated;
grant execute on function public.soma_owns_program(uuid) to authenticated, service_role;

create or replace function public.soma_owns_session(p_session_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.program_sessions s
    join public.programs p on p.id = s.program_id
    where s.id = p_session_id
      and p.user_id = auth.uid()
  );
$$;

comment on function public.soma_owns_session(uuid) is
  'Helper RLS (security definer, search_path vide) : vrai si auth.uid() possède la séance indiquée via son programme, tombstones inclus.';

revoke all on function public.soma_owns_session(uuid) from public, anon, authenticated;
grant execute on function public.soma_owns_session(uuid) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 5. Triggers de bornes métier (limites quantitatives de l'app)
-- -----------------------------------------------------------------------------
-- Limites alignées sur mobile/src/domain/types.ts :
--   MAX_USER_PROGRAMS = 20, MAX_SESSIONS_PER_PROGRAM = 10,
--   MAX_EXERCISES_PER_SESSION = 15.
-- Les lignes supprimées logiquement (deleted_at non NULL) ne comptent pas.
-- Fonctions VOLONTAIREMENT security invoker : sous authenticated, la requête de
-- comptage est filtrée par RLS (donc limitée aux lignes de l'utilisateur), et
-- service_role / postgres comptent tout. Un verrou consultatif par parent
-- sérialise les insertions concurrentes pour ne pas dépasser la borne.
create or replace function public.enforce_max_programs_per_user()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_count integer;
begin
  if new.deleted_at is not null then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.deleted_at is null and old.user_id = new.user_id then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('public.programs:' || new.user_id::text, 0));
  select count(*)
    into v_count
    from public.programs p
   where p.user_id = new.user_id
     and p.deleted_at is null
     and p.id <> new.id;
  if v_count >= 20 then
    raise exception 'Limite de 20 programmes personnalisés atteinte pour cet utilisateur'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

comment on function public.enforce_max_programs_per_user() is
  'Trigger BEFORE INSERT/UPDATE : refuse un 21e programme actif (deleted_at IS NULL) pour un même utilisateur.';

revoke all on function public.enforce_max_programs_per_user() from public, anon, authenticated;
grant execute on function public.enforce_max_programs_per_user() to service_role;

create or replace function public.enforce_max_sessions_per_program()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_count integer;
begin
  if new.deleted_at is not null then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.deleted_at is null and old.program_id = new.program_id then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('public.program_sessions:' || new.program_id::text, 0));
  select count(*)
    into v_count
    from public.program_sessions s
   where s.program_id = new.program_id
     and s.deleted_at is null
     and s.id <> new.id;
  if v_count >= 10 then
    raise exception 'Limite de 10 séances actives atteinte pour ce programme'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

comment on function public.enforce_max_sessions_per_program() is
  'Trigger BEFORE INSERT/UPDATE : refuse une 11e séance active dans un même programme.';

revoke all on function public.enforce_max_sessions_per_program() from public, anon, authenticated;
grant execute on function public.enforce_max_sessions_per_program() to service_role;

create or replace function public.enforce_max_exercises_per_session()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_count integer;
begin
  if new.deleted_at is not null then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.deleted_at is null and old.session_id = new.session_id then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('public.program_exercises:' || new.session_id::text, 0));
  select count(*)
    into v_count
    from public.program_exercises e
   where e.session_id = new.session_id
     and e.deleted_at is null
     and e.id <> new.id;
  if v_count >= 15 then
    raise exception 'Limite de 15 exercices actifs atteinte pour cette séance'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

comment on function public.enforce_max_exercises_per_session() is
  'Trigger BEFORE INSERT/UPDATE : refuse un 16e exercice actif dans une même séance.';

revoke all on function public.enforce_max_exercises_per_session() from public, anon, authenticated;
grant execute on function public.enforce_max_exercises_per_session() to service_role;

-- -----------------------------------------------------------------------------
-- 6. Triggers updated_at / revision / bornes
-- -----------------------------------------------------------------------------

-- profiles (pas de revision : ligne de profil simple)
drop trigger if exists trg_profiles_set_updated_at on public.profiles;
create trigger trg_profiles_set_updated_at
  before insert or update on public.profiles
  for each row execute function public.set_updated_at();

-- user_settings
drop trigger if exists trg_user_settings_set_updated_at on public.user_settings;
create trigger trg_user_settings_set_updated_at
  before insert or update on public.user_settings
  for each row execute function public.set_updated_at();

drop trigger if exists trg_user_settings_bump_revision on public.user_settings;
create trigger trg_user_settings_bump_revision
  before insert or update on public.user_settings
  for each row execute function public.bump_revision();

-- programs
drop trigger if exists trg_programs_set_updated_at on public.programs;
create trigger trg_programs_set_updated_at
  before insert or update on public.programs
  for each row execute function public.set_updated_at();

drop trigger if exists trg_programs_bump_revision on public.programs;
create trigger trg_programs_bump_revision
  before insert or update on public.programs
  for each row execute function public.bump_revision();

drop trigger if exists trg_programs_enforce_max_per_user on public.programs;
create trigger trg_programs_enforce_max_per_user
  before insert or update of deleted_at, user_id on public.programs
  for each row execute function public.enforce_max_programs_per_user();

-- program_sessions
drop trigger if exists trg_program_sessions_set_updated_at on public.program_sessions;
create trigger trg_program_sessions_set_updated_at
  before insert or update on public.program_sessions
  for each row execute function public.set_updated_at();

drop trigger if exists trg_program_sessions_bump_revision on public.program_sessions;
create trigger trg_program_sessions_bump_revision
  before insert or update on public.program_sessions
  for each row execute function public.bump_revision();

drop trigger if exists trg_program_sessions_enforce_max_per_program on public.program_sessions;
create trigger trg_program_sessions_enforce_max_per_program
  before insert or update of deleted_at, program_id on public.program_sessions
  for each row execute function public.enforce_max_sessions_per_program();

-- program_exercises
drop trigger if exists trg_program_exercises_set_updated_at on public.program_exercises;
create trigger trg_program_exercises_set_updated_at
  before insert or update on public.program_exercises
  for each row execute function public.set_updated_at();

drop trigger if exists trg_program_exercises_bump_revision on public.program_exercises;
create trigger trg_program_exercises_bump_revision
  before insert or update on public.program_exercises
  for each row execute function public.bump_revision();

drop trigger if exists trg_program_exercises_enforce_max_per_session on public.program_exercises;
create trigger trg_program_exercises_enforce_max_per_session
  before insert or update of deleted_at, session_id on public.program_exercises
  for each row execute function public.enforce_max_exercises_per_session();

-- workout_logs
drop trigger if exists trg_workout_logs_set_updated_at on public.workout_logs;
create trigger trg_workout_logs_set_updated_at
  before insert or update on public.workout_logs
  for each row execute function public.set_updated_at();

drop trigger if exists trg_workout_logs_bump_revision on public.workout_logs;
create trigger trg_workout_logs_bump_revision
  before insert or update on public.workout_logs
  for each row execute function public.bump_revision();

-- -----------------------------------------------------------------------------
-- 7. Création automatique de profiles et user_settings à l'inscription
-- -----------------------------------------------------------------------------
-- security definer + search_path = public (conforme à la consigne P1.1) ;
-- les tables sont malgré tout qualifiées et on conflict do nothing rend le
-- trigger rejouable sans erreur si une ligne existe déjà.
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

  insert into public.user_settings (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

comment on function public.handle_new_user() is
  'Trigger AFTER INSERT sur auth.users : crée la ligne profiles et la ligne user_settings du nouveau compte (on conflict do nothing).';

revoke all on function public.handle_new_user() from public, anon, authenticated;
grant execute on function public.handle_new_user() to service_role;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Rattrapage idempotent pour d'éventuels comptes créés avant cette migration.
insert into public.profiles (id)
select u.id
from auth.users u
on conflict (id) do nothing;

insert into public.user_settings (user_id)
select u.id
from auth.users u
on conflict (user_id) do nothing;

-- -----------------------------------------------------------------------------
-- 8. Index
-- -----------------------------------------------------------------------------
-- Curseurs de pull (user_id, updated_at), listes ordonnées (position),
-- tombstones (purge P1.4b) et intégrités partielles hors lignes supprimées.

create index if not exists profiles_updated_at_idx
  on public.profiles (updated_at);

create index if not exists user_settings_updated_at_idx
  on public.user_settings (updated_at);

create index if not exists programs_user_id_idx
  on public.programs (user_id);

create index if not exists programs_user_updated_at_idx
  on public.programs (user_id, updated_at);

create index if not exists programs_user_position_idx
  on public.programs (user_id, position)
  where deleted_at is null;

create index if not exists programs_deleted_at_idx
  on public.programs (deleted_at)
  where deleted_at is not null;

create index if not exists program_sessions_program_id_idx
  on public.program_sessions (program_id);

create index if not exists program_sessions_program_position_idx
  on public.program_sessions (program_id, position)
  where deleted_at is null;

create index if not exists program_sessions_updated_at_idx
  on public.program_sessions (updated_at);

create index if not exists program_sessions_deleted_at_idx
  on public.program_sessions (deleted_at)
  where deleted_at is not null;

-- Unicité du nom de séance dans un programme (insensible à la casse et aux
-- espaces de bord), uniquement sur les séances actives : un nom libéré par une
-- suppression logique peut être réutilisé.
create unique index if not exists program_sessions_program_name_active_unique
  on public.program_sessions (program_id, lower(btrim(name)))
  where deleted_at is null;

create index if not exists program_exercises_session_id_idx
  on public.program_exercises (session_id);

create index if not exists program_exercises_session_position_idx
  on public.program_exercises (session_id, position)
  where deleted_at is null;

create index if not exists program_exercises_updated_at_idx
  on public.program_exercises (updated_at);

create index if not exists program_exercises_deleted_at_idx
  on public.program_exercises (deleted_at)
  where deleted_at is not null;

-- Invariant P2.3 : un exercice du catalogue n'apparaît qu'une fois par séance
-- active. Index partiel : une ligne supprimée logiquement (deleted_at) ne bloque
-- pas un ré-ajout ultérieur sous forme de nouvelle ligne active.
create unique index if not exists program_exercises_session_exercise_active_unique
  on public.program_exercises (session_id, exercise_id)
  where deleted_at is null;

create index if not exists workout_logs_user_id_idx
  on public.workout_logs (user_id);

create index if not exists workout_logs_user_updated_at_idx
  on public.workout_logs (user_id, updated_at);

create index if not exists workout_logs_user_finished_at_idx
  on public.workout_logs (user_id, finished_at desc);

create index if not exists workout_logs_deleted_at_idx
  on public.workout_logs (deleted_at)
  where deleted_at is not null;

-- consents : l'index unique consents_user_type_version_key (user_id, …) couvre
-- déjà les recherches par user_id.

-- -----------------------------------------------------------------------------
-- 9. RLS — activation et politiques strictes par utilisateur
-- -----------------------------------------------------------------------------
-- anon n'a ni grant ni policy. authenticated n'accède qu'à ses lignes
-- (auth.uid() = user_id, ou helper via jointure pour les tables enfants).
-- service_role contourne RLS (bypassrls Supabase) et garde tous les droits.
-- Les tombstones restent visibles de leur propriétaire (nécessaire au pull).
alter table public.profiles enable row level security;
alter table public.user_settings enable row level security;
alter table public.programs enable row level security;
alter table public.program_sessions enable row level security;
alter table public.program_exercises enable row level security;
alter table public.workout_logs enable row level security;
alter table public.consents enable row level security;

-- profiles : lecture, création et mise à jour de son propre profil ; pas de
-- DELETE authenticated (la suppression passe par auth.users, service_role).
drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles
  for select to authenticated
  using ((select auth.uid()) = id);

drop policy if exists profiles_insert_own on public.profiles;
create policy profiles_insert_own on public.profiles
  for insert to authenticated
  with check ((select auth.uid()) = id);

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- user_settings
drop policy if exists user_settings_select_own on public.user_settings;
create policy user_settings_select_own on public.user_settings
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists user_settings_insert_own on public.user_settings;
create policy user_settings_insert_own on public.user_settings
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists user_settings_update_own on public.user_settings;
create policy user_settings_update_own on public.user_settings
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists user_settings_delete_own on public.user_settings;
create policy user_settings_delete_own on public.user_settings
  for delete to authenticated
  using ((select auth.uid()) = user_id);

-- programs
drop policy if exists programs_select_own on public.programs;
create policy programs_select_own on public.programs
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists programs_insert_own on public.programs;
create policy programs_insert_own on public.programs
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists programs_update_own on public.programs;
create policy programs_update_own on public.programs
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists programs_delete_own on public.programs;
create policy programs_delete_own on public.programs
  for delete to authenticated
  using ((select auth.uid()) = user_id);

-- program_sessions (accès via le programme parent)
drop policy if exists program_sessions_select_own on public.program_sessions;
create policy program_sessions_select_own on public.program_sessions
  for select to authenticated
  using (public.soma_owns_program(program_id));

drop policy if exists program_sessions_insert_own on public.program_sessions;
create policy program_sessions_insert_own on public.program_sessions
  for insert to authenticated
  with check (public.soma_owns_program(program_id));

drop policy if exists program_sessions_update_own on public.program_sessions;
create policy program_sessions_update_own on public.program_sessions
  for update to authenticated
  using (public.soma_owns_program(program_id))
  with check (public.soma_owns_program(program_id));

drop policy if exists program_sessions_delete_own on public.program_sessions;
create policy program_sessions_delete_own on public.program_sessions
  for delete to authenticated
  using (public.soma_owns_program(program_id));

-- program_exercises (accès via la séance parente puis le programme)
drop policy if exists program_exercises_select_own on public.program_exercises;
create policy program_exercises_select_own on public.program_exercises
  for select to authenticated
  using (public.soma_owns_session(session_id));

drop policy if exists program_exercises_insert_own on public.program_exercises;
create policy program_exercises_insert_own on public.program_exercises
  for insert to authenticated
  with check (public.soma_owns_session(session_id));

drop policy if exists program_exercises_update_own on public.program_exercises;
create policy program_exercises_update_own on public.program_exercises
  for update to authenticated
  using (public.soma_owns_session(session_id))
  with check (public.soma_owns_session(session_id));

drop policy if exists program_exercises_delete_own on public.program_exercises;
create policy program_exercises_delete_own on public.program_exercises
  for delete to authenticated
  using (public.soma_owns_session(session_id));

-- workout_logs
drop policy if exists workout_logs_select_own on public.workout_logs;
create policy workout_logs_select_own on public.workout_logs
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists workout_logs_insert_own on public.workout_logs;
create policy workout_logs_insert_own on public.workout_logs
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists workout_logs_update_own on public.workout_logs;
create policy workout_logs_update_own on public.workout_logs
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists workout_logs_delete_own on public.workout_logs;
create policy workout_logs_delete_own on public.workout_logs
  for delete to authenticated
  using ((select auth.uid()) = user_id);

-- consents : append-only (SELECT + INSERT uniquement pour authenticated) ;
-- pas d'UPDATE/DELETE authenticated, la suppression RGPD passe par la cascade
-- auth.users (service_role / Edge Function de suppression de compte, P1.3).
drop policy if exists consents_select_own on public.consents;
create policy consents_select_own on public.consents
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists consents_insert_own on public.consents;
create policy consents_insert_own on public.consents
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

-- -----------------------------------------------------------------------------
-- 10. Privilèges tables (cohérents avec les policies ; anon : rien)
-- -----------------------------------------------------------------------------
revoke all on table public.profiles from public, anon, authenticated;
revoke all on table public.user_settings from public, anon, authenticated;
revoke all on table public.programs from public, anon, authenticated;
revoke all on table public.program_sessions from public, anon, authenticated;
revoke all on table public.program_exercises from public, anon, authenticated;
revoke all on table public.workout_logs from public, anon, authenticated;
revoke all on table public.consents from public, anon, authenticated;

grant select, insert, update on table public.profiles to authenticated;
grant select, insert, update, delete on table public.user_settings to authenticated;
grant select, insert, update, delete on table public.programs to authenticated;
grant select, insert, update, delete on table public.program_sessions to authenticated;
grant select, insert, update, delete on table public.program_exercises to authenticated;
grant select, insert, update, delete on table public.workout_logs to authenticated;
grant select, insert on table public.consents to authenticated;

grant all on table public.profiles to service_role;
grant all on table public.user_settings to service_role;
grant all on table public.programs to service_role;
grant all on table public.program_sessions to service_role;
grant all on table public.program_exercises to service_role;
grant all on table public.workout_logs to service_role;
grant all on table public.consents to service_role;

-- -----------------------------------------------------------------------------
-- 11. Rechargement du cache de schéma PostgREST et validation de transaction
-- -----------------------------------------------------------------------------
notify pgrst, 'reload schema';

commit;
