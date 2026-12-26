-- =============================================================================
-- Soma — contrôles en LECTURE SEULE du lot P5 (migrations 0011 et 0012)
-- Fichier : supabase/tests/p5_checks.sql
--
-- À exécuter dans le SQL Editor du projet Soma oxxdlmnhbnbvdblyafxx ou via une
-- connexion Postgres en lecture seule. Aucune écriture.
--
-- État de référence : 0011 (`20261226000011_p5_ai_coach.sql`) APPLIQUÉE ;
-- 0012 (`20261226000012_p5_fixes.sql`) PRÉPARÉE, NON APPLIQUÉE.
-- Avant 0012, sur la base actuelle : contrôles 1, 2, 3, 4, 7 et 8 `OK` ;
-- contrôles 5 et 6 `A_APPLIQUER_0012`. Avant 0011, les contrôles concernés
-- affichent `A_APPLIQUER_0011` sans erreur SQL. Après 0012 : les 8 contrôles
-- affichent `OK`.
--
-- Décisions vérifiées :
--   - `ai_conversations` / `ai_messages` par utilisateur, FK cascade, contenus
--     bornés, métadonnées JSON objet ≤ 8 Ko (proposition de séance structurée).
--   - `authenticated` : SELECT sur ses conversations/messages/quota et DELETE
--     sur ses conversations uniquement ; aucune insertion directe (écritures
--     via l'Edge Function `service_role`). `anon` : aucun privilège.
--   - RPC `soma_ai_consume_quota` (security definer, auth.uid(), jour UTC,
--     plafond 20, purge GLOBALE 30 jours), `soma_ai_consume_ip_quota`
--     réservée à `service_role` (empreinte HMAC-SHA256 hex 64, purge globale
--     30 jours), et `soma_ai_refund_quota(p_user_id uuid)` réservée à
--     `service_role` (0012, l'ancienne surcharge sans argument appelable par
--     `authenticated` est supprimée).
--   - `delete_own_account()` purge explicitement `ai_messages`,
--     `ai_conversations`, `ai_usage` en plus des tables P1/P4 ; `ai_ip_usage`
--     (non liée au compte) est purgée par la rétention globale de 30 jours.
--
-- Scénario comportemental à rejouer dans une transaction annulée
-- (begin; … rollback;) ou sur une base de test, avec un compte A, un compte B
-- et un appel `anon` séparé :
--   1. Sans migration 0011 : les contrôles 1 à 8 affichent `A_APPLIQUER_0011`.
--   2. A (authenticated) tente un INSERT direct dans `ai_conversations` ou
--      `ai_messages` → 42501 (aucune policy/grant d'écriture). Anon : SELECT
--      refusé sur les 4 tables.
--   3. En tant que service_role : insérer une conversation A + 2 messages
--      (user/assistant, metadata `{"proposal": ...}`), une conversation B.
--      A lit uniquement sa conversation et ses messages ; B ne voit rien de A ;
--      A ne peut pas supprimer la conversation de B (`delete` renvoie 0 ligne) ;
--      A supprime sa conversation → messages associés supprimés en cascade.
--   4. A appelle soma_ai_consume_quota() 20 fois → allowed=true avec remaining
--      décroissant jusqu'à 0 ; 21e appel → allowed=false, used=20 ; B conserve
--      son propre quota. service_role appelle soma_ai_refund_quota(A) →
--      décrémente de 1 (jamais < 0) ; authenticated/anon ne peuvent PAS
--      appeler soma_ai_refund_quota(uuid) (EXECUTE refusé, pas de bypass).
--   5. A appelle soma_ai_consume_quota(0) ou (101) → 22023. Un appel `anon` →
--      permission refusée sur les RPC de quota ; authenticated ne peut pas
--      appeler soma_ai_consume_ip_quota ni soma_ai_refund_quota(uuid)
--      (EXECUTE réservés à service_role).
--   6. service_role appelle soma_ai_consume_ip_quota(hmac_sha256(secret, ip)) :
--      allowed=true puis false au-delà de 60 ; hash invalide → 22023.
--   7. Lignes `ai_usage` / `ai_ip_usage` de plus de 30 jours purgées
--      GLOBALEMENT par les RPC (y compris celles d'autres comptes/IP inactifs) ;
--      les lignes récentes des autres comptes ne sont pas touchées.
--   8. delete_own_account() par A supprime `ai_messages`, `ai_conversations`,
--      `ai_usage` de A (et les tables P1/P4), sans toucher aux données de B ;
--      appel `anon` refusé. Le retrait du consentement rend l'Edge Function
--      `ai-coach` insensible aux appels (403 consent_required) sans supprimer
--      l'historique existant (suppression manuelle ou avec le compte).
-- =============================================================================

-- 1. Tables, colonnes, types et nullabilité
select '1. tables IA (colonnes, types, nullabilité)' as controle,
       case when to_regclass('public.ai_conversations') is null
                  or to_regclass('public.ai_messages') is null
                  or to_regclass('public.ai_usage') is null
                  or to_regclass('public.ai_ip_usage') is null then 'A_APPLIQUER_0011'
            when (
              select count(*)
                from information_schema.columns
               where table_schema = 'public'
                 and (
                   (table_name = 'ai_conversations' and (
                     (column_name = 'id' and data_type = 'uuid' and is_nullable = 'NO')
                     or (column_name = 'user_id' and data_type = 'uuid' and is_nullable = 'NO')
                     or (column_name = 'title' and data_type = 'text' and is_nullable = 'NO')
                     or (column_name = 'created_at' and data_type = 'timestamp with time zone' and is_nullable = 'NO')
                     or (column_name = 'updated_at' and data_type = 'timestamp with time zone' and is_nullable = 'NO')
                     or (column_name = 'deleted_at' and data_type = 'timestamp with time zone' and is_nullable = 'YES')
                   ))
                   or (table_name = 'ai_messages' and (
                     (column_name = 'id' and data_type = 'uuid' and is_nullable = 'NO')
                     or (column_name = 'conversation_id' and data_type = 'uuid' and is_nullable = 'NO')
                     or (column_name = 'user_id' and data_type = 'uuid' and is_nullable = 'NO')
                     or (column_name = 'role' and data_type = 'text' and is_nullable = 'NO')
                     or (column_name = 'content' and data_type = 'text' and is_nullable = 'NO')
                     or (column_name = 'metadata' and data_type = 'jsonb' and is_nullable = 'NO')
                     or (column_name = 'created_at' and data_type = 'timestamp with time zone' and is_nullable = 'NO')
                   ))
                   or (table_name = 'ai_usage' and (
                     (column_name = 'user_id' and data_type = 'uuid' and is_nullable = 'NO')
                     or (column_name = 'usage_date' and data_type = 'date' and is_nullable = 'NO')
                     or (column_name = 'message_count' and data_type = 'integer' and is_nullable = 'NO')
                     or (column_name = 'updated_at' and data_type = 'timestamp with time zone' and is_nullable = 'NO')
                   ))
                   or (table_name = 'ai_ip_usage' and (
                     (column_name = 'ip_hash' and data_type = 'text' and is_nullable = 'NO')
                     or (column_name = 'usage_date' and data_type = 'date' and is_nullable = 'NO')
                     or (column_name = 'request_count' and data_type = 'integer' and is_nullable = 'NO')
                     or (column_name = 'updated_at' and data_type = 'timestamp with time zone' and is_nullable = 'NO')
                   ))
                 )
            ) = 21 then 'OK' else 'ECHEC' end as resultat;

-- 2. Contraintes (rôles, bornes, JSON, FK cascade)
select '2. contraintes IA (rôles, bornes, FK cascade)' as controle,
       case when to_regclass('public.ai_conversations') is null
                  or to_regclass('public.ai_messages') is null
                  or to_regclass('public.ai_usage') is null
                  or to_regclass('public.ai_ip_usage') is null then 'A_APPLIQUER_0011'
            when (
              select count(*)
                from pg_constraint c
                join pg_class t on t.oid = c.conrelid
                join pg_namespace n on n.oid = t.relnamespace
               where n.nspname = 'public'
                 and c.conname in (
                   'ai_conversations_title_check',
                   'ai_messages_role_check',
                   'ai_messages_content_check',
                   'ai_messages_metadata_object_check',
                   'ai_messages_metadata_size_check',
                   'ai_usage_message_count_check',
                   'ai_ip_usage_hash_check',
                   'ai_ip_usage_request_count_check'
                 )
            ) = 8
            and exists (
              select 1
                from pg_constraint c
                join pg_class t on t.oid = c.conrelid
                join pg_namespace n on n.oid = t.relnamespace
               where n.nspname = 'public'
                 and t.relname = 'ai_conversations'
                 and c.conname = 'ai_conversations_user_id_fkey'
                 and c.confrelid = to_regclass('auth.users')
                 and c.confdeltype = 'c'
            )
            and exists (
              select 1
                from pg_constraint c
                join pg_class t on t.oid = c.conrelid
                join pg_namespace n on n.oid = t.relnamespace
               where n.nspname = 'public'
                 and t.relname = 'ai_messages'
                 and c.conname = 'ai_messages_conversation_id_fkey'
                 and c.confrelid = to_regclass('public.ai_conversations')
                 and c.confdeltype = 'c'
            )
            and exists (
              select 1
                from pg_constraint c
                join pg_class t on t.oid = c.conrelid
                join pg_namespace n on n.oid = t.relnamespace
               where n.nspname = 'public'
                 and t.relname = 'ai_messages'
                 and c.conname = 'ai_messages_user_id_fkey'
                 and c.confrelid = to_regclass('auth.users')
                 and c.confdeltype = 'c'
            )
            and exists (
              select 1
                from pg_constraint c
                join pg_class t on t.oid = c.conrelid
                join pg_namespace n on n.oid = t.relnamespace
               where n.nspname = 'public'
                 and t.relname = 'ai_usage'
                 and c.conname = 'ai_usage_user_id_fkey'
                 and c.confrelid = to_regclass('auth.users')
                 and c.confdeltype = 'c'
            )
            and exists (
              select 1
                from pg_constraint c
                join pg_class t on t.oid = c.conrelid
                join pg_namespace n on n.oid = t.relnamespace
               where n.nspname = 'public'
                 and t.relname = 'ai_usage'
                 and c.contype = 'p'
            )
            and exists (
              select 1
                from pg_constraint c
                join pg_class t on t.oid = c.conrelid
                join pg_namespace n on n.oid = t.relnamespace
               where n.nspname = 'public'
                 and t.relname = 'ai_ip_usage'
                 and c.contype = 'p'
            )
            then 'OK' else 'ECHEC' end as resultat;

-- 3. Index attendus
select '3. index IA' as controle,
       case when to_regclass('public.ai_conversations') is null
                  or to_regclass('public.ai_messages') is null
                  or to_regclass('public.ai_usage') is null
                  or to_regclass('public.ai_ip_usage') is null then 'A_APPLIQUER_0011'
            when (
              select count(*)
                from pg_indexes
               where schemaname = 'public'
                 and indexname in (
                   'ai_conversations_user_updated_idx',
                   'ai_messages_conversation_created_idx',
                   'ai_messages_user_created_idx',
                   'ai_usage_usage_date_idx',
                   'ai_ip_usage_usage_date_idx'
                 )
            ) = 5 then 'OK' else 'ECHEC' end as resultat;

-- 4. RLS, policies et privilèges directs
select '4. RLS et privilèges IA (lecture propriétaire, suppression conversations, écritures service_role)' as controle,
       case when to_regclass('public.ai_conversations') is null
                  or to_regclass('public.ai_messages') is null
                  or to_regclass('public.ai_usage') is null
                  or to_regclass('public.ai_ip_usage') is null then 'A_APPLIQUER_0011'
            when
              (select relrowsecurity from pg_class where oid = 'public.ai_conversations'::regclass)
              and (select relrowsecurity from pg_class where oid = 'public.ai_messages'::regclass)
              and (select relrowsecurity from pg_class where oid = 'public.ai_usage'::regclass)
              and (select relrowsecurity from pg_class where oid = 'public.ai_ip_usage'::regclass)
              and (select count(*) from pg_policies
                    where schemaname = 'public' and tablename = 'ai_conversations'
                      and policyname in ('ai_conversations_select_own', 'ai_conversations_delete_own')) = 2
              and (select count(*) from pg_policies
                    where schemaname = 'public' and tablename = 'ai_messages'
                      and policyname = 'ai_messages_select_own') = 1
              and (select count(*) from pg_policies
                    where schemaname = 'public' and tablename = 'ai_usage'
                      and policyname = 'ai_usage_select_own') = 1
              and not has_table_privilege('anon', 'public.ai_conversations', 'select')
              and not has_table_privilege('anon', 'public.ai_messages', 'select')
              and not has_table_privilege('anon', 'public.ai_usage', 'select')
              and not has_table_privilege('anon', 'public.ai_ip_usage', 'select')
              and has_table_privilege('authenticated', 'public.ai_conversations', 'select')
              and has_table_privilege('authenticated', 'public.ai_conversations', 'delete')
              and not has_table_privilege('authenticated', 'public.ai_conversations', 'insert')
              and not has_table_privilege('authenticated', 'public.ai_conversations', 'update')
              and has_table_privilege('authenticated', 'public.ai_messages', 'select')
              and not has_table_privilege('authenticated', 'public.ai_messages', 'insert')
              and not has_table_privilege('authenticated', 'public.ai_messages', 'update')
              and not has_table_privilege('authenticated', 'public.ai_messages', 'delete')
              and has_table_privilege('authenticated', 'public.ai_usage', 'select')
              and not has_table_privilege('authenticated', 'public.ai_usage', 'insert')
              and not has_table_privilege('authenticated', 'public.ai_usage', 'update')
              and not has_table_privilege('authenticated', 'public.ai_ip_usage', 'select')
              and has_table_privilege('service_role', 'public.ai_conversations', 'insert')
              and has_table_privilege('service_role', 'public.ai_messages', 'insert')
              and has_table_privilege('service_role', 'public.ai_usage', 'insert')
              and has_table_privilege('service_role', 'public.ai_ip_usage', 'insert')
            then 'OK' else 'ECHEC' end as resultat;

-- 5. RPC de quota : signatures 0011/0012, security definer, search_path vide, privilèges
select '5. RPC quota IA (signatures, security definer, search_path, privilèges)' as controle,
       case when to_regclass('public.ai_conversations') is null then 'A_APPLIQUER_0011'
            when to_regprocedure('public.soma_ai_consume_quota(integer)') is null
                  or to_regprocedure('public.soma_ai_refund_quota(uuid)') is null
                  or to_regprocedure('public.soma_ai_consume_ip_quota(text, integer)') is null
                  or to_regprocedure('public.soma_ai_refund_quota()') is not null
            then 'A_APPLIQUER_0012'
            when
              (select count(*) = 3
                from pg_proc p
                join pg_namespace n on n.oid = p.pronamespace
               where n.nspname = 'public'
                 and ((p.proname = 'soma_ai_consume_quota'
                       and pg_get_function_identity_arguments(p.oid) = 'p_limit integer'
                       and p.prorettype = 'jsonb'::regtype
                       and pg_get_function_arguments(p.oid) ilike '%p_limit integer DEFAULT 20%')
                   or (p.proname = 'soma_ai_refund_quota'
                       and pg_get_function_identity_arguments(p.oid) = 'p_user_id uuid'
                       and p.prorettype = 'jsonb'::regtype)
                   or (p.proname = 'soma_ai_consume_ip_quota'
                       and pg_get_function_identity_arguments(p.oid) = 'p_ip_hash text, p_limit integer'
                       and p.prorettype = 'jsonb'::regtype
                       and pg_get_function_arguments(p.oid) ilike '%p_limit integer DEFAULT 60%'))
                 and p.prosecdef
                 and exists (
                   select 1
                     from unnest(coalesce(p.proconfig, '{}'::text[])) as cfg
                    where cfg like 'search_path=%'
                 )
              )
              and not has_function_privilege('anon', 'public.soma_ai_consume_quota(integer)', 'execute')
              and has_function_privilege('authenticated', 'public.soma_ai_consume_quota(integer)', 'execute')
              and has_function_privilege('service_role', 'public.soma_ai_consume_quota(integer)', 'execute')
              and not has_function_privilege('anon', 'public.soma_ai_refund_quota(uuid)', 'execute')
              and not has_function_privilege('authenticated', 'public.soma_ai_refund_quota(uuid)', 'execute')
              and has_function_privilege('service_role', 'public.soma_ai_refund_quota(uuid)', 'execute')
              and not has_function_privilege('anon', 'public.soma_ai_consume_ip_quota(text, integer)', 'execute')
              and not has_function_privilege('authenticated', 'public.soma_ai_consume_ip_quota(text, integer)', 'execute')
              and has_function_privilege('service_role', 'public.soma_ai_consume_ip_quota(text, integer)', 'execute')
            then 'OK' else 'ECHEC' end as resultat;

-- 6. Corps des RPC de quota (UTC, plafond, purge GLOBALE 30 jours, refund par compte)
select '6. corps des RPC quota IA (UTC, plafond, purge globale 30 j, refund service_role)' as controle,
       case when to_regclass('public.ai_conversations') is null then 'A_APPLIQUER_0011'
            when to_regprocedure('public.soma_ai_consume_quota(integer)') is null
                  or to_regprocedure('public.soma_ai_refund_quota(uuid)') is null
                  or to_regprocedure('public.soma_ai_consume_ip_quota(text, integer)') is null
            then 'A_APPLIQUER_0012'
            when
              (select position('auth.uid()' in lower(pg_get_functiondef(p.oid))) > 0
                 and position('at time zone ''utc''' in lower(pg_get_functiondef(p.oid))) > 0
                 and position('on conflict (user_id, usage_date)' in lower(pg_get_functiondef(p.oid))) > 0
                 and position('message_count < v_limit' in lower(pg_get_functiondef(p.oid))) > 0
                 and position('v_limit < 1 or v_limit > 100' in lower(pg_get_functiondef(p.oid))) > 0
                 and position('delete from public.ai_usage' in lower(pg_get_functiondef(p.oid))) > 0
                 and position('where usage_date < v_day - 30' in lower(pg_get_functiondef(p.oid))) > 0
               from pg_proc p
               join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = 'soma_ai_consume_quota')
              and
              (select position('p_user_id' in lower(pg_get_functiondef(p.oid))) > 0
                 and position('greatest(u.message_count - 1, 0)' in lower(pg_get_functiondef(p.oid))) > 0
                 and position('u.user_id = p_user_id' in lower(pg_get_functiondef(p.oid))) > 0
                 and position('auth.uid()' in lower(pg_get_functiondef(p.oid))) = 0
               from pg_proc p
               join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = 'soma_ai_refund_quota')
              and
              (select position('^[0-9a-f]{64}$' in pg_get_functiondef(p.oid)) > 0
                 and position('on conflict (ip_hash, usage_date)' in lower(pg_get_functiondef(p.oid))) > 0
                 and position('request_count < v_limit' in lower(pg_get_functiondef(p.oid))) > 0
                 and position('delete from public.ai_ip_usage' in lower(pg_get_functiondef(p.oid))) > 0
                 and position('where usage_date < v_day - 30' in lower(pg_get_functiondef(p.oid))) > 0
               from pg_proc p
               join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = 'soma_ai_consume_ip_quota')
            then 'OK' else 'ECHEC' end as resultat;

-- 7. Trigger updated_at sur ai_conversations
select '7. trigger updated_at ai_conversations' as controle,
       case when to_regclass('public.ai_conversations') is null then 'A_APPLIQUER_0011'
            when exists (
              select 1
                from pg_trigger tg
                join pg_class t on t.oid = tg.tgrelid
                join pg_namespace n on n.oid = t.relnamespace
               where n.nspname = 'public'
                 and t.relname = 'ai_conversations'
                 and tg.tgname = 'trg_ai_conversations_updated_at'
                 and not tg.tgisinternal
                 and tg.tgfoid = to_regprocedure('public.set_updated_at()')
            ) then 'OK' else 'ECHEC' end as resultat;

-- 8. delete_own_account() purgé des tables IA (et P4)
select '8. delete_own_account() purge ai_messages, ai_conversations, ai_usage' as controle,
       case when to_regclass('public.ai_conversations') is null then 'A_APPLIQUER_0011'
            when to_regprocedure('public.delete_own_account()') is null then 'A_APPLIQUER_0011'
            when (
              select position('delete from public.ai_messages' in lower(pg_get_functiondef(p.oid))) > 0
                 and position('delete from public.ai_conversations' in lower(pg_get_functiondef(p.oid))) > 0
                 and position('delete from public.ai_usage' in lower(pg_get_functiondef(p.oid))) > 0
                 and position('delete from public.shares' in lower(pg_get_functiondef(p.oid))) > 0
                 and position('delete from public.share_imports' in lower(pg_get_functiondef(p.oid))) > 0
                 and position('delete from auth.users' in lower(pg_get_functiondef(p.oid))) > 0
                 and p.prosecdef
               from pg_proc p
               join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = 'delete_own_account'
            )
            and not has_function_privilege('anon', 'public.delete_own_account()', 'execute')
            and has_function_privilege('authenticated', 'public.delete_own_account()', 'execute')
            then 'OK' else 'ECHEC' end as resultat;
