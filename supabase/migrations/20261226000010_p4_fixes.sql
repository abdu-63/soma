-- =============================================================================
-- Soma — lot P4 — correctifs de revue P4 (sécurité, consentement, purge)
-- Fichier : supabase/migrations/20261226000010_p4_fixes.sql
-- Date    : 2026-12-26
--
-- CIBLE : projet Supabase DÉDIÉ à Soma oxxdlmnhbnbvdblyafxx. NE JAMAIS
--         appliquer au projet CinéLyon nnudgmytwfmxsdwectzf.
--         La migration 0009 (`20261226000009_p4_shares.sql`, NON modifiée) est
--         DÉJÀ APPLIQUÉE. Cette migration 0010 est PRÉPARÉE et PAS ENCORE
--         APPLIQUÉE : elle sera poussée par le coordinateur via
--         `npx supabase@latest db push --remote="$DATABASE_URL" --yes`.
--
-- Contexte (revue P4) :
--   1. Grants directs trop larges sur `shares` : `authenticated` avait
--      INSERT/UPDATE/DELETE + policies d'écriture, permettant de contourner
--      `soma_create_share` (sans consentement, sans plafond, jeton faible,
--      expires NULL, dé-révocation). 0010 révoque INSERT/UPDATE/DELETE et
--      supprime les policies d'écriture directe ; seul SELECT reste accordé
--      (lister ses propres partages via `shares_select_own`). Toutes les
--      écritures passent par les RPC `security definer`.
--   2. `soma_create_share` est redéfinie pour durcir la validation du payload :
--      types JSON stricts (`jsonb_typeof` string/number/array/object), rejet
--      des clés inconnues, des doublons de nom de séance et d'exercice par
--      séance, plafond de 50 partages actifs par compte (SQLSTATE 54000,
--      message clair), consentement limité à la version courante de la
--      politique (`privacy_policy` / `v1-2026-12-26`, alignée sur
--      `PRIVACY_POLICY_VERSION` côté mobile — à faire évoluer dans une future
--      migration si la version de politique change). Les identifiants
--      d'exercice hors catalogue restent acceptés (bornés 1–64) : le client
--      les résout comme « Exercice retiré du catalogue ».
--   3. Retrait du consentement : `soma_revoke_consent` révoque aussi tous les
--      partages actifs de l'utilisateur (`shares.revoked_at`) lorsque le type
--      retiré est `privacy_policy` (cohérence avec la politique publiée).
--   4. Purge : nouvelle RPC `soma_purge_shares(p_retention_days integer
--      default 30)` qui supprime, pour `auth.uid()` uniquement, les partages
--      révoqués ou expirés depuis plus de N jours (1–3650). Appelée en
--      best-effort par le mobile au listage et à la création ; les liens
--      récents restent visibles dans la liste (états Actif/Révoqué/Expiré).
--   5. Absence de rate limiting : aucun mécanisme par IP/compte n'est
--      implémenté côté base en P4 ; mitigations documentées dans
--      `supabase/README.md` (jetons 128 bits non devinables, erreur générique,
--      plafond de 50 partages actifs, purge, RLS stricte, consentement requis,
--      aucune donnée personnelle dans le payload).
--
-- Idempotence : `revoke`/`grant`, `drop policy if exists`,
-- `create or replace function`, `comment on`, `notify pgrst` rejouables.
-- Transactionnelle : begin; … commit;.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Durcissement des accès directs à `shares` (écritures via RPC uniquement)
-- -----------------------------------------------------------------------------
revoke all on table public.shares from public, anon;
revoke insert, update, delete on table public.shares from authenticated;
grant select on table public.shares to authenticated;
grant all on table public.shares to service_role;

drop policy if exists shares_insert_own on public.shares;
drop policy if exists shares_update_own on public.shares;
drop policy if exists shares_delete_own on public.shares;

comment on table public.shares is
  'Partages de programme P4 : instantané figé (payload JSON) identifié par un hash SHA-256 de jeton. Lecture seule du propriétaire (RLS) ; créations/révocations uniquement via RPC security definer.';

