-- =============================================================================
-- Soma — lot P5 — correctifs de revue (quota, purge globale, durcissement)
-- Fichier : supabase/migrations/20261226000012_p5_fixes.sql
-- Date    : 2026-12-26
--
-- CIBLE : projet Supabase DÉDIÉ à Soma oxxdlmnhbnbvdblyafxx. NE JAMAIS
--         appliquer au projet CinéLyon nnudgmytwfmxsdwectzf.
--         La migration 0011 (`20261226000011_p5_ai_coach.sql`) est DÉJÀ
--         APPLIQUÉE et n'est pas modifiée. Cette migration 0012 est PRÉPARÉE et
--         PAS ENCORE APPLIQUÉE : le coordinateur la poussera via
--         `npx supabase@latest db push --remote="$DATABASE_URL" --yes`.
--
-- Contexte (revue P5) :
--   1. BLOQUANT — `soma_ai_refund_quota()` (0011) était exécutable par
--      `authenticated` et décrémentait le compteur sans preuve d'échec : un
--      client pouvait la boucler pour contourner le quota de 20 messages/jour.
--      0012 supprime l'ancienne surcharge sans argument et la remplace par
--      `soma_ai_refund_quota(p_user_id uuid)` (`security definer`,
--      `search_path = ''`), EXECUTE réservé à `service_role` : seule l'Edge
--      Function (service_role, après vérification JWT + échec fournisseur)
--      peut rembourser le quota du compte `p_user_id`.
--   2. MAJEUR — purge des compteurs de quota limitée au compte/l'IP appelant :
--      un compte ou une IP inactive conservait ses lignes indéfiniment alors
--      que la politique annonce « au plus 30 jours glissants ». Les RPC
--      `soma_ai_consume_quota` et `soma_ai_consume_ip_quota` purgent désormais
--      GLOBALEMENT les lignes `usage_date < v_day - 30` (les index
--      `ai_usage_usage_date_idx` et `ai_ip_usage_usage_date_idx` existent).
--      `delete_own_account()` continue de supprimer `ai_usage` du compte ;
--      `ai_ip_usage` (empreinte HMAC, non liée au compte) est purgée par la
--      rétention globale de 30 jours.
--   3. Rappel des sûretés conservées : mêmes signatures pour
--      `soma_ai_consume_quota(integer)` et `soma_ai_consume_ip_quota(text,
--      integer)`, mêmes privilèges (`anon`/`authenticated` : consume_quota
--      uniquement ; IP et refund : `service_role` uniquement), `search_path = ''`.
--
-- Idempotence : `drop function if exists`, `create or replace function`,
-- `comment on`, `revoke`/`grant`, `notify pgrst` rejouables.
-- Transactionnelle : begin; … commit;.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Quota par compte : purge globale des lignes > 30 jours
-- -----------------------------------------------------------------------------
create or replace function public.soma_ai_consume_quota(p_limit integer default 20)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_limit integer := coalesce(p_limit, 20);
  v_now timestamptz := clock_timestamp();
  v_day date := (v_now at time zone 'UTC')::date;
  v_used integer;
  v_allowed boolean;
begin
  if v_user is null then
    raise exception 'Authentification requise pour utiliser le coach IA'
      using errcode = 'insufficient_privilege';
  end if;

  if v_limit < 1 or v_limit > 100 then
    raise exception 'Plafond de quota invalide (1 à 100 attendus)'
      using errcode = '22023';
  end if;

  -- Rétention globale : toutes les lignes de quota de plus de 30 jours sont
  -- purgées, y compris pour les comptes inactifs (index sur usage_date).
  delete from public.ai_usage
   where usage_date < v_day - 30;

  insert into public.ai_usage (user_id, usage_date, message_count, updated_at)
  values (v_user, v_day, 1, v_now)
  on conflict (user_id, usage_date) do update
    set message_count = public.ai_usage.message_count + 1,
        updated_at = v_now
    where public.ai_usage.message_count < v_limit
  returning public.ai_usage.message_count into v_used;

  if v_used is null then
    select u.message_count
      into v_used
      from public.ai_usage u
     where u.user_id = v_user
       and u.usage_date = v_day;
    v_allowed := false;
  else
    v_allowed := true;
  end if;

  return jsonb_build_object(
    'allowed', v_allowed,
    'used', coalesce(v_used, v_limit),
    'limit', v_limit,
    'remaining', greatest(v_limit - coalesce(v_used, v_limit), 0),
    'date', v_day,
    'reset_at', ((v_day + 1)::timestamp at time zone 'UTC')
  );
end;
$$;

