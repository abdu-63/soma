-- =============================================================================
-- Soma — lot P5 — coach IA (conversations, messages, quotas, purge compte)
-- Fichier : supabase/migrations/20261226000011_p5_ai_coach.sql
-- Date    : 2026-12-26
--
-- CIBLE : projet Supabase DÉDIÉ à Soma oxxdlmnhbnbvdblyafxx. NE JAMAIS
--         appliquer au projet CinéLyon nnudgmytwfmxsdwectzf.
--         Cette migration est PRÉPARÉE par le lot P5 et PAS ENCORE APPLIQUÉE :
--         elle sera poussée par le coordinateur via
--         `npx supabase@latest db push --remote="$DATABASE_URL" --yes`
--         (voir supabase/README.md).
--
-- Décisions actées (P5) :
--   - Coach IA réservé aux comptes connectés (`auth.uid()`) AVEC consentement
--     actif sur la version courante de la politique (`privacy_policy`,
--     `v1-2026-12-26`, `revoked_at is null`) ; vérifié côté Edge Function
--     `ai-coach` et côté app.
--   - Conversations et messages stockés côté serveur, par utilisateur :
--     `ai_conversations` (titre, dates, tombstone `deleted_at`), `ai_messages`
--     (rôle user/assistant, contenu borné, métadonnées JSON dont l'éventuelle
--     proposition de séance structurée validée par l'app).
--   - Écritures des conversations/messages réservées à l'Edge Function
--     (`service_role`, bypass RLS) après vérification JWT + consentement +
--     quota. `authenticated` ne peut que LIRE ses conversations/messages et
--     SUPPRIMER ses propres conversations (les messages suivent en cascade) :
--     aucune insertion directe ne permet de contourner consentement/quota.
--   - Quotas par compte : table `ai_usage` (user_id, jour UTC, compteur),
--     RPC `soma_ai_consume_quota(p_limit integer default 20)` security definer
--     (auth.uid(), date du jour UTC, incrément atomique plafonné), RPC
--     `soma_ai_refund_quota()` (remboursement si tous les fournisseurs ont
--     échoué). Les lignes de quota de plus de 30 jours sont purgées
--     opportunistement à chaque appel.
--   - Limitation de débit par IP : table `ai_ip_usage` (hash SHA-256 de l'IP,
--     jour UTC, compteur) et RPC `soma_ai_consume_ip_quota` réservée à
--     `service_role` (appelée par l'Edge Function avec l'IP issue des en-têtes
--     proxy, jamais stockée en clair).
--   - Aucune clé fournisseur (Groq / NVIDIA NIM) en base ni dans l'app : les
--     secrets restent dans les secrets Edge Function.
--   - Suppression RGPD : `delete_own_account()` est redéfinie pour purger
--     explicitement `ai_messages`, `ai_conversations`, `ai_usage` (et
--     `ai_ip_usage` est liée au hash d'IP, purgée par rétention 30 jours)
--     avant la suppression de `auth.users`.
--
-- Contenu :
--   1. Tables `ai_conversations`, `ai_messages`, `ai_usage`, `ai_ip_usage`
--      + contraintes + index + commentaires.
--   2. RLS activée partout, privilèges explicites (`anon` : rien ;
--      `authenticated` : lecture de ses données + suppression de ses
--      conversations ; `service_role` : tout).
--   3. Trigger `updated_at` sur `ai_conversations`.
--   4. RPC `soma_ai_consume_quota`, `soma_ai_refund_quota`,
--      `soma_ai_consume_ip_quota` (`security definer`, `search_path = ''`).
--   5. `delete_own_account()` redéfinie avec purge explicite des tables IA.
--   6. `notify pgrst, 'reload schema';`.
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
create table if not exists public.ai_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null default 'Nouvelle conversation',
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  deleted_at timestamptz,
  constraint ai_conversations_title_check check (
    char_length(btrim(title)) between 1 and 80
  )
);

create table if not exists public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.ai_conversations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null,
  content text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default clock_timestamp(),
  constraint ai_messages_role_check check (role in ('user', 'assistant')),
  constraint ai_messages_content_check check (char_length(btrim(content)) between 1 and 8000),
  constraint ai_messages_metadata_object_check check (jsonb_typeof(metadata) = 'object'),
  constraint ai_messages_metadata_size_check check (octet_length(metadata::text) <= 8192)
);