-- -----------------------------------------------------------------------------
-- 2. RPC de création durcie : validation stricte + plafond 50 liens actifs
-- -----------------------------------------------------------------------------
create or replace function public.soma_create_share(
  p_payload jsonb,
  p_expires_at timestamptz default null,
  p_program_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_now timestamptz := clock_timestamp();
  v_expires_at timestamptz;
  v_program_key text := nullif(btrim(coalesce(p_program_key, '')), '');
  v_program_name text;
  v_sessions jsonb;
  v_session jsonb;
  v_session_name text;
  v_session_key text;
  v_seen_sessions text[] := '{}';
  v_exercises jsonb;
  v_exercise jsonb;
  v_exercise_id text;
  v_reps text;
  v_sets_text text;
  v_rest_text text;
  v_sets integer;
  v_rest integer;
  v_seen_exercises text[] := '{}';
  v_active_count integer;
  v_token text;
  v_token_hash text;
  v_share_id uuid;
begin
  if v_user is null then
    raise exception 'Authentification requise pour partager un programme'
      using errcode = 'insufficient_privilege';
  end if;

  -- Consentement actif obligatoire sur la version courante de la politique.
  -- Aligné sur PRIVACY_POLICY_TYPE / PRIVACY_POLICY_VERSION du mobile.
  if not exists (
    select 1
      from public.consents c
     where c.user_id = v_user
       and c.type = 'privacy_policy'
       and c.version = 'v1-2026-12-26'
       and c.revoked_at is null
  ) then
    raise exception 'Consentement requis pour partager un programme'
      using errcode = 'insufficient_privilege';
  end if;

  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'Programme invalide : objet JSON attendu'
      using errcode = '22023';
  end if;

  if octet_length(p_payload::text) > 32768 then
    raise exception 'Programme trop volumineux pour être partagé (32 Ko maximum)'
      using errcode = '22023';
  end if;

  if exists (
    select 1
      from jsonb_object_keys(p_payload) as k(key)
     where k.key not in ('version', 'programName', 'sessions')
  ) then
    raise exception 'Programme invalide : champ inattendu'
      using errcode = '22023';
  end if;

  if coalesce(jsonb_typeof(p_payload -> 'version'), '') <> 'number'
     or coalesce(p_payload ->> 'version', '') <> '1' then
    raise exception 'Version de partage non prise en charge'
      using errcode = '22023';
  end if;

  if jsonb_typeof(p_payload -> 'programName') is distinct from 'string' then
    raise exception 'Nom de programme invalide (chaîne de caractères attendue)'
      using errcode = '22023';
  end if;
  v_program_name := btrim(p_payload ->> 'programName');
  if char_length(v_program_name) < 1 or char_length(v_program_name) > 60 then
    raise exception 'Nom de programme invalide (1 à 60 caractères attendus)'
      using errcode = '22023';
  end if;

  v_sessions := p_payload -> 'sessions';
  if v_sessions is null or jsonb_typeof(v_sessions) <> 'array' then
    raise exception 'Séances invalides : tableau attendu'
      using errcode = '22023';
  end if;
  if jsonb_array_length(v_sessions) < 1 or jsonb_array_length(v_sessions) > 10 then
    raise exception 'Nombre de séances invalide (1 à 10 attendues)'
      using errcode = '22023';
  end if;

  for v_session in select value from jsonb_array_elements(v_sessions) loop
    if jsonb_typeof(v_session) <> 'object' then
      raise exception 'Séance invalide : objet JSON attendu'
        using errcode = '22023';
    end if;
    if exists (
      select 1
        from jsonb_object_keys(v_session) as k(key)
       where k.key not in ('name', 'exercises')
    ) then
      raise exception 'Séance invalide : champ inattendu'
        using errcode = '22023';
    end if;
    if jsonb_typeof(v_session -> 'name') is distinct from 'string' then
      raise exception 'Nom de séance invalide (chaîne de caractères attendue)'
        using errcode = '22023';
    end if;
    v_session_name := btrim(v_session ->> 'name');
    if char_length(v_session_name) < 1 or char_length(v_session_name) > 60 then
      raise exception 'Nom de séance invalide (1 à 60 caractères attendus)'
        using errcode = '22023';
    end if;
    v_session_key := lower(v_session_name);
    if v_session_key = any(v_seen_sessions) then
      raise exception 'Nom de séance dupliqué dans le programme'
        using errcode = '22023';
    end if;
    v_seen_sessions := array_append(v_seen_sessions, v_session_key);

    v_exercises := v_session -> 'exercises';
    if v_exercises is null or jsonb_typeof(v_exercises) <> 'array' then
      raise exception 'Exercices invalides : tableau attendu'
        using errcode = '22023';
    end if;
    if jsonb_array_length(v_exercises) > 15 then
      raise exception 'Nombre d''exercices invalide (15 maximum par séance)'
        using errcode = '22023';
    end if;

    v_seen_exercises := '{}';
    for v_exercise in select value from jsonb_array_elements(v_exercises) loop
      if jsonb_typeof(v_exercise) <> 'object' then
        raise exception 'Exercice invalide : objet JSON attendu'
          using errcode = '22023';
      end if;
      if exists (
        select 1
          from jsonb_object_keys(v_exercise) as k(key)
         where k.key not in ('exerciseId', 'sets', 'reps', 'rest')
      ) then
        raise exception 'Exercice invalide : champ inattendu'
          using errcode = '22023';
      end if;
      if jsonb_typeof(v_exercise -> 'exerciseId') is distinct from 'string' then
        raise exception 'Identifiant d''exercice invalide (chaîne attendue)'
          using errcode = '22023';
      end if;
      v_exercise_id := btrim(v_exercise ->> 'exerciseId');
      if char_length(v_exercise_id) < 1 or char_length(v_exercise_id) > 64 then
        raise exception 'Identifiant d''exercice invalide (1 à 64 attendus)'
          using errcode = '22023';
      end if;
      if v_exercise_id = any(v_seen_exercises) then
        raise exception 'Exercice dupliqué dans la séance'
          using errcode = '22023';
      end if;
      v_seen_exercises := array_append(v_seen_exercises, v_exercise_id);

      v_sets_text := v_exercise ->> 'sets';
      if jsonb_typeof(v_exercise -> 'sets') is distinct from 'number'
         or v_sets_text is null
         or v_sets_text !~ '^[0-9]{1,2}$' then
        raise exception 'Nombre de séries invalide (entier 1 à 10 attendu)'
          using errcode = '22023';
      end if;
      v_sets := v_sets_text::integer;
      if v_sets < 1 or v_sets > 10 then
        raise exception 'Nombre de séries invalide (entier 1 à 10 attendu)'
          using errcode = '22023';
      end if;

      if jsonb_typeof(v_exercise -> 'reps') is distinct from 'string' then
        raise exception 'Répétitions invalides (chaîne de caractères attendue)'
          using errcode = '22023';
      end if;
      v_reps := btrim(v_exercise ->> 'reps');
      if char_length(v_reps) < 1 or char_length(v_reps) > 30 then
        raise exception 'Répétitions invalides (1 à 30 caractères attendus)'
          using errcode = '22023';
      end if;

      v_rest_text := v_exercise ->> 'rest';
      if jsonb_typeof(v_exercise -> 'rest') is distinct from 'number'
         or v_rest_text is null
         or v_rest_text !~ '^[0-9]{1,3}$' then
        raise exception 'Repos invalide (entier 0 à 300 attendu)'
          using errcode = '22023';
      end if;
      v_rest := v_rest_text::integer;
      if v_rest < 0 or v_rest > 300 then
        raise exception 'Repos invalide (entier 0 à 300 attendu)'
          using errcode = '22023';
      end if;
    end loop;
  end loop;

  if v_program_key is not null and char_length(v_program_key) > 64 then
    raise exception 'Identifiant de programme invalide (64 caractères maximum)'
      using errcode = '22023';
  end if;

  if p_expires_at is null then
    v_expires_at := v_now + interval '90 days';
  else
    if p_expires_at <= v_now then
      raise exception 'Date d''expiration invalide (elle doit être future)'
        using errcode = '22023';
    end if;
    if p_expires_at > v_now + interval '365 days' then
      raise exception 'Date d''expiration invalide (365 jours maximum)'
        using errcode = '22023';
    end if;
    v_expires_at := p_expires_at;
  end if;

  -- Plafond anti-abus : 50 partages actifs (non révoqués et non expirés).
  select count(*)
    into v_active_count
    from public.shares s
   where s.owner_id = v_user
     and s.revoked_at is null
     and (s.expires_at is null or s.expires_at > v_now);
  if v_active_count >= 50 then
    raise exception 'Limite de 50 partages actifs atteinte : révoque un lien avant d''en créer un nouveau'
      using errcode = '54000';
  end if;

  -- Jeton : 128 bits aléatoires (pgcrypto), stocké uniquement haché en SHA-256.
  v_token := encode(extensions.gen_random_bytes(16), 'hex');
  v_token_hash := encode(extensions.digest(v_token, 'sha256'), 'hex');

  insert into public.shares (
    owner_id,
    token_hash,
    program_key,
    program_name,
    payload,
    created_at,
    expires_at
  )
  values (
    v_user,
    v_token_hash,
    v_program_key,
    v_program_name,
    p_payload,
    v_now,
    v_expires_at
  )
  returning id into v_share_id;

  return jsonb_build_object(
    'share_id', v_share_id,
    'token', v_token,
    'program_name', v_program_name,
    'program_key', v_program_key,
    'created_at', v_now,
    'expires_at', v_expires_at
  );
end;
$$;

comment on function public.soma_create_share(jsonb, timestamptz, text) is
  'RPC authentifiée (consentement actif sur la version courante requis, 50 partages actifs maximum) : valide strictement et fige un instantané de programme, stocke le hash SHA-256 d''un jeton aléatoire de 128 bits et retourne le jeton en clair une seule fois (expiration par défaut 90 jours, 365 max).';

revoke all on function public.soma_create_share(jsonb, timestamptz, text) from public, anon;
grant execute on function public.soma_create_share(jsonb, timestamptz, text)
  to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 3. Retrait du consentement : révoque aussi les partages actifs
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

  -- Le consentement porte notamment sur le partage : tout retrait du type
  -- privacy_policy révoque immédiatement les liens actifs du compte.
  if v_type = 'privacy_policy' then
    update public.shares s
       set revoked_at = v_now
     where s.owner_id = v_user
       and s.revoked_at is null;
  end if;

  return v_count;
end;
$$;

comment on function public.soma_revoke_consent(text, text) is
  'RPC authentifiée : horodate le retrait (revoked_at) des consentements actifs du type (et de la version optionnelle) pour l''utilisateur courant ; un retrait privacy_policy révoque aussi tous ses partages actifs.';

revoke all on function public.soma_revoke_consent(text, text) from public, anon;
grant execute on function public.soma_revoke_consent(text, text) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 4. Purge des partages révoqués/expirés anciens (rétention 30 jours par défaut)
-- -----------------------------------------------------------------------------
create or replace function public.soma_purge_shares(p_retention_days integer default 30)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_days integer := coalesce(p_retention_days, 30);
  v_now timestamptz := clock_timestamp();
  v_count integer;
begin
  if v_user is null then
    raise exception 'Authentification requise pour purger les partages'
      using errcode = 'insufficient_privilege';
  end if;

  if v_days < 1 or v_days > 3650 then
    raise exception 'Durée de rétention invalide (1 à 3650 jours attendus)'
      using errcode = '22023';
  end if;

  delete from public.shares s
   where s.owner_id = v_user
     and (
       (s.revoked_at is not null and s.revoked_at < v_now - make_interval(days => v_days))
       or (
         s.revoked_at is null
         and s.expires_at is not null
         and s.expires_at < v_now - make_interval(days => v_days)
       )
     );
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

comment on function public.soma_purge_shares(integer) is
  'RPC authentifiée : supprime les partages révoqués ou expirés du compte courant depuis plus de N jours (défaut 30, bornes 1–3650) ; les imports associés suivent en cascade.';

revoke all on function public.soma_purge_shares(integer) from public, anon;
grant execute on function public.soma_purge_shares(integer) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 5. Rechargement du cache de schéma PostgREST
-- -----------------------------------------------------------------------------
notify pgrst, 'reload schema';

commit;
