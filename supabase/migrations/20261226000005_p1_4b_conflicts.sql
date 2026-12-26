-- =============================================================================
-- Soma — lot P1.4b — Conflits optimistes, tombstones et purge
-- Fichier : supabase/migrations/20261226000005_p1_4b_conflicts.sql
-- Date    : 2026-12-26
--
-- CIBLE : projet Supabase DÉDIÉ à Soma oxxdlmnhbnbvdblyafxx. NE JAMAIS
--         appliquer au projet CinéLyon nnudgmytwfmxsdwectzf.
--         Cette migration est PRÉPARÉE par P1.4b et PAS ENCORE APPLIQUÉE :
--         elle sera poussée par le coordinateur via
--         `npx supabase@latest db push --remote="$DATABASE_URL" --yes`
--         (voir supabase/README.md).
--
-- Contenu :
--   1. RPC `public.soma_purge_tombstones(p_retention_days integer default 30)`
--      (security definer, search_path = '') : suppression physique, pour
--      l'utilisateur authentifié courant uniquement, des lignes supprimées
--      logiquement (`deleted_at < clock_timestamp() - p_retention_days jours`)
--      dans l'ordre enfants → parents : `program_exercises`, `program_sessions`,
--      `programs` (cascade sur les enfants restants), `workout_logs`. Retourne
--      le nombre de lignes supprimées explicitement. Rétention bornée 1–3650
--      jours (défaut 30, aligné sur TOMBSTONE_RETENTION_DAYS côté mobile).
--   2. Les écritures conditionnelles (CAS sur `revision`) utilisent PostgREST
--      (`update … where id = ? and revision = ?` + `select` pour vérifier les
--      lignes affectées) : aucun trigger ni RPC supplémentaire n'est nécessaire.
--      Les index uniques partiels et les triggers `bump_revision` /
--      `set_updated_at` existants (migrations 0001–0004) restent la référence.
--
-- Idempotence : `create or replace function`, `comment on function`,
-- `revoke`/`grant` rejouables. Transactionnelle : begin; … commit;.
-- =============================================================================

begin;

create or replace function public.soma_purge_tombstones(
  p_retention_days integer default 30
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_cutoff timestamptz;
  v_count integer;
  v_deleted integer := 0;
begin
  if v_user is null then
    raise exception 'Authentification requise pour purger les tombstones'
      using errcode = 'insufficient_privilege';
  end if;

  if p_retention_days is null or p_retention_days < 1 or p_retention_days > 3650 then
    raise exception 'Rétention invalide (jours attendus entre 1 et 3650)'
      using errcode = '22023';
  end if;

  v_cutoff := clock_timestamp() - make_interval(days => p_retention_days);

  -- Exercices supprimés logiquement dont la séance/programme appartient à l'appelant.
  delete from public.program_exercises e
   using public.program_sessions s, public.programs p
   where e.session_id = s.id
     and s.program_id = p.id
     and p.user_id = v_user
     and e.deleted_at is not null
     and e.deleted_at < v_cutoff;
  get diagnostics v_count = row_count;
  v_deleted := v_deleted + v_count;

  -- Séances supprimées logiquement d'un programme de l'appelant.
  delete from public.program_sessions s
   using public.programs p
   where s.program_id = p.id
     and p.user_id = v_user
     and s.deleted_at is not null
     and s.deleted_at < v_cutoff;
  get diagnostics v_count = row_count;
  v_deleted := v_deleted + v_count;

  -- Programmes supprimés logiquement de l'appelant (cascade sur leurs enfants restants).
  delete from public.programs p
   where p.user_id = v_user
     and p.deleted_at is not null
     and p.deleted_at < v_cutoff;
  get diagnostics v_count = row_count;
  v_deleted := v_deleted + v_count;

  -- Historique supprimé logiquement de l'appelant.
  delete from public.workout_logs l
   where l.user_id = v_user
     and l.deleted_at is not null
     and l.deleted_at < v_cutoff;
  get diagnostics v_count = row_count;
  v_deleted := v_deleted + v_count;

  return v_deleted;
end;
$$;

comment on function public.soma_purge_tombstones(integer) is
  'RPC authentifiée : suppression physique des tombstones (deleted_at < now() - p_retention_days jours, défaut 30) des programmes/séances/exercices/logs de l''utilisateur courant ; retourne le nombre de lignes supprimées.';

revoke all on function public.soma_purge_tombstones(integer) from public, anon;
grant execute on function public.soma_purge_tombstones(integer) to authenticated, service_role;

notify pgrst, 'reload schema';

commit;