create table if not exists public.ai_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  usage_date date not null,
  message_count integer not null default 0,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, usage_date),
  constraint ai_usage_message_count_check check (message_count >= 0)
);

create table if not exists public.ai_ip_usage (
  ip_hash text not null,
  usage_date date not null,
  request_count integer not null default 0,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (ip_hash, usage_date),
  constraint ai_ip_usage_hash_check check (ip_hash ~ '^[0-9a-f]{64}$'),
  constraint ai_ip_usage_request_count_check check (request_count >= 0)
);

comment on table public.ai_conversations is
  'Conversations du coach IA P5, liées au compte (auth.users.id) ; lecture et suppression par le propriétaire, écritures via l''Edge Function ai-coach (service_role).';
comment on column public.ai_conversations.id is
  'Identifiant UUID de la conversation.';
comment on column public.ai_conversations.user_id is
  'Compte propriétaire de la conversation (auth.users.id) ; supprimé avec le compte.';
comment on column public.ai_conversations.title is
  'Titre court (1–80 après trim), dérivé du premier message utilisateur par l''Edge Function.';
comment on column public.ai_conversations.created_at is
  'Date de création (heure serveur).';
comment on column public.ai_conversations.updated_at is
  'Date de dernière activité (trigger serveur clock_timestamp).';
comment on column public.ai_conversations.deleted_at is
  'Tombstone optionnel (NULL si active) ; l''app supprime physiquement ses conversations, les messages suivent en cascade.';

comment on table public.ai_messages is
  'Messages du coach IA P5 (rôle user ou assistant) ; lecture par le propriétaire, écritures via l''Edge Function ai-coach.';
comment on column public.ai_messages.conversation_id is
  'Conversation parente (FK ai_conversations, ON DELETE CASCADE).';
comment on column public.ai_messages.user_id is
  'Compte propriétaire (dénormalisé pour la RLS de lecture) ; supprimé avec le compte.';
comment on column public.ai_messages.role is
  'Rôle du message : user (utilisateur) ou assistant (coach IA).';
comment on column public.ai_messages.content is
  'Contenu texte du message (1–8000 après trim).';
comment on column public.ai_messages.metadata is
  'Métadonnées JSON de l''assistant (ex. proposition de séance structurée validée côté app), objet ≤ 8 Ko.';
comment on column public.ai_messages.created_at is
  'Date de création (heure serveur).';

comment on table public.ai_usage is
  'Compteur journalier (jour UTC) des messages envoyés au coach IA par compte ; écritures via la RPC soma_ai_consume_quota uniquement.';
comment on column public.ai_usage.user_id is
  'Compte concerné (auth.users.id) ; supprimé avec le compte.';
comment on column public.ai_usage.usage_date is
  'Jour UTC du quota (clock_timestamp() AT TIME ZONE ''UTC'').';
comment on column public.ai_usage.message_count is
  'Nombre de messages consommés pour ce jour (plafond appliqué par la RPC, défaut 20).';
comment on column public.ai_usage.updated_at is
  'Date de dernière mise à jour du compteur (heure serveur).';

comment on table public.ai_ip_usage is
  'Compteur journalier (jour UTC) par hash SHA-256 d''adresse IP pour limiter les abus du coach IA ; accès service_role uniquement.';
comment on column public.ai_ip_usage.ip_hash is
  'Hash SHA-256 hexadécimal (64 caractères) de l''adresse IP client ; l''IP en clair n''est jamais stockée.';
comment on column public.ai_ip_usage.usage_date is
  'Jour UTC du compteur IP.';
