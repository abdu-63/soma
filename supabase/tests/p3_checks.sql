-- =============================================================================
-- Soma — contrôles en LECTURE SEULE du lot P3 (migration 0008, appliquée)
-- Fichier : supabase/tests/p3_checks.sql
--
-- À exécuter dans le SQL Editor du projet Soma oxxdlmnhbnbvdblyafxx. Aucune
-- écriture. La migration 20261226000008_p3_reminders.sql est appliquée : les
-- contrôles 1 à 7 doivent afficher `OK`.
--
-- Périmètre réel des contraintes SQL (0008) : elles garantissent les bornes
-- techniques (jours dans {0…6} et au plus 7 entrées, activé ⇒ au moins un jour,
-- format HH:MM, identifiants 1–64 après trim, session ⇒ programme). Elles ne
-- garantissent PAS les règles métier suivantes, validées côté mobile par Zod :
--   - jours dédupliqués et triés ;
--   - séance A/B uniquement pour le programme préréglé full-body-maison
--     (la valeur 'C' passerait la contrainte SQL) ;
--   - fuseau IANA réellement valide (la contrainte 0001 vérifie seulement la
--     longueur 1–64 après trim, pas l'appartenance à la base IANA) ;
--   - existence du programme/séance personnalisée (données locales à l'appareil).
--
-- Scénario comportemental à rejouer dans une transaction annulée (begin; … rollback;)
-- ou sur une base de test, avec un compte authentifié A et un compte B :
--   1. A met à jour sa ligne user_settings avec reminders_enabled = true,
--      reminder_days = '{0,2,4}', reminder_time = '18:30',
--      timezone = 'Europe/Paris', reminder_program_id = 'full-body-maison',
--      reminder_session_id = 'A' → UPDATE accepté, revision +1.
--   2. A tente reminder_time = '25:00' → check_violation (23514).
--   3. A tente reminder_days = '{7}' → check_violation (23514).
--   4. A tente reminders_enabled = true avec reminder_days = '{}' → 23514.
--   5. A tente reminder_session_id = 'A' avec reminder_program_id NULL → 23514.
--   6. Ancien client : A met à jour uniquement theme/sound → colonnes rappels
--      conservées telles quelles (aucune réinitialisation).
--   7. B ne voit ni ne modifie les réglages de A (RLS user_settings).
--   8. anon ne peut pas lire/écrire user_settings.
--   9. delete_own_account() par A supprime sa ligne user_settings (inchangé).
-- =============================================================================

-- 1. Colonnes de rappels présentes avec types/nullabilité/défauts attendus
select '1. user_settings colonnes rappels (0008)' as controle,
       case when (
         select count(*)
           from information_schema.columns
          where table_schema = 'public'
            and table_name = 'user_settings'
            and (
              (column_name = 'reminders_enabled'
               and data_type = 'boolean'
               and is_nullable = 'NO'
               and column_default = 'false')
              or (column_name = 'reminder_days'
                  and data_type = 'ARRAY'
                  and udt_name = '_int2'
                  and is_nullable = 'NO'
                  and column_default = '''{}''::smallint[]')
              or (column_name = 'reminder_time'
                  and data_type = 'text'
                  and is_nullable = 'NO'
                  and column_default = '''18:00''::text')
              or (column_name = 'reminder_program_id'
                  and data_type = 'text'
                  and is_nullable = 'YES')
              or (column_name = 'reminder_session_id'
                  and data_type = 'text'
                  and is_nullable = 'YES')
              or (column_name = 'timezone'
                  and data_type = 'text'
                  and is_nullable = 'YES')
            )
       ) = 6 then 'OK' else 'A_APPLIQUER_0008' end as resultat;

-- 2. Contraintes de rappels présentes
select '2. contraintes user_settings rappels (0008)' as controle,
       case when (
         select count(*)
           from pg_constraint
          where conrelid = 'public.user_settings'::regclass
            and conname in (
              'user_settings_reminder_days_check',
              'user_settings_reminder_enabled_days_check',
              'user_settings_reminder_time_check',
              'user_settings_reminder_program_id_check',
              'user_settings_reminder_session_id_check',
              'user_settings_reminder_target_check'
            )
       ) = 6 then 'OK' else 'A_APPLIQUER_0008' end as resultat;

-- 3. Valeurs par défaut effectives sur les lignes existantes (après application)
select '3. défauts rappels sur lignes existantes (0008)' as controle,
       case when not exists (
         select 1
           from information_schema.columns
          where table_schema = 'public'
            and table_name = 'user_settings'
            and column_name = 'reminders_enabled'
       ) then 'A_APPLIQUER_0008'
       when exists (
         select 1
           from public.user_settings
          where reminders_enabled is distinct from false
             or reminder_days is null
             or reminder_time is distinct from '18:00'
       ) then 'ECHEC'
       else 'OK' end as resultat;

-- 4. RLS et privilèges user_settings inchangés (A ne voit que sa ligne, anon rien)
select '4. RLS et privilèges user_settings' as controle,
       case when
         (select count(*) from pg_policies
           where schemaname = 'public' and tablename = 'user_settings') = 4
         and has_table_privilege('authenticated', 'public.user_settings', 'select')
         and has_table_privilege('authenticated', 'public.user_settings', 'insert')
         and has_table_privilege('authenticated', 'public.user_settings', 'update')
         and not has_table_privilege('anon', 'public.user_settings', 'select')
         and not has_table_privilege('anon', 'public.user_settings', 'insert')
       then 'OK' else 'ECHEC' end as resultat;

-- 5. Triggers updated_at / revision toujours présents (CAS P1.4b)
select '5. triggers user_settings (updated_at, revision)' as controle,
       case when (
         select count(*)
           from pg_trigger t
           join pg_class c on c.oid = t.tgrelid
          where c.relname = 'user_settings'
            and not t.tgisinternal
            and t.tgname in ('trg_user_settings_set_updated_at', 'trg_user_settings_bump_revision')
       ) = 2 then 'OK' else 'ECHEC' end as resultat;

-- 6. Définitions réelles des contraintes alignées sur le périmètre documenté
--    (jours ⊆ 0…6 + cardinalité, activé ⇒ jour, format HH:MM, cible session ⇒ programme,
--    fuseau borné en longueur uniquement — pas de validation IANA côté SQL).
select '6. périmètre réel des contraintes rappels (0008)' as controle,
       case when
         exists (
           select 1 from pg_constraint
            where conrelid = 'public.user_settings'::regclass
              and conname = 'user_settings_reminder_days_check'
              and pg_get_constraintdef(oid) ilike '%<@%'
              and pg_get_constraintdef(oid) ilike '%cardinality(reminder_days)%'
              and pg_get_constraintdef(oid) ~*
                  '\(0\)::smallint.*\(1\)::smallint.*\(2\)::smallint.*\(3\)::smallint.*\(4\)::smallint.*\(5\)::smallint.*\(6\)::smallint'
         )
         and exists (
           select 1 from pg_constraint
            where conrelid = 'public.user_settings'::regclass
              and conname = 'user_settings_reminder_enabled_days_check'
              and pg_get_constraintdef(oid) ilike '%not reminders_enabled%'
              and pg_get_constraintdef(oid) ilike '%cardinality(reminder_days)%'
         )
         and exists (
           select 1 from pg_constraint
            where conrelid = 'public.user_settings'::regclass
              and conname = 'user_settings_reminder_time_check'
              and pg_get_constraintdef(oid) ilike '%[01][0-9]|2[0-3]%'
         )
         and exists (
           select 1 from pg_constraint
            where conrelid = 'public.user_settings'::regclass
              and conname = 'user_settings_reminder_target_check'
              and pg_get_constraintdef(oid) ilike '%reminder_session_id is null%'
              and pg_get_constraintdef(oid) ilike '%reminder_program_id is not null%'
         )
         and exists (
           select 1 from pg_constraint
            where conrelid = 'public.user_settings'::regclass
              and conname = 'user_settings_timezone_check'
              and pg_get_constraintdef(oid) ilike '%char_length(btrim(timezone))%'
         )
       then 'OK' else 'ECHEC' end as resultat;

-- 7. Règles métier non contraintes en SQL (doublons/ordre des jours, A/B du
--    préréglé, fuseau IANA, existence programme/séance) : vérifie qu'aucune
--    contrainte SQL ne prétend les couvrir et documente la validation mobile.
select '7. règles métier validées côté mobile (hors contraintes SQL)' as controle,
       case when not exists (
         select 1
           from pg_constraint c
          where c.conrelid = 'public.user_settings'::regclass
            and c.conname like 'user_settings_reminder%'
            and (
              pg_get_constraintdef(c.oid) ilike '%full-body-maison%'
              or pg_get_constraintdef(c.oid) ilike '%unique%'
              or pg_get_constraintdef(c.oid) ilike '%order by%'
              or pg_get_constraintdef(c.oid) ilike '%intl%'
            )
       ) then 'OK (Zod mobile : doublons/ordre, A/B préréglé, fuseau IANA, cible existante)'
       else 'ECHEC' end as resultat;
