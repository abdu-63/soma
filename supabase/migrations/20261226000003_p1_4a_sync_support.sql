-- =============================================================================
-- Soma — lot P1.4a — Support de synchronisation continue offline-first
-- Fichier : supabase/migrations/20261226000003_p1_4a_sync_support.sql
-- Date    : 2026-12-26
--
-- CIBLE : projet Supabase DÉDIÉ à Soma oxxdlmnhbnbvdblyafxx. NE JAMAIS
--         appliquer au projet CinéLyon nnudgmytwfmxsdwectzf.
--         Cette migration est PRÉPARÉE par P1.4a et PAS ENCORE APPLIQUÉE :
--         elle sera poussée par le coordinateur via
--         `npx supabase@latest db push --remote="$DATABASE_URL" --yes`
--         (voir supabase/README.md).
--
-- Contenu :
--   1. Colonnes `client_key` sur `program_sessions` et `program_exercises`
--      (clé locale d'origine des enfants, pour l'idempotence des upserts et des
--      pulls d'un agrégat programme) + contraintes de format (NULL ou trim 1–64).
--   2. Index uniques partiels par parent sur `(parent_id, btrim(client_key))`
--      limités aux lignes actives (`deleted_at IS NULL`) : les ids locaux de
--      séances/exercices (`session-1`, `ex-1`) ne sont uniques que dans leur
--      parent, pas globalement.
--   3. Rattrapage des `client_key` NULL restantes sur `programs` et
--      `workout_logs` (`client_key = id::text`) pour que toute ligne serveur
--      possède une clé locale stable côté pull (les lignes P1.3 ont déjà une
--      client_key ; les lignes créées directement côté serveur n'en ont pas).
--   4. Triggers de propagation `updated_at` : toute modification d'une séance
--      (insert/update, y compris tombstone) remonte `updated_at` du programme
--      parent ; toute modification d'un exercice remonte celle de sa séance,
--      donc du programme. Le pull incrémental par `updated_at` de `programs`
--      voit ainsi toujours les changements d'enfants.
--   5. RPC `public.soma_sync_server_time()` : horodatage serveur pour le
--      curseur `lastPulledAt` du moteur P1.4a (évite de dépendre de l'horloge
--      cliente).
--
-- Idempotence : toutes les instructions sont rejouables (add column if not
-- exists, drop/create function or trigger, create index if not exists,
-- create or replace function, revoke/grant). Transactionnelle : begin; … commit;.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Colonnes client_key sur les enfants de programme
-- -----------------------------------------------------------------------------
alter table public.program_sessions
  add column if not exists client_key text;

alter table public.program_exercises
  add column if not exists client_key text;

comment on column public.program_sessions.client_key is
  'Clé locale d''origine de la séance (CustomProgramSession.id, ex. « session-1 »), unique par programme sur les lignes actives ; NULL pour une ligne importée avant P1.4a ou créée sans clé locale.';
comment on column public.program_exercises.client_key is
  'Clé locale d''origine de la ligne d''exercice (CustomProgramExercise.id, ex. « ex-1 »), unique par séance sur les lignes actives ; NULL pour une ligne importée avant P1.4a ou créée sans clé locale.';

do $$
begin
  if not exists (
    select 1
    from pg_catalog.pg_constraint
    where conname = 'program_sessions_client_key_check'
      and conrelid = 'public.program_sessions'::regclass
  ) then
    alter table public.program_sessions
      add constraint program_sessions_client_key_check check (
        client_key is null
        or char_length(btrim(client_key)) between 1 and 64
      );
  end if;

  if not exists (
    select 1
    from pg_catalog.pg_constraint
    where conname = 'program_exercises_client_key_check'
      and conrelid = 'public.program_exercises'::regclass
  ) then
    alter table public.program_exercises
      add constraint program_exercises_client_key_check check (
        client_key is null
        or char_length(btrim(client_key)) between 1 and 64
      );
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. Index uniques partiels par parent (lignes actives uniquement)
-- -----------------------------------------------------------------------------
-- Un tombstone ou une ligne sans client_key n'entre pas en conflit ; les ids
-- locaux ne sont uniques que dans leur parent (programme ou séance).
create unique index if not exists program_sessions_program_client_key_active_unique
  on public.program_sessions (program_id, btrim(client_key))
  where client_key is not null
    and deleted_at is null;

create unique index if not exists program_exercises_session_client_key_active_unique
  on public.program_exercises (session_id, btrim(client_key))
  where client_key is not null
    and deleted_at is null;

-- -----------------------------------------------------------------------------
-- 3. Rattrapage des client_key NULL (programmes et logs)
-- -----------------------------------------------------------------------------
-- Les triggers updated_at/revision des tables concernées s'appliquent sur ces
-- UPDATE de maintenance (aucune ligne si toutes les client_key sont déjà
-- renseignées ou si la migration est rejouée).
update public.programs
   set client_key = id::text
 where client_key is null;

update public.workout_logs
   set client_key = id::text
 where client_key is null;

comment on column public.programs.client_key is
  'Clé locale d''origine du programme (CustomProgram.id, ex. « prog-… ») ou uuid serveur à défaut ; normalisée par btrim côté app et indexée sur btrim(client_key).';
comment on column public.workout_logs.client_key is
  'Clé locale d''origine du log (WorkoutLog.id, ex. « s<horodatage> ») ou uuid serveur à défaut ; normalisée par btrim côté app et indexée sur btrim(client_key).';

-- -----------------------------------------------------------------------------
-- 4. Propagation updated_at des enfants vers le parent
-- -----------------------------------------------------------------------------
-- Le pull incrémental P1.4a filtre `programs.updated_at > lastPulledAt` et
-- reconstruit l'agrégat (séances + exercices) depuis la ligne programme. Ces
-- triggers garantissent qu'un changement d'enfant (création, renommage,
-- réordonnancement, tombstone) touche aussi `updated_at` du programme parent.
create or replace function public.soma_touch_program_from_session()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if old.program_id is distinct from new.program_id then
      update public.programs
         set updated_at = now()
       where id = old.program_id;
    end if;
  end if;

  update public.programs
     set updated_at = now()
   where id = new.program_id;

  return new;
end;
$$;

comment on function public.soma_touch_program_from_session() is
  'Trigger AFTER INSERT OR UPDATE sur program_sessions : remonte updated_at du programme parent (et incrémente sa revision).';

revoke all on function public.soma_touch_program_from_session() from public, anon, authenticated;
grant execute on function public.soma_touch_program_from_session() to service_role;

create or replace function public.soma_touch_session_from_exercise()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if old.session_id is distinct from new.session_id then
      update public.program_sessions
         set updated_at = now()
       where id = old.session_id;
    end if;
  end if;

  update public.program_sessions
     set updated_at = now()
   where id = new.session_id;

  return new;
end;
$$;

comment on function public.soma_touch_session_from_exercise() is
  'Trigger AFTER INSERT OR UPDATE sur program_exercises : remonte updated_at de la séance parente (qui remonte elle-même celle du programme).';

revoke all on function public.soma_touch_session_from_exercise() from public, anon, authenticated;
grant execute on function public.soma_touch_session_from_exercise() to service_role;

drop trigger if exists trg_program_sessions_touch_program on public.program_sessions;
create trigger trg_program_sessions_touch_program
  after insert or update on public.program_sessions
  for each row execute function public.soma_touch_program_from_session();

drop trigger if exists trg_program_exercises_touch_session on public.program_exercises;
create trigger trg_program_exercises_touch_session
  after insert or update on public.program_exercises
  for each row execute function public.soma_touch_session_from_exercise();

-- -----------------------------------------------------------------------------
-- 5. Horodatage serveur pour le curseur de pull
-- -----------------------------------------------------------------------------
create or replace function public.soma_sync_server_time()
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select now();
$$;

comment on function public.soma_sync_server_time() is
  'RPC lecture seule : retourne l''horodatage serveur (now()) pour positionner lastPulledAt lors du pull P1.4a.';

revoke all on function public.soma_sync_server_time() from public, anon;
grant execute on function public.soma_sync_server_time() to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 6. Rechargement du cache de schéma PostgREST et validation de transaction
-- -----------------------------------------------------------------------------
notify pgrst, 'reload schema';

commit;