comment on column public.ai_ip_usage.request_count is
  'Nombre de requêtes comptabilisées pour cette IP et ce jour.';
comment on column public.ai_ip_usage.updated_at is
  'Date de dernière mise à jour du compteur (heure serveur).';

-- -----------------------------------------------------------------------------
-- 2. Index
-- -----------------------------------------------------------------------------
create index if not exists ai_conversations_user_updated_idx
  on public.ai_conversations (user_id, updated_at desc)
  where deleted_at is null;

create index if not exists ai_messages_conversation_created_idx
  on public.ai_messages (conversation_id, created_at);

create index if not exists ai_messages_user_created_idx
  on public.ai_messages (user_id, created_at desc);

create index if not exists ai_usage_usage_date_idx
  on public.ai_usage (usage_date);

create index if not exists ai_ip_usage_usage_date_idx
  on public.ai_ip_usage (usage_date);

-- -----------------------------------------------------------------------------
-- 3. Trigger updated_at sur les conversations
-- -----------------------------------------------------------------------------
drop trigger if exists trg_ai_conversations_updated_at on public.ai_conversations;
create trigger trg_ai_conversations_updated_at
  before insert or update on public.ai_conversations
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 4. RLS et privilèges directs
-- -----------------------------------------------------------------------------
alter table public.ai_conversations enable row level security;
alter table public.ai_messages enable row level security;
alter table public.ai_usage enable row level security;
alter table public.ai_ip_usage enable row level security;

revoke all on table public.ai_conversations from public, anon, authenticated;
revoke all on table public.ai_messages from public, anon, authenticated;
revoke all on table public.ai_usage from public, anon, authenticated;
revoke all on table public.ai_ip_usage from public, anon, authenticated;

grant select, delete on table public.ai_conversations to authenticated;
grant select on table public.ai_messages to authenticated;
grant select on table public.ai_usage to authenticated;

grant all on table public.ai_conversations to service_role;
grant all on table public.ai_messages to service_role;
grant all on table public.ai_usage to service_role;
grant all on table public.ai_ip_usage to service_role;

-- ai_conversations : lecture et suppression de ses propres conversations.
drop policy if exists ai_conversations_select_own on public.ai_conversations;
create policy ai_conversations_select_own on public.ai_conversations
  for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists ai_conversations_delete_own on public.ai_conversations;
create policy ai_conversations_delete_own on public.ai_conversations
  for delete to authenticated
  using ((select auth.uid()) = user_id);

-- ai_messages : lecture seule de ses propres messages (écriture service_role).
drop policy if exists ai_messages_select_own on public.ai_messages;
create policy ai_messages_select_own on public.ai_messages
  for select to authenticated
  using ((select auth.uid()) = user_id);

-- ai_usage : lecture seule de son quota (écriture via RPC security definer).
drop policy if exists ai_usage_select_own on public.ai_usage;
create policy ai_usage_select_own on public.ai_usage
  for select to authenticated
  using ((select auth.uid()) = user_id);

-- ai_ip_usage : aucune policy authenticated/anon (service_role bypass RLS).

-- -----------------------------------------------------------------------------
-- 5. RPC de quota par compte (auth.uid(), jour UTC, plafond)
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

  -- Rétention des compteurs : seules les lignes des 30 derniers jours sont conservées.
  delete from public.ai_usage u
   where u.user_id = v_user
     and u.usage_date < v_day - 30;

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
  'RPC authentifiée : consomme atomiquement 1 message du quota journalier (UTC) du compte auth.uid() si le plafond (défaut 20, bornes 1–100) n''est pas atteint ; retourne allowed, used, limit, remaining, date et reset_at. Purge les compteurs de plus de 30 jours.';

revoke all on function public.soma_ai_consume_quota(integer) from public, anon;
grant execute on function public.soma_ai_consume_quota(integer)
  to authenticated, service_role;

create or replace function public.soma_ai_refund_quota()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_now timestamptz := clock_timestamp();
  v_day date := (v_now at time zone 'UTC')::date;
  v_used integer;
