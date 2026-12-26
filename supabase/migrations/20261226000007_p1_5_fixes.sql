-- =============================================================================
-- Soma — lot P1.5 — correctifs consentements multi-versions
-- Fichier : supabase/migrations/20261226000007_p1_5_fixes.sql
-- Date    : 2026-12-26
--
-- CIBLE : projet Supabase DÉDIÉ à Soma oxxdlmnhbnbvdblyafxx. NE JAMAIS
--         appliquer au projet CinéLyon nnudgmytwfmxsdwectzf.
--         Cette migration est PRÉPARÉE par le correctif de revue P1.5 et PAS
--         ENCORE APPLIQUÉE : elle sera poussée par le coordinateur via
--         `npx supabase@latest db push --remote="$DATABASE_URL" --yes`
--         (voir supabase/README.md).
--
-- Contexte : les migrations 0001 à 0006 sont déjà appliquées (dont
-- `consents.revoked_at` et les RPC `soma_accept_consent` /
-- `soma_revoke_consent`). Ce fichier ne modifie pas 0006 ; il remplace les
-- fonctions pour corriger la portée multi-versions :
--   1. `public.soma_accept_consent(p_type, p_version, p_document_url)` :
--      lors de l'acceptation d'une version, révoque d'abord toutes les versions
--      antérieures encore actives du même type pour l'utilisateur courant
--      (`revoked_at = clock_timestamp()`), puis upsert la version acceptée
--      (`granted_at = clock_timestamp()`, `revoked_at = null`). Un refus d'une
--      nouvelle version ne laisse donc aucune ancienne version active.
--   2. `public.soma_revoke_consent(p_type, p_version default null)` : inchangée
--      fonctionnellement (p_version NULL révoque toutes les versions actives du
--      type) ; redéclarée pour documenter explicitement la portée multi-versions
--      et figer la signature `p_version text default null`.
-- Les policies et privilèges directs de `consents` restent inchangés
-- (append-only : SELECT + INSERT pour `authenticated`).
--
-- Idempotence : `create or replace function`, `comment on`, `revoke`/`grant`
-- rejouables. Transactionnelle : begin; … commit;.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Acceptation / ré-accord : révoque les versions antérieures du même type
-- -----------------------------------------------------------------------------
create or replace function public.soma_accept_consent(
  p_type text,
  p_version text,
  p_document_url text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_type text := btrim(coalesce(p_type, ''));
  v_version text := btrim(coalesce(p_version, ''));
  v_url text := nullif(btrim(coalesce(p_document_url, '')), '');
  v_now timestamptz := clock_timestamp();
begin
  if v_user is null then
    raise exception 'Authentification requise pour enregistrer un consentement'
      using errcode = 'insufficient_privilege';
  end if;

  if char_length(v_type) < 1 or char_length(v_type) > 64 then
    raise exception 'Type de consentement invalide (1 à 64 caractères attendus)'
      using errcode = '22023';
  end if;

  if char_length(v_version) < 1 or char_length(v_version) > 32 then
    raise exception 'Version de consentement invalide (1 à 32 caractères attendus)'
      using errcode = '22023';
  end if;

  if v_url is not null and (char_length(v_url) > 2048 or v_url !~ '^https?://') then
    raise exception 'URL du document de consentement invalide'
      using errcode = '22023';
  end if;

  -- Toute nouvelle version acceptée rend caduques les versions précédentes
  -- encore actives du même type (preuve conservée avec revoked_at).
  update public.consents c
     set revoked_at = v_now
   where c.user_id = v_user
     and c.type = v_type
     and c.version <> v_version
     and c.revoked_at is null;

  insert into public.consents (user_id, type, version, granted_at, revoked_at, document_url)
  values (v_user, v_type, v_version, v_now, null, v_url)
  on conflict (user_id, type, version) do update
    set granted_at = excluded.granted_at,
        revoked_at = null,
        document_url = excluded.document_url;
end;
$$;

comment on function public.soma_accept_consent(text, text, text) is
  'RPC authentifiée : révoque les versions antérieures actives du même type puis enregistre/réactive (type, version) pour l''utilisateur courant.';

revoke all on function public.soma_accept_consent(text, text, text) from public, anon;
grant execute on function public.soma_accept_consent(text, text, text) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. Retrait : p_version NULL révoque toutes les versions actives du type
-- -----------------------------------------------------------------------------
create or replace function public.soma_revoke_consent(
  p_type text,
  p_version text default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_type text := btrim(coalesce(p_type, ''));
  v_version text := nullif(btrim(coalesce(p_version, '')), '');
  v_count integer;
  v_now timestamptz := clock_timestamp();
begin
  if v_user is null then
    raise exception 'Authentification requise pour retirer un consentement'
      using errcode = 'insufficient_privilege';
  end if;

  if char_length(v_type) < 1 or char_length(v_type) > 64 then
    raise exception 'Type de consentement invalide (1 à 64 caractères attendus)'
      using errcode = '22023';
  end if;

  if v_version is not null and char_length(v_version) > 32 then
    raise exception 'Version de consentement invalide (1 à 32 caractères attendus)'
      using errcode = '22023';
  end if;

  update public.consents c
     set revoked_at = v_now
   where c.user_id = v_user
     and c.type = v_type
     and (v_version is null or c.version = v_version)
     and c.revoked_at is null;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

comment on function public.soma_revoke_consent(text, text) is
  'RPC authentifiée : horodate le retrait (revoked_at) de toutes les versions actives du type pour l''utilisateur courant (ou d''une version précise si p_version est fournie) ; retourne le nombre de lignes mises à jour.';

revoke all on function public.soma_revoke_consent(text, text) from public, anon;
grant execute on function public.soma_revoke_consent(text, text) to authenticated, service_role;

notify pgrst, 'reload schema';

commit;
