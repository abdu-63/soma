-- =============================================================================
-- Soma — lot P4.1a — partage de programme (liens vers instantané)
-- Fichier : supabase/migrations/20261226000009_p4_shares.sql
-- Date    : 2026-12-26
--
-- CIBLE : projet Supabase DÉDIÉ à Soma oxxdlmnhbnbvdblyafxx. NE JAMAIS
--         appliquer au projet CinéLyon nnudgmytwfmxsdwectzf.
--         Cette migration est PRÉPARÉE par le lot P4.1a et PAS ENCORE APPLIQUÉE :
--         elle sera poussée par le coordinateur via
--         `npx supabase@latest db push --remote="$DATABASE_URL" --yes`
--         (voir supabase/README.md).
--
-- Décisions actées (P4) :
--   - Un partage est un lien vers un INSTANTANÉ figé du programme (payload JSON
--     validé côté client par Zod, borné à 32 Ko côté serveur). Le destinataire
--     l'importe en COPIE locale dans « Mes programmes » : la copie vit dans
--     `AppState.programs` sur son appareil, jamais dans `share_imports`.
--   - Révocation : `revoked_at` empêche les nouveaux imports et retire le lien ;
--     les copies déjà importées restent utilisables (aucune suppression à
--     distance). `share_imports` trace seulement les imports par utilisateur
--     (« déjà importé » côté client).
--   - Créateur : compte connecté (`auth.uid()`) AVEC consentement actif
--     (`consents` type `privacy_policy`, `revoked_at is null`) — vérifié à la
--     fois côté app et dans la RPC `soma_create_share`.
--   - Destinataire : peut résoudre un lien sans compte (`anon` autorisé sur
--     `soma_resolve_share` uniquement) car l'import en copie est local et ne
--     nécessite aucun compte ; le payload ne contient AUCUNE donnée personnelle
--     (ni e-mail, ni owner_id, ni identifiants locaux). Les écritures restent
--     réservées à `authenticated`.
--   - Jeton : 16 octets aléatoires pgcrypto encodés en 32 caractères hexadécimaux
--     (128 bits d'entropie), jamais stocké en clair : seul `token_hash`
--     (SHA-256 hex, 64 caractères) est conservé. La RPC de création retourne le
--     jeton en clair UNE SEULE FOIS. Le « code court » lisible affiché par
--     l'app est ce même jeton regroupé par 4 (saisie tolérante : tirets, espaces,
--     majuscules).
--   - Anti-énumération : jeton non devinable (128 bits) et erreur GÉNÉRIQUE
--     identique (`22023`) pour format invalide, jeton inconnu, lien expiré ou
--     révoqué. Aucun jeton n'est journalisé côté serveur.
--   - Expiration : `soma_create_share` accepte `p_expires_at` (optionnel) ; si
--     NULL, expiration par défaut à 90 jours ; borne maximale 365 jours ; doit
--     être strictement future. Le client P4 demande par défaut 30 jours.
--   - Suppression de compte : `delete_own_account()` (migration 0002) purge déjà
--     `shares.owner_id = auth.uid()` et `share_imports.user_id = auth.uid()` ;
--     les FK `on delete cascade` ci-dessous assurent aussi le nettoyage.
--
-- Contenu :
--   1. Tables `public.shares` et `public.share_imports` + contraintes + index.
--   2. RLS : `shares` propriétaire uniquement (SELECT/INSERT/UPDATE/DELETE),
--      `share_imports` lecture seule de ses propres imports ; anon : aucun accès
--      direct aux tables.
--   3. RPC `security definer set search_path = ''` :
--      - `soma_create_share(p_payload jsonb, p_expires_at timestamptz default null,
--        p_program_key text default null)` → jsonb (jeton en clair une fois) ;
--      - `soma_resolve_share(p_token text)` → jsonb (payload + métadonnées si
--        actif, erreur générique sinon) — `anon` + `authenticated` ;
--      - `soma_revoke_share(p_share_id uuid)` → boolean (propriétaire seulement) ;
--      - `soma_record_share_import(p_token text)` → jsonb (trace d'import du
--        compte courant, lien actif uniquement, idempotent).
--   4. Commentaires français, privilèges explicites, `notify pgrst`.
--
-- Idempotence : `create table if not exists`, `create index if not exists`,
-- `drop policy if exists` + `create policy`, `create or replace function`,
-- `comment on`, `revoke`/`grant` rejouables.
-- Transactionnelle : begin; … commit;.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Tables
-- -----------------------------------------------------------------------------
create table if not exists public.shares (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  token_hash text not null unique,
  program_key text,
  program_name text not null,
  payload jsonb not null,
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz,
  revoked_at timestamptz,
  constraint shares_token_hash_format_check check (token_hash ~ '^[0-9a-f]{64}$'),
  constraint shares_program_key_check check (
    program_key is null or char_length(btrim(program_key)) between 1 and 64
  ),
  constraint shares_program_name_check check (
    char_length(btrim(program_name)) between 1 and 60
  ),
  constraint shares_payload_object_check check (jsonb_typeof(payload) = 'object'),
  constraint shares_payload_size_check check (octet_length(payload::text) <= 32768),
  constraint shares_expires_after_created_check check (
    expires_at is null or expires_at > created_at
  )
);

