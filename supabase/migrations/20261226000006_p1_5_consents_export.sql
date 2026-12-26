-- =============================================================================
-- Soma — lot P1.5 — Consentements (retrait / ré-accord) et preuve serveur
-- Fichier : supabase/migrations/20261226000006_p1_5_consents_export.sql
-- Date    : 2026-12-26
--
-- CIBLE : projet Supabase DÉDIÉ à Soma oxxdlmnhbnbvdblyafxx. NE JAMAIS
--         appliquer au projet CinéLyon nnudgmytwfmxsdwectzf.
--         Cette migration est PRÉPARÉE par P1.5 et PAS ENCORE APPLIQUÉE :
--         elle sera poussée par le coordinateur via
--         `npx supabase@latest db push --remote="$DATABASE_URL" --yes`
--         (voir supabase/README.md).
--
-- Contenu :
--   1. Colonne `consents.revoked_at timestamptz` (nullable) : horodate le retrait
--      d'un consentement sans supprimer la preuve d'accord initiale. La table
--      reste append-only pour `authenticated` (aucun UPDATE/DELETE direct).
--   2. RPC `public.soma_accept_consent(p_type text, p_version text,
--      p_document_url text default null)` (security definer, search_path = '') :
--      enregistre l'accord de l'utilisateur courant (`auth.uid()`) dans
--      `public.consents`. Idempotente : sur conflit `(user_id, type, version)`,
--      met à jour `granted_at` et remet `revoked_at = null` (ré-accord après
--      retrait), sans jamais toucher aux lignes d'un autre compte.
--   3. RPC `public.soma_revoke_consent(p_type text, p_version text default null)`
--      (security definer, search_path = '') : pose `revoked_at = clock_timestamp()`
--      sur les lignes actives de l'utilisateur courant pour le type (et la
--      version si fournie), retourne le nombre de lignes mises à jour.
--   Les lectures/écritures directes restent régies par la RLS P1.1 (SELECT +
--   INSERT de ses propres lignes) ; l'export RGPD lit `consents` via PostgREST
--   (select *) et tolère l'absence de `revoked_at` avant application.
--
-- Idempotence : `add column if not exists`, `create or replace function`,
-- `comment on`, `revoke`/`grant` rejouables. Transactionnelle : begin; … commit;.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Colonne de retrait sur consents
-- -----------------------------------------------------------------------------
alter table public.consents
  add column if not exists revoked_at timestamptz;

comment on column public.consents.revoked_at is
  'Date et heure du retrait du consentement (heure serveur) ; NULL si le consentement est actif.';

-- -----------------------------------------------------------------------------
-- 2. RPC d'accord / ré-accord (upsert contrôlé par auth.uid())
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

  insert into public.consents (user_id, type, version, granted_at, revoked_at, document_url)
  values (v_user, v_type, v_version, clock_timestamp(), null, v_url)
  on conflict (user_id, type, version) do update
    set granted_at = excluded.granted_at,
        revoked_at = null,
        document_url = excluded.document_url;
end;
$$;

comment on function public.soma_accept_consent(text, text, text) is
  'RPC authentifiée : enregistre l''accord de l''utilisateur courant pour (type, version), réactive un consentement retiré (revoked_at = null) et met à jour la date d''accord.';

revoke all on function public.soma_accept_consent(text, text, text) from public, anon;
grant execute on function public.soma_accept_consent(text, text, text) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 3. RPC de retrait de consentement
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
     set revoked_at = clock_timestamp()
   where c.user_id = v_user
     and c.type = v_type
     and (v_version is null or c.version = v_version)
     and c.revoked_at is null;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

comment on function public.soma_revoke_consent(text, text) is
  'RPC authentifiée : horodate le retrait (revoked_at) des consentements actifs de l''utilisateur courant pour un type et une version optionnelle ; retourne le nombre de lignes mises à jour.';

revoke all on function public.soma_revoke_consent(text, text) from public, anon;
grant execute on function public.soma_revoke_consent(text, text) to authenticated, service_role;

notify pgrst, 'reload schema';

commit;