comment on function public.soma_ai_consume_quota(integer) is
  'RPC authentifiée : consomme atomiquement 1 message du quota journalier (UTC) du compte auth.uid() si le plafond (défaut 20, bornes 1–100) n''est pas atteint ; retourne allowed, used, limit, remaining, date et reset_at. Purge globalement les compteurs de plus de 30 jours (0012).';

revoke all on function public.soma_ai_consume_quota(integer) from public, anon;
grant execute on function public.soma_ai_consume_quota(integer)
  to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. Remboursement de quota : service_role uniquement, avec identifiant compte
-- -----------------------------------------------------------------------------
-- Supprime l'ancienne surcharge 0011 appelable par authenticated (bypass quota).
drop function if exists public.soma_ai_refund_quota();

create or replace function public.soma_ai_refund_quota(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_day date := (v_now at time zone 'UTC')::date;
  v_used integer;
begin
  if p_user_id is null then
    raise exception 'Identifiant de compte requis pour rembourser le quota'
      using errcode = '22023';
  end if;

  update public.ai_usage u
     set message_count = greatest(u.message_count - 1, 0),
         updated_at = v_now
   where u.user_id = p_user_id
     and u.usage_date = v_day
     and u.message_count > 0
  returning u.message_count into v_used;

  return jsonb_build_object(
    'used', coalesce(v_used, (
      select u.message_count
        from public.ai_usage u
       where u.user_id = p_user_id
         and u.usage_date = v_day
    ), 0),
    'date', v_day
  );
end;
$$;

comment on function public.soma_ai_refund_quota(uuid) is
  'RPC réservée à service_role (Edge Function ai-coach après échec de tous les fournisseurs) : rembourse 1 message du quota journalier (UTC) du compte p_user_id, jamais sous zéro. Aucun EXECUTE pour authenticated/anon (0012).';

revoke all on function public.soma_ai_refund_quota(uuid) from public, anon, authenticated;
grant execute on function public.soma_ai_refund_quota(uuid) to service_role;

-- -----------------------------------------------------------------------------
-- 3. Quota par IP : purge globale des lignes > 30 jours
-- -----------------------------------------------------------------------------
create or replace function public.soma_ai_consume_ip_quota(
  p_ip_hash text,
  p_limit integer default 60
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hash text := lower(btrim(coalesce(p_ip_hash, '')));
  v_limit integer := coalesce(p_limit, 60);
  v_now timestamptz := clock_timestamp();
  v_day date := (v_now at time zone 'UTC')::date;
  v_used integer;
  v_allowed boolean;
begin
  if v_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Empreinte IP invalide (SHA-256 hexadécimal 64 attendu)'
      using errcode = '22023';
  end if;

  if v_limit < 1 or v_limit > 1000 then
    raise exception 'Plafond de quota IP invalide (1 à 1000 attendus)'
      using errcode = '22023';
  end if;

  -- Rétention globale : toutes les empreintes de plus de 30 jours sont purgées,
  -- y compris pour les IP inactives (index sur usage_date).
  delete from public.ai_ip_usage
   where usage_date < v_day - 30;

  insert into public.ai_ip_usage (ip_hash, usage_date, request_count, updated_at)
  values (v_hash, v_day, 1, v_now)
  on conflict (ip_hash, usage_date) do update
    set request_count = public.ai_ip_usage.request_count + 1,
        updated_at = v_now
    where public.ai_ip_usage.request_count < v_limit
  returning public.ai_ip_usage.request_count into v_used;

  if v_used is null then
    select i.request_count
      into v_used
      from public.ai_ip_usage i
     where i.ip_hash = v_hash
       and i.usage_date = v_day;
    v_allowed := false;
  else
    v_allowed := true;
  end if;

  return jsonb_build_object(
    'allowed', v_allowed,
    'used', coalesce(v_used, v_limit),
    'limit', v_limit,
    'date', v_day
  );
end;
$$;

comment on function public.soma_ai_consume_ip_quota(text, integer) is
  'RPC réservée à service_role : consomme atomiquement 1 requête du quota journalier (UTC) par empreinte HMAC-SHA256 d''IP (hex 64, défaut 60, bornes 1–1000) ; retourne allowed, used, limit, date. Purge globalement les compteurs de plus de 30 jours (0012).';

revoke all on function public.soma_ai_consume_ip_quota(text, integer) from public, anon, authenticated;
grant execute on function public.soma_ai_consume_ip_quota(text, integer) to service_role;

-- -----------------------------------------------------------------------------
-- 4. Rechargement du cache de schéma PostgREST
-- -----------------------------------------------------------------------------
notify pgrst, 'reload schema';

commit;