create table if not exists public.share_imports (
  id uuid primary key default gen_random_uuid(),
  share_id uuid not null references public.shares (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  source_program_name text,
  imported_at timestamptz not null default clock_timestamp(),
  constraint share_imports_share_user_unique unique (share_id, user_id),
  constraint share_imports_source_program_name_check check (
    source_program_name is null or char_length(btrim(source_program_name)) between 1 and 60
  )
);

comment on table public.shares is
  'Partages de programme P4 : instantané figé (payload JSON) identifié par un hash SHA-256 de jeton (le jeton en clair n''est jamais stocké).';
comment on column public.shares.id is
  'Identifiant UUID du partage (utilisé pour la révocation et le suivi des imports).';
comment on column public.shares.owner_id is
  'Compte créateur du partage (auth.users.id) ; seul le propriétaire voit et révoque ses partages.';
comment on column public.shares.token_hash is
  'Hash SHA-256 hexadécimal (64 caractères) du jeton de partage ; le jeton en clair (32 hex = 128 bits) n''est retourné qu''une fois à la création.';
comment on column public.shares.program_key is
  'Identifiant local optionnel du programme source (ex. prog-… ou full-body-maison, 1–64) pour filtrer les liens émis d''un programme ; NULL si non fourni.';
comment on column public.shares.program_name is
  'Nom du programme figé au moment du partage (1–60 après trim), dénormalisé pour lister les partages sans lire le payload.';
comment on column public.shares.payload is
  'Instantané JSON validé du programme (version, programName, sessions/exercices du catalogue avec séries/reps/repos), borné à 32 Ko, sans donnée personnelle.';
comment on column public.shares.created_at is
  'Date de création du partage (heure serveur).';
comment on column public.shares.expires_at is
  'Date d''expiration optionnelle (strictement postérieure à created_at) ; un partage expiré est refusé à la résolution et à l''import.';
comment on column public.shares.revoked_at is
  'Date de révocation (heure serveur) ; NULL tant que le lien est actif. Un lien révoqué est refusé pour les nouveaux imports ; les copies déjà importées restent utilisables.';

comment on table public.share_imports is
  'Trace des imports en copie par utilisateur (P4) : sert à « déjà importé » et à la gestion ; ne stocke pas la copie locale du programme.';
comment on column public.share_imports.share_id is
  'Partage importé (FK shares, cascade si le partage est supprimé).';
comment on column public.share_imports.user_id is
  'Compte ayant importé le partage (auth.users.id) ; supprimé avec le compte.';
comment on column public.share_imports.source_program_name is
  'Nom du programme partagé au moment de l''import (dénormalisé, 1–60).';
comment on column public.share_imports.imported_at is
  'Date du premier import du partage par cet utilisateur (heure serveur).';

-- -----------------------------------------------------------------------------
-- 2. Index
-- -----------------------------------------------------------------------------
-- L'unicité de token_hash est portée par la contrainte (index unique implicite).
create index if not exists shares_owner_created_idx
  on public.shares (owner_id, created_at desc);

create index if not exists shares_owner_program_idx
  on public.shares (owner_id, program_key, created_at desc);

create index if not exists shares_active_expires_idx
  on public.shares (expires_at)
  where revoked_at is null and expires_at is not null;

create index if not exists share_imports_user_imported_idx
  on public.share_imports (user_id, imported_at desc);

create index if not exists share_imports_share_idx
  on public.share_imports (share_id);

-- -----------------------------------------------------------------------------
-- 3. RLS et privilèges directs
-- -----------------------------------------------------------------------------
-- anon n'a aucun privilège direct ni policy sur les tables : la résolution d'un
-- lien passe exclusivement par la RPC security definer `soma_resolve_share`.
alter table public.shares enable row level security;
alter table public.share_imports enable row level security;

revoke all on table public.shares from public, anon, authenticated;
revoke all on table public.share_imports from public, anon, authenticated;

grant select, insert, update, delete on table public.shares to authenticated;
grant select on table public.share_imports to authenticated;
grant all on table public.shares to service_role;
grant all on table public.share_imports to service_role;

-- shares : le propriétaire uniquement (y compris tombstones / révoqués).
drop policy if exists shares_select_own on public.shares;
create policy shares_select_own on public.shares
  for select to authenticated
  using ((select auth.uid()) = owner_id);

drop policy if exists shares_insert_own on public.shares;
create policy shares_insert_own on public.shares
  for insert to authenticated
  with check ((select auth.uid()) = owner_id);

drop policy if exists shares_update_own on public.shares;
create policy shares_update_own on public.shares
  for update to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);