begin
  if v_user is null then
    raise exception 'Authentification requise pour le coach IA'
      using errcode = 'insufficient_privilege';
  end if;

  update public.ai_usage u
     set message_count = greatest(u.message_count - 1, 0),
         updated_at = v_now
   where u.user_id = v_user
     and u.usage_date = v_day
     and u.message_count > 0
  returning u.message_count into v_used;

  return jsonb_build_object(
    'used', coalesce(v_used, (
      select u.message_count
        from public.ai_usage u
       where u.user_id = v_user
         and u.usage_date = v_day
    ), 0),
    'date', v_day
  );
end;
$$;

comment on function public.soma_ai_refund_quota() is
  'RPC authentifiée : rembourse 1 message du quota journalier (UTC) du compte auth.uid() lorsque l''appel fournisseur a échoué (best-effort, jamais sous zéro).';

revoke all on function public.soma_ai_refund_quota() from public, anon;
grant execute on function public.soma_ai_refund_quota()
  to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 6. RPC de limitation par IP (service_role uniquement, hash SHA-256)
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

  delete from public.ai_ip_usage i
   where i.ip_hash = v_hash
     and i.usage_date < v_day - 30;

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
  'RPC réservée à service_role : consomme atomiquement 1 requête du quota journalier (UTC) par hash SHA-256 d''IP (défaut 60, bornes 1–1000) ; retourne allowed, used, limit, date. Purge les compteurs de plus de 30 jours.';

revoke all on function public.soma_ai_consume_ip_quota(text, integer) from public, anon, authenticated;
grant execute on function public.soma_ai_consume_ip_quota(text, integer) to service_role;

-- -----------------------------------------------------------------------------
-- 7. Suppression de compte : purge explicite des tables P5
-- -----------------------------------------------------------------------------
create or replace function public.delete_own_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Authentification requise pour supprimer le compte'
      using errcode = 'insufficient_privilege';
  end if;

  -- 7.1 Tables Soma P1.1 : enfants avant parents.
  delete from public.program_exercises
   where session_id in (
     select s.id
     from public.program_sessions s
     join public.programs p on p.id = s.program_id
     where p.user_id = v_uid
   );

  delete from public.program_sessions
   where program_id in (
     select p.id
     from public.programs p
     where p.user_id = v_uid
   );

  delete from public.programs
   where user_id = v_uid;

  delete from public.workout_logs
   where user_id = v_uid;

  delete from public.user_settings
   where user_id = v_uid;

  delete from public.consents
   where user_id = v_uid;

  delete from public.profiles
   where id = v_uid;

  -- 7.2 Tables P4 (partages et imports).
  delete from public.shares
   where owner_id = v_uid;

  delete from public.share_imports
   where user_id = v_uid;

  -- 7.3 Tables P5 (coach IA) : messages via les conversations de l'utilisateur,
  -- puis conversations et quotas. Aucune ligne d'un autre compte n'est touchée.
  delete from public.ai_messages
   where user_id = v_uid
      or conversation_id in (
        select c.id from public.ai_conversations c where c.user_id = v_uid
      );

  delete from public.ai_conversations
   where user_id = v_uid;

  delete from public.ai_usage
   where user_id = v_uid;

  -- 7.4 Compte Auth : les cascades restantes s'appliquent.
  delete from auth.users
   where id = v_uid;
end;
$$;

comment on function public.delete_own_account() is
  'RPC RGPD (security definer, search_path vide) : supprime toutes les données Soma de auth.uid() (dont partages P4 et conversations/messages/quotas IA P5) puis la ligne auth.users du compte courant.';

revoke all on function public.delete_own_account() from public, anon;
grant execute on function public.delete_own_account() to authenticated;

-- -----------------------------------------------------------------------------
-- 8. Rechargement du cache de schéma PostgREST
-- -----------------------------------------------------------------------------
notify pgrst, 'reload schema';

commit;