drop policy if exists shares_delete_own on public.shares;
create policy shares_delete_own on public.shares
  for delete to authenticated
  using ((select auth.uid()) = owner_id);

-- share_imports : lecture seule de ses propres imports ; les écritures passent
-- par la RPC `soma_record_share_import` (lien actif vérifié, idempotente).
drop policy if exists share_imports_select_own on public.share_imports;
create policy share_imports_select_own on public.share_imports
  for select to authenticated
  using ((select auth.uid()) = user_id);

-- -----------------------------------------------------------------------------
-- 4. RPC de création : retourne le jeton en clair UNE SEULE FOIS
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
  v_exercises jsonb;
  v_exercise jsonb;
  v_exercise_id text;
  v_reps text;
  v_sets_text text;
  v_rest_text text;
  v_sets integer;
  v_rest integer;
  v_token text;
  v_token_hash text;
  v_share_id uuid;
begin
  if v_user is null then
    raise exception 'Authentification requise pour partager un programme'
      using errcode = 'insufficient_privilege';
  end if;

  -- Consentement actif obligatoire (P1.5) : type privacy_policy non révoqué.
  if not exists (
    select 1
      from public.consents c
     where c.user_id = v_user
       and c.type = 'privacy_policy'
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

  if coalesce(jsonb_typeof(p_payload -> 'version'), '') <> 'number'
     or coalesce(p_payload ->> 'version', '') <> '1' then
    raise exception 'Version de partage non prise en charge'
      using errcode = '22023';
  end if;

  v_program_name := btrim(coalesce(p_payload ->> 'programName', ''));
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
    v_session_name := btrim(coalesce(v_session ->> 'name', ''));
    if char_length(v_session_name) < 1 or char_length(v_session_name) > 60 then
      raise exception 'Nom de séance invalide (1 à 60 caractères attendus)'
        using errcode = '22023';
    end if;
    v_exercises := v_session -> 'exercises';
    if v_exercises is null or jsonb_typeof(v_exercises) <> 'array' then
      raise exception 'Exercices invalides : tableau attendu'
        using errcode = '22023';
    end if;
    if jsonb_array_length(v_exercises) > 15 then
      raise exception 'Nombre d''exercices invalide (15 maximum par séance)'
        using errcode = '22023';
    end if;

    for v_exercise in select value from jsonb_array_elements(v_exercises) loop
      if jsonb_typeof(v_exercise) <> 'object' then
        raise exception 'Exercice invalide : objet JSON attendu'
          using errcode = '22023';
      end if;
      v_exercise_id := btrim(coalesce(v_exercise ->> 'exerciseId', ''));
      if char_length(v_exercise_id) < 1 or char_length(v_exercise_id) > 64 then
        raise exception 'Identifiant d''exercice invalide (1 à 64 attendus)'
          using errcode = '22023';
      end if;

      v_sets_text := v_exercise ->> 'sets';
      if jsonb_typeof(v_exercise -> 'sets') <> 'number'
         or v_sets_text is null
         or v_sets_text !~ '^[0-9]+$' then
        raise exception 'Nombre de séries invalide (entier 1 à 10 attendu)'
          using errcode = '22023';
      end if;
      v_sets := v_sets_text::integer;
      if v_sets < 1 or v_sets > 10 then
        raise exception 'Nombre de séries invalide (entier 1 à 10 attendu)'
          using errcode = '22023';
      end if;

      v_reps := btrim(coalesce(v_exercise ->> 'reps', ''));
      if char_length(v_reps) < 1 or char_length(v_reps) > 30 then
        raise exception 'Répétitions invalides (1 à 30 caractères attendus)'
          using errcode = '22023';
      end if;

      v_rest_text := v_exercise ->> 'rest';
      if jsonb_typeof(v_exercise -> 'rest') <> 'number'
         or v_rest_text is null
         or v_rest_text !~ '^[0-9]+$' then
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

  -- Seule réponse contenant le jeton en clair (jamais relu ni journalisé).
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
  'RPC authentifiée (consentement actif requis) : valide et fige un instantané de programme, stocke le hash SHA-256 d''un jeton aléatoire de 128 bits et retourne le jeton en clair une seule fois (expiration par défaut 90 jours, 365 max).';

revoke all on function public.soma_create_share(jsonb, timestamptz, text) from public, anon;
grant execute on function public.soma_create_share(jsonb, timestamptz, text)
  to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 5. RPC de résolution : accessible anon + authenticated, erreur générique
-- -----------------------------------------------------------------------------
create or replace function public.soma_resolve_share(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token text := lower(regexp_replace(coalesce(p_token, ''), '[[:space:]-]+', '', 'g'));
  v_token_hash text;
  v_share public.shares%rowtype;
  v_now timestamptz := clock_timestamp();
begin
  if v_token !~ '^[0-9a-f]{32}$' then
    raise exception 'Lien de partage introuvable, expiré ou révoqué'
      using errcode = '22023';
  end if;

  v_token_hash := encode(extensions.digest(v_token, 'sha256'), 'hex');

  select *
    into v_share
    from public.shares s
   where s.token_hash = v_token_hash;

  if not found then
    raise exception 'Lien de partage introuvable, expiré ou révoqué'
      using errcode = '22023';
  end if;

  if v_share.revoked_at is not null
     or (v_share.expires_at is not null and v_share.expires_at <= v_now) then
    raise exception 'Lien de partage introuvable, expiré ou révoqué'
      using errcode = '22023';
  end if;

  -- Aucune donnée personnelle : ni owner_id, ni token_hash.
  return jsonb_build_object(
    'share_id', v_share.id,
    'program_name', v_share.program_name,
    'payload', v_share.payload,
    'created_at', v_share.created_at,
    'expires_at', v_share.expires_at
  );
end;
$$;

comment on function public.soma_resolve_share(text) is
  'RPC publique (anon + authenticated) : résout un jeton de partage actif (ni révoqué ni expiré) et retourne le payload instantané + métadonnées, sans aucune donnée personnelle ; erreur générique unique sinon.';

revoke all on function public.soma_resolve_share(text) from public;
grant execute on function public.soma_resolve_share(text) to anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 6. RPC de révocation : propriétaire uniquement, soft via revoked_at
-- -----------------------------------------------------------------------------
create or replace function public.soma_revoke_share(p_share_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_count integer;
begin
  if v_user is null then
    raise exception 'Authentification requise pour révoquer un partage'
      using errcode = 'insufficient_privilege';
  end if;

  if p_share_id is null then
    return false;
  end if;

  update public.shares s
     set revoked_at = clock_timestamp()
   where s.id = p_share_id
     and s.owner_id = v_user
     and s.revoked_at is null;

  get diagnostics v_count = row_count;
  return v_count > 0;
end;
$$;

comment on function public.soma_revoke_share(uuid) is
  'RPC authentifiée : horodate revoked_at (soft) sur un partage actif dont l''appelant est propriétaire ; retourne true si révoqué, false sinon (introuvable, autre propriétaire ou déjà révoqué). Les copies déjà importées restent utilisables.';

revoke all on function public.soma_revoke_share(uuid) from public, anon;
grant execute on function public.soma_revoke_share(uuid) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 7. RPC de trace d'import : compte courant, lien actif, idempotente
-- -----------------------------------------------------------------------------
create or replace function public.soma_record_share_import(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_token text := lower(regexp_replace(coalesce(p_token, ''), '[[:space:]-]+', '', 'g'));
  v_token_hash text;
  v_share public.shares%rowtype;
  v_import public.share_imports%rowtype;
  v_now timestamptz := clock_timestamp();
begin
  if v_user is null then
    raise exception 'Authentification requise pour enregistrer un import'
      using errcode = 'insufficient_privilege';
  end if;

  if v_token !~ '^[0-9a-f]{32}$' then
    raise exception 'Lien de partage introuvable, expiré ou révoqué'
      using errcode = '22023';
  end if;

  v_token_hash := encode(extensions.digest(v_token, 'sha256'), 'hex');

  select *
    into v_share
    from public.shares s
   where s.token_hash = v_token_hash;

  if not found then
    raise exception 'Lien de partage introuvable, expiré ou révoqué'
      using errcode = '22023';
  end if;

  if v_share.revoked_at is not null
     or (v_share.expires_at is not null and v_share.expires_at <= v_now) then
    raise exception 'Lien de partage introuvable, expiré ou révoqué'
      using errcode = '22023';
  end if;

  insert into public.share_imports (share_id, user_id, source_program_name, imported_at)
  values (v_share.id, v_user, v_share.program_name, v_now)
  on conflict (share_id, user_id) do nothing;

  select *
    into v_import
    from public.share_imports i
   where i.share_id = v_share.id
     and i.user_id = v_user;

  return jsonb_build_object(
    'share_id', v_import.share_id,
    'imported_at', v_import.imported_at
  );
end;
$$;

comment on function public.soma_record_share_import(text) is
  'RPC authentifiée : trace l''import en copie du partage actif par l''utilisateur courant (unique partage/utilisateur, idempotent) ; ne stocke jamais la copie locale et refuse un lien révoqué ou expiré.';

revoke all on function public.soma_record_share_import(text) from public, anon;
grant execute on function public.soma_record_share_import(text) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 8. Rechargement du cache de schéma PostgREST
-- -----------------------------------------------------------------------------
notify pgrst, 'reload schema';

commit;
