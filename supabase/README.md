# Supabase — Soma (lots P1.1 à P1.5, P3.1, P4.1a et correctifs P4 0010)

Ce dossier contient les fichiers de migration et de contrôle **versionnés** du
schéma Supabase de Soma (modèle aligné sur `mobile/src/domain/types.ts`,
`schemas.ts`, `programs.ts`, `workout.ts` et `reminders.ts`, schéma mobile v3
étendu avec les rappels rétrocompatibles).

> **État au 26/12/2026 — P5 : 0011 APPLIQUÉE, correctifs 0012 PRÉPARÉS NON
> APPLIQUÉS, Edge Function NON déployée** : la migration
> `20261226000011_p5_ai_coach.sql` est appliquée sur le projet Soma
> `oxxdlmnhbnbvdblyafxx` ; les correctifs de revue
> `20261226000012_p5_fixes.sql` (refund quota réservé à `service_role` avec
> `p_user_id`, purge globale des quotas > 30 jours) sont **préparés et non
> appliqués** (à pousser par le coordinateur). L'Edge Function
> `functions/ai-coach/**` et le code mobile `/coach` sont dans le dépôt mais
> **aucune Edge Function n'est déployée et aucune clé fournisseur n'est posée**.
> Sur la base actuelle, `tests/p5_checks.sql` affiche les contrôles 1, 2, 3, 4,
> 7 et 8 `OK` et les contrôles 5 et 6 `A_APPLIQUER_0012` ; après 0012 : les 8
> contrôles `OK`. Voir la section « P5 — coach IA musculation » ci-dessous.
>
> **État au 26/12/2026 — migration P4 `20261226000009_p4_shares.sql` APPLIQUÉE
> (vérifiée par `tests/p4_checks.sql` : contrôles 1, 2, 3, 5, 6, 7 `OK`) ;
> correctifs de revue `20261226000010_p4_fixes.sql` PRÉPARÉS, NON APPLIQUÉS** :
> la 0010 durcit les grants/policies de `shares` (SELECT seul pour
> `authenticated`, écritures via RPC uniquement), redéfinit
> `soma_create_share` (validation JSON stricte, consentement limité à la
> version courante `v1-2026-12-26`, plafond de 50 partages actifs), fait
> révoquer les partages actifs par `soma_revoke_consent` lors d'un retrait
> `privacy_policy`, et ajoute `soma_purge_shares` (purge des liens
> révoqués/expirés après 30 jours). Le coordinateur la poussera via
> `npx supabase@latest db push --remote="$DATABASE_URL" --yes`, puis rejouera
> `tests/p4_checks.sql` (lecture seule) : sur la base actuelle, les contrôles
> 1, 2, 3, 5, 6, 7 affichent `OK` et les contrôles 4 et 8
> `A_APPLIQUER_0010` ; après 0010, les 8 contrôles sont `OK`. Tant que 0010
> n'est pas appliquée, les écritures directes sur `shares` restent possibles
> pour `authenticated` (l'app n'en utilise aucune : uniquement RPC) et le
> plafond/la purge/la révocation au retrait du consentement ne sont pas actifs
> côté serveur.
>
> **État au 26/12/2026 — migrations 0001 à 0008 APPLIQUÉES et vérifiées** :
> le projet Soma `oxxdlmnhbnbvdblyafxx` porte le schéma P1 complet, les
> correctifs P1.5 et la migration P3
> `20261226000008_p3_reminders.sql` (colonnes de rappels sur `user_settings` :
> `reminders_enabled`, `reminder_days`, `reminder_time`, `reminder_program_id`,
> `reminder_session_id`, `timezone` existant depuis 0001). `tests/p3_checks.sql`
> (lecture seule) comporte 7 contrôles, attendus `OK` sur la base réelle. Le
> mobile conserve un repli client si un serveur ne porte pas encore 0008
> (`remindersSupported: false` : les rappels restent locaux et hors snapshot
> comparé, jamais marqués synchronisés) ; avec 0008 appliquée, les réglages de
> rappels se synchronisent normalement via le moteur P1.4.
>
> Les encadrés ci-dessous conservent l'historique des états précédents
> (0001–0006 puis 0007) ; les notes « préparée / non appliquée » qu'ils
> contiennent sont antérieures à l'application respective des migrations.
>
> **État précédent au 26/12/2026 — migrations 0001 à 0007 APPLIQUÉES et
> vérifiées** (la 0007 est désormais considérée appliquée et vérifiée) :
> (colonne `consents.revoked_at`, RPC `soma_accept_consent` / `soma_revoke_consent`)
> est appliquée sur le projet Soma `oxxdlmnhbnbvdblyafxx`. Le correctif de revue
> `20261226000007_p1_5_fixes.sql` (portée multi-versions : accepter une version
> révoque les versions antérieures actives ; retrait sans version = toutes les
> versions actives) est préparé et reste à pousser par le coordinateur
> (`npx supabase@latest db push --remote="$DATABASE_URL" --yes`), puis
> `tests/p1_5_checks.sql` rejoué (contrôle 5 `OK` après 0007). `tests/p1_5_checks.sql`
> a été corrigé (détection `search_path` via `proconfig`) et exécuté en lecture
> seule sur la base réelle : contrôles 1 à 4 et 6 à 8 `OK`, contrôle 5
> `A_APPLIQUER_0007` tant que 0007 n'est pas appliquée ; la 0007 a été validée
> en transaction annulée (`begin; … rollback;`) : les 8 contrôles passent. Les
> placeholders légaux `[À COMPLÉTER : …]` de `privacy.html` / `mentions-legales.html`
> restent à renseigner par l'utilisateur.
>
> **État au 26/12/2026 — migrations 0001 à 0006 APPLIQUÉES et vérifiées** : la
> migration P1.4b `20261226000005_p1_4b_conflicts.sql` (RPC
> `soma_purge_tombstones(p_retention_days integer default 30)`) est appliquée
> sur le projet Soma `oxxdlmnhbnbvdblyafxx`, ainsi que la migration P1.5
> `20261226000006_p1_5_consents_export.sql` (voir encadré ci-dessus). Les
> correctifs de revue P1.4b (créations concurrentes à ids déterministes,
> plafonnement des quotas, programme vide, marqueur « déjà synchronisé ») sont
> **purement mobiles** : aucun objet 0006 n'était nécessaire pour P1.4b (0006 =
> P1.5). `tests/p1_4b_checks.sql` (lecture seule) reste à rejouer / consulter.
> Le mobile P1.4b tolère toujours l'absence de la RPC (ignorée si
> `42883`/`PGRST202`).
>
> **État au 26/12/2026 — migrations 0001 à 0004 APPLIQUÉES et vérifiées** :
> sur le projet Soma `oxxdlmnhbnbvdblyafxx`, `20261226000001`
> (`account_link_and_delete`), `20261226000002` (`client_key_trim`),
> `20261226000003` (`p1_4a_sync_support`) et le correctif de revue P1.4a
> `20261226000004` (`p1_4a_fixes` : défaut `theme='dark'`, rattrapage
> `user_settings` auto/true/revision 1, `clock_timestamp()` + gardes
> `is distinct from` sur les triggers de propagation) sont appliquées. Les
> contrôles en lecture seule `tests/p1_4a_checks.sql` ont été exécutés sur la
> base réelle le 26/12/2026 : **7 jeux de résultats, tous `OK`** (colonnes et
> index `client_key` enfants, 0 `client_key` NULL, triggers, RPC
> `soma_sync_server_time()` en `timestamp with time zone` réservée à
> `authenticated`, corps `clock_timestamp()` / `is distinct from`, défaut
> `user_settings.theme = 'dark'`). La migration P1.1 reste celle appliquée le
> 25/12/2026. **Le build mobile P1.4a ne doit pas être utilisé sans la
> migration 0003** (colonnes `client_key` enfants + RPC serveur), désormais
> appliquée.

> **État au 25/12/2026 — migration P1.1 APPLIQUÉE le 25/12/2026** sur le projet
> Supabase dédié **Soma `oxxdlmnhbnbvdblyafxx`**
> (`https://oxxdlmnhbnbvdblyafxx.supabase.co`, région UE), via
> `npx supabase@latest db push --remote="$DATABASE_URL" --yes` (mot de passe base
> renseigné localement dans `.env` racine, ignoré par git et jamais affiché).
>
> Vérifications effectuées après application :
>
> - `db push --dry-run` → « Remote database is up to date » ;
> - 7 tables exposées par PostgREST : `profiles`, `user_settings`, `programs`,
>   `program_sessions`, `program_exercises`, `workout_logs`, `consents` ;
> - RLS active sur les 7 tables ; 25 policies (2/3/4/4/4/4/4) ;
> - 14 triggers de table + trigger `on_auth_user_created` sur `auth.users` ;
> - `anon` sans privilège (REST → 401), `service_role` en lecture (200) ;
> - ligne `20261225000001 soma_initial_schema` présente dans
>   `supabase_migrations.schema_migrations`.
>
> **Interdit** : le seul MCP Supabase configuré sur la machine pointe sur le
> projet **CinéLyon `nnudgmytwfmxsdwectzf`** (production : `showtimes`,
> `film_catalog`, `reservations`…) : **ne jamais y appliquer cette migration ni
> y exécuter le moindre SQL**. La relecture statique initiale du SQL a été
> confirmée par l'application réelle sur le projet Soma.

## Contenu du dossier

| Fichier | Rôle |
| --- | --- |
| `migrations/20261225000001_soma_initial_schema.sql` | Migration initiale P1.1, idempotente et transactionnelle (`begin; … commit;`) : tables, contraintes, index, triggers, fonctions, RLS, privilèges, commentaires. |
| `migrations/20261226000001_p1_3_account_link_and_delete.sql` | Migration P1.3, idempotente et transactionnelle : colonnes `client_key` (`programs`, `workout_logs`), contraintes de format, index uniques partiels par utilisateur, RPC `delete_own_account()`. Appliquée. |
| `migrations/20261226000002_p1_3_client_key_trim.sql` | Correctif P1.3 : normalisation `btrim(client_key)`, index uniques sur `(user_id, btrim(client_key))`, redéfinition de `delete_own_account()` avec purge P4/P5 explicite. Appliquée. |
| `migrations/20261226000003_p1_4a_sync_support.sql` | Migration P1.4a, idempotente et transactionnelle : `client_key` sur `program_sessions`/`program_exercises` + index uniques partiels par parent, rattrapage `client_key` NULL (`programs`, `workout_logs`), triggers de propagation `updated_at` enfants → parent, RPC `soma_sync_server_time()`. **Appliquée.** |
| `migrations/20261226000004_p1_4a_fixes.sql` | Correctifs post-revue P1.4a : défaut `user_settings.theme = 'dark'` + `handle_new_user()` + rattrapage des lignes `auto/true/revision 1` ; `set_updated_at()` et triggers de propagation en `clock_timestamp()` avec garde `is distinct from` (aucun UPDATE parent inutile). **Appliquée et vérifiée.** |
| `migrations/20261226000005_p1_4b_conflicts.sql` | Migration P1.4b, idempotente et transactionnelle : RPC `soma_purge_tombstones(p_retention_days integer default 30)` (`security definer`, `search_path = ''`, par utilisateur, suppression physique des tombstones plus vieux que la rétention, défaut 30 jours, bornes 1–3650). **Appliquée.** |
| `migrations/20261226000006_p1_5_consents_export.sql` | Migration P1.5 **appliquée et vérifiée**, idempotente et transactionnelle : colonne `consents.revoked_at timestamptz`, RPC `soma_accept_consent(p_type, p_version, p_document_url)` (upsert contrôlé par `auth.uid()`, réactive après retrait) et `soma_revoke_consent(p_type, p_version)` (horodate le retrait, retourne le nombre de lignes). Aucun changement de policy : `consents` reste append-only en accès direct (`SELECT` + `INSERT`). |
| `migrations/20261226000007_p1_5_fixes.sql` | Correctif P1.5 **appliqué et vérifié**, idempotent et transactionnel : `soma_accept_consent` révoque les versions antérieures actives du même type avant l'upsert ; `soma_revoke_consent` sans version (`p_version default null`) révoque toutes les versions actives du type. Policies et privilèges table inchangés. |
| `migrations/20261226000008_p3_reminders.sql` | Migration P3.1 **appliquée et vérifiée**, idempotente et transactionnelle : colonnes `reminders_enabled boolean not null default false`, `reminder_days smallint[] not null default '{}'` (jours ISO 0 = lundi … 6 = dimanche), `reminder_time text not null default '18:00'`, `reminder_program_id text`, `reminder_session_id text` sur `user_settings` (`timezone` déjà présente), contraintes de bornes/format/cohérence, commentaires, `notify pgrst`. |
| `migrations/20261226000009_p4_shares.sql` | Migration **P4.1a APPLIQUÉE**, idempotente et transactionnelle : tables `shares` (`token_hash` SHA-256, `expires_at`, `revoked_at`, `payload` instantané JSON, `program_key`, `program_name`, `owner_id`), `share_imports` (`(share_id, user_id)` unique), index, RLS (propriétaire seul ; `share_imports` en lecture de ses imports), RPC `soma_create_share` / `soma_resolve_share` / `soma_revoke_share` / `soma_record_share_import` (`security definer`, `search_path = ''`), privilèges explicites, `notify pgrst`. |
| `migrations/20261226000010_p4_fixes.sql` | Correctifs de revue P4 **préparés (non appliqués)**, idempotents et transactionnels : révocation des grants INSERT/UPDATE/DELETE et suppression des policies d'écriture directe sur `shares` (SELECT seul pour `authenticated`), `soma_create_share` durcie (types JSON stricts, clés inconnues/doublons refusés, consentement `privacy_policy` `v1-2026-12-26`, plafond 50 partages actifs, SQLSTATE 54000), `soma_revoke_consent` révoquant aussi les partages actifs lors d'un retrait `privacy_policy`, nouvelle RPC `soma_purge_shares(p_retention_days integer default 30)`, `notify pgrst`. |
| `tests/p1_1_rls_checks.sql` | Requêtes de contrôle **en lecture seule** (catalogue `pg_*` + checklist) et scénario RLS attendu en commentaire, à rejouer sur une base de test. |
| `tests/p1_3_checks.sql` | Contrôles **en lecture seule** P1.3 : colonnes/contraintes `client_key`, index `btrim`, sécurité et privilèges EXECUTE de `delete_own_account()`, absence de `client_key` non trim. |
| `tests/p1_4a_checks.sql` | Contrôles **en lecture seule** P1.4a (0003 + 0004) : colonnes/contraintes `client_key` des enfants, index uniques partiels par parent, absence de `client_key` NULL sur `programs`/`workout_logs`, triggers de propagation, privilèges de `soma_sync_server_time()`, corps `clock_timestamp()` / `is distinct from`, défaut `theme='dark'`, et scénario comportemental commenté (INSERT/UPDATE enfant sous RLS → parent + RPC timestamptz). |
| `tests/p1_4b_checks.sql` | Contrôles **en lecture seule** P1.4b (0005) : signature/retour, `security definer` + `search_path` vide + corps de purge, privilèges `anon`/`authenticated`/`service_role`, index de purge/unicité et triggers de révision attendus, scénario comportemental commenté. |
| `tests/p1_5_checks.sql` | Contrôles **en lecture seule** P1.5 (0006 + 0007) : colonne `revoked_at`, signatures/`security definer`/`search_path` (`proconfig`)/privilèges des RPC `soma_accept_consent` et `soma_revoke_consent`, corps upsert + retrait, portée multi-versions de l'accord (0007) et du retrait sans version, policies append-only et privilèges de `consents`, scénario comportemental commenté. |
| `tests/p3_checks.sql` | Contrôles **en lecture seule** P3 (0008) : colonnes/type/nullabilité/défauts des rappels sur `user_settings`, 6 contraintes, valeurs par défaut sur lignes existantes, RLS et privilèges `user_settings`, triggers `updated_at`/`revision`, périmètre réel des contraintes (bornes/format/cohérence) et contrôle documenté des règles métier validées côté mobile uniquement (doublons/ordre des jours, A/B du préréglé, fuseau IANA, existence programme/séance) ; 7 contrôles `OK` attendus. |
| `migrations/20261226000011_p5_ai_coach.sql` | Migration **P5 APPLIQUÉE**, idempotente et transactionnelle : tables `ai_conversations`, `ai_messages`, `ai_usage`, `ai_ip_usage`, index, trigger `updated_at`, RLS (lecture propriétaire, suppression de ses conversations, écritures IA via l'Edge Function `service_role`), RPC `soma_ai_consume_quota` / `soma_ai_refund_quota()` / `soma_ai_consume_ip_quota`, `delete_own_account()` redéfinie pour purger `ai_*`, `notify pgrst`. |
| `migrations/20261226000012_p5_fixes.sql` | Correctifs de revue P5 **PRÉPARÉS, NON APPLIQUÉS**, idempotents et transactionnels : suppression de l'ancienne `soma_ai_refund_quota()` appelable par `authenticated`, nouvelle `soma_ai_refund_quota(p_user_id uuid)` `security definer` EXECUTE `service_role` uniquement ; purge **globale** des compteurs `ai_usage` / `ai_ip_usage` de plus de 30 jours dans `soma_ai_consume_quota` et `soma_ai_consume_ip_quota` ; `notify pgrst`. |
| `tests/p5_checks.sql` | Contrôles **en lecture seule** P5 (0011 + 0012) en 8 contrôles robustes : sur la base 0011 seule, contrôles 1, 2, 3, 4, 7, 8 `OK` et 5, 6 `A_APPLIQUER_0012` ; après 0012, 8 `OK`. Vérifie colonnes, contraintes/FK cascade, index, RLS/grants, signatures/`security definer`/`search_path`/privilèges (refund `p_user_id` EXECUTE `service_role` seul, absence de l'ancienne surcharge), corps des RPC (UTC, plafond, purge globale 30 jours, refund par compte), trigger `updated_at`, purge `ai_*` dans `delete_own_account()` + scénario comportemental commenté. |
| `functions/ai-coach/**` | Edge Function Deno/TypeScript du coach IA (P5) : JWT Supabase + consentement `privacy_policy` `v1-2026-12-26`, quotas 20 msg/jour/compte + 60 req/jour/IP hachée, Groq puis bascule NVIDIA NIM, sortie JSON stricte Zod (proposition de séance catalogue/bornes/doublons), anti-injection, CORS, journalisation minimale. Voir `functions/ai-coach/README.md` pour le déploiement et les secrets. |
| `README.md` | Ce document. |

## Tables créées (schéma `public`)

Toutes les tables ont RLS activée, des commentaires français (`comment on
table/column`) et des privilèges explicites (`anon` : rien ; `authenticated` :
uniquement ce que les policies autorisent ; `service_role` : tout, bypass RLS).

| Table | Rôle | Colonnes principales | Synchro |
| --- | --- | --- | --- |
| `profiles` | Profil minimal, 1 ligne par compte | `id` (= `auth.users.id`, PK, cascade), `display_name`, `created_at`, `updated_at` | `updated_at` serveur |
| `user_settings` | Réglages du compte, 1 ligne par compte | `user_id` (PK, cascade), `theme` (`auto`/`light`/`dark`), `sound`, `timezone` (fuseau IANA des rappels, 0001), `reminders_enabled`, `reminder_days` (`smallint[]`, ISO 0 = lundi … 6 = dimanche), `reminder_time` (`HH:MM`), `reminder_program_id`, `reminder_session_id` (0008 appliquée), `revision`, `created_at`, `updated_at`, `deleted_at` | complète |
| `programs` | Programmes personnalisés (le prédéfini « Full body maison » reste local) | `id` uuid, `user_id`, `name` (1–60), `position`, `revision`, `created_at`, `updated_at`, `deleted_at` | complète ; max 20 actifs par utilisateur (trigger) |
| `program_sessions` | Séances d'un programme | `id` uuid, `program_id` (cascade), `name` (1–60), `position`, `revision`, `created_at`, `updated_at`, `deleted_at` | complète ; max 10 actives par programme (trigger) ; nom unique par programme (index partiel) |
| `program_exercises` | Lignes d'exercices d'une séance | `id` uuid, `session_id` (cascade), `exercise_id` (texte, catalogue local), `sets` (1–10), `reps` (1–30), `rest` (0–300), `position`, `revision`, `created_at`, `updated_at`, `deleted_at` | complète ; max 15 actifs par séance (trigger) ; unique partiel `(session_id, exercise_id)` sur lignes actives |
| `workout_logs` | Historique des séances terminées | `id` uuid, `user_id`, `program_id` (texte, sans FK), `program_name`, `session`, `session_name`, `started_at`, `finished_at` (`timestamptz`), `duration_sec`, `sets_done`, `sets_total`, `exercises_done`, `exercises_total`, `skipped`, `exercises` (jsonb facultatif), `revision`, `created_at`, `updated_at`, `deleted_at` | complète |
| `consents` | Consentements horodatés (P1.5) | `id` uuid, `user_id`, `type`, `version`, `granted_at`, `document_url`, `created_at`, `revoked_at` (0006 appliquée) ; unique `(user_id, type, version)` | append-only en accès direct ; accord/retrait via RPC 0006/0007 |

Hors périmètre de cette migration (elles auront leurs propres migrations) :

- **P4.1a** : `shares`, `share_imports` ;
- **P5.1 / P5.2b** : `ai_conversations`, `ai_messages`, `ai_usage`, `ai_ip_usage` (migration `20261226000011_p5_ai_coach.sql` appliquée, correctifs `0012` préparés non appliqués) ;
- la **séance active** (`ActiveWorkout`) reste locale sur l'appareil et n'est
  jamais stockée côté serveur ;
- le **catalogue d'exercices** reste embarqué dans l'app (P2.1) : seule la
  référence texte `exercise_id` est stockée.

### Policies RLS (25 au total)

Toutes ciblent `to authenticated` ; `anon` n'a ni policy ni privilège table.
Chaque policy est précédée d'un `drop policy if exists`.

| Table | SELECT | INSERT | UPDATE | DELETE |
| --- | --- | --- | --- | --- |
| `profiles` | `auth.uid() = id` | `auth.uid() = id` | `auth.uid() = id` (using + with check) | — (pas de DELETE authenticated ; suppression via `auth.users`, service_role) |
| `user_settings` | `auth.uid() = user_id` | idem | idem | idem |
| `programs` | `auth.uid() = user_id` | idem | idem | idem |
| `program_sessions` | `soma_owns_program(program_id)` | idem | idem | idem |
| `program_exercises` | `soma_owns_session(session_id)` | idem | idem | idem |
| `workout_logs` | `auth.uid() = user_id` | idem | idem | idem |
| `consents` | `auth.uid() = user_id` | `auth.uid() = user_id` | — (append-only) | — (append-only) |

- `soma_owns_program(uuid)` et `soma_owns_session(uuid)` sont des helpers
  `security definer set search_path = ''`, `stable`, qui vérifient
  `auth.uid()` à travers la jointure parente. `EXECUTE` est révoqué pour
  `public`/`anon` et accordé à `authenticated` et `service_role`.
- Les policies lisent `auth.uid()` via `(select auth.uid())` (initPlan mis en
  cache par PostgreSQL).
- Les **tombstones** (`deleted_at` non NULL) restent visibles de leur
  propriétaire : c'est nécessaire au pull P1.4a/P1.4b (propager les
  suppressions). C'est à l'app de filtrer `deleted_at is null` pour l'affichage.

### Triggers et fonctions

- `set_updated_at()` (`BEFORE INSERT OR UPDATE`) : pose `updated_at = now()`
  côté serveur, sur `profiles`, `user_settings`, `programs`, `program_sessions`,
  `program_exercises`, `workout_logs`. Toute valeur client est écrasée.
- `bump_revision()` (`BEFORE INSERT OR UPDATE`) : `revision = 1` à l'insertion,
  `old.revision + 1` à chaque mise à jour serveur, sur `user_settings`,
  `programs`, `program_sessions`, `program_exercises`, `workout_logs`.
- `handle_new_user()` (`AFTER INSERT ON auth.users`, `security definer set
  search_path = public`) : crée la ligne `profiles` et la ligne
  `user_settings` avec `on conflict do nothing`. Un rattrapage idempotent
  insère ces lignes pour d'éventuels comptes déjà présents.
- `enforce_max_programs_per_user()`, `enforce_max_sessions_per_program()`,
  `enforce_max_exercises_per_session()` (`BEFORE INSERT OR UPDATE OF deleted_at,
  parent_id`) : limites 20 / 10 / 15 alignées sur `mobile/src/domain/types.ts`,
  lignes supprimées logiquement exclues, verrou consultatif
  (`pg_advisory_xact_lock`) par parent pour éviter les dépassements
  concurrents. Ces fonctions sont volontairement **security invoker** : sous
  `authenticated`, le comptage est filtré par RLS.
- Toutes les fonctions trigger ont `EXECUTE` révoqué pour `public`, `anon` et
  `authenticated` (les triggers n'en ont pas besoin à l'exécution).

### Index notables

- `(user_id, updated_at)` sur `programs`, `workout_logs` ; `(user_id)` ;
  `updated_at` seul sur les tables enfants ; `(program_id)` et `(session_id)`.
- Index partiels de liste : `(user_id, position)` et `(program_id, position)` /
  `(session_id, position)` `where deleted_at is null`.
- Index partiels de purge : `(deleted_at) where deleted_at is not null` sur
  `programs`, `program_sessions`, `program_exercises`, `workout_logs`.
- Index uniques partiels :
  - `program_exercises_session_exercise_active_unique` sur
    `(session_id, exercise_id) where deleted_at is null` : un exercice du
    catalogue n'apparaît qu'une fois par séance active (invariant P2.3), une
    ligne supprimée logiquement ne bloque pas un ré-ajout ;
  - `program_sessions_program_name_active_unique` sur
    `(program_id, lower(btrim(name))) where deleted_at is null` : noms de séance
    uniques dans un programme (comme `hasDuplicateSessionName` côté app).
- `consents` : l'index unique `(user_id, type, version)` couvre les recherches
  par `user_id`.

## Choix de modélisation notables

1. **UUID comme clés** (`programs`, `program_sessions`, `program_exercises`,
   `workout_logs`, `profiles`, `consents`) avec `default gen_random_uuid()` :
   les clients P1.4 pousseront de préférence des UUID générés côté client
   (upsert idempotent, enfants poussables dans le même lot). Les identifiants
   locaux actuels de l'app sont des chaînes (`prog-…`, `session-1`, `ex-1`,
   `s<horodatage>`) : **P1.3 / P2.2b devront convertir ces ids en UUID** (ou
   maintenir une table de correspondance local → UUID) au moment de la liaison
   au compte. C'est le principal écart à traiter par les lots suivants.
2. **`revision`** : version serveur monotone (défaut 1, forcée à 1 à
   l'insertion, incrémentée à chaque UPDATE). Le serveur ne fait pas encore de
   contrôle optimiste : P1.4b pourra faire des mises à jour conditionnelles
   (`update … where revision = <base>` via PostgREST ou RPC) et arbitrer avec
   `updated_at`.
3. **`workout_logs` est un instantané dénormalisé** : `program_id` est du texte
   sans FK (couvre le programme prédéfini `full-body-maison` et survit à la
   suppression du programme), `program_name`, `session`, `session_name` sont
   figés au moment de la séance. `skipped` (présent dans `WorkoutLog`) a été
   ajouté. `exercises` (jsonb, tableau) est réservé et inutilisé par le schéma
   v3 actuel. Les contraintes reprennent exactement les invariants de
   `workoutLogSchema` (`sets_done <= sets_total`, `sets_total > 0`,
   `exercises_done <= exercises_total`, `skipped >= 0`, `duration_sec >= 0`).
4. **Dates** : `started_at`/`finished_at` et `granted_at` sont des
   `timestamptz`. L'app stocke des epoch ms : la synchro convertit ms ↔
   `timestamptz` (ISO 8601). `duration_sec` est un entier : l'app arrondit déjà
   avec `Math.round` ; la synchro doit arrondir défensivement au cas où un
   export legacy contiendrait un nombre fractionnaire.
5. **Bornes métier** : noms 1–60 après trim (`MAX_PROGRAM_NAME_LENGTH`,
   `MAX_SESSION_NAME_LENGTH`), `sets` 1–10, `reps` 1–30 après trim, `rest`
   0–300, `exercise_id`/`program_id`/`session` 1–64 (comme `programItemIdSchema`),
   `duration_sec`/compteurs bornés par `check`, thème limité à
   `auto`/`light`/`dark`.
6. **Limites de quantité** : 20 programmes actifs par utilisateur (demandé),
   et par cohérence 10 séances actives par programme et 15 exercices actifs par
   séance (constantes du domaine P2.2a/P2.3). Un `deleted_at` non NULL libère
   la place. Les triggers sont `check_violation` (SQLSTATE 23514).
7. **`consents` append-only en accès direct** : `authenticated` peut seulement
   lire et insérer ses lignes ; les migrations P1.5 `0006` (appliquée, colonne
   `revoked_at` et RPC `soma_accept_consent` / `soma_revoke_consent`) et `0007`
   (appliquée, portée multi-versions) ajoutent deux RPC `security definer`
   contrôlées par `auth.uid()` ; suppression RGPD par cascade `auth.users`
   (service_role / RPC `delete_own_account`).
8. **`profiles` sans DELETE authenticated** : évite qu'un client supprime sa
   ligne de profil par erreur alors que le compte existe ; la suppression du
   compte (`auth.users`) cascade sur toutes les tables.
9. **`user_settings.timezone`** : colonne nullable utilisée par P3.1 comme
   fuseau IANA des rappels (`NULL` = fuseau de l'appareil détecté côté mobile).
10. **Sélection locale non synchronisée** : `selectedSession`,
    `selectedProgramId`, `selectedProgramSessionId` d'`AppState` ne sont pas
    stockés côté serveur (état d'interface local). À réévaluer en P1.4a si la
    reprise sur un second appareil le nécessite.
11. **Sécurité des fonctions** : `handle_new_user` et les helpers RLS sont
    `security definer` avec `search_path` maîtrisé et `EXECUTE` restreint ;
    `soma_owns_*` ne renvoient qu'un booléen pour la ligne de l'appelant.

## P1.3 — liaison local → compte et suppression de compte

Migrations (idempotentes, transactionnelles, `notify pgrst, 'reload schema';`) :

- `migrations/20261226000001_p1_3_account_link_and_delete.sql` (appliquée :
  colonnes `client_key`, contraintes, premiers index, RPC) ;
- `migrations/20261226000002_p1_3_client_key_trim.sql` (appliquée : correctif
  `btrim`, index alignés sur `btrim(client_key)`, purge P4/P5 explicite dans
  `delete_own_account()`).

### Colonnes et index d'idempotence de l'import

- `programs.client_key text` (nullable) : clé locale d'origine
  (`CustomProgram.id`, ex. `prog-…`) ; contrainte `programs_client_key_check`
  (NULL ou 1–64 caractères après trim).
- `workout_logs.client_key text` (nullable) : clé locale d'origine
  (`WorkoutLog.id`, ex. `s<horodatage>`) ; contrainte
  `workout_logs_client_key_check` (même borne).
- Index uniques partiels par utilisateur, limités aux lignes actives (après
  la migration `20261226000002`, alignés sur `btrim(client_key)` comme la
  contrainte ; `20261226000002` normalise aussi les `client_key` existantes) :
  - `programs_user_client_key_active_unique` sur
    `(user_id, btrim(client_key)) where client_key is not null and deleted_at is null` ;
  - `workout_logs_user_client_key_active_unique` sur
    `(user_id, btrim(client_key)) where client_key is not null and deleted_at is null`.
- Les lignes existantes (client_key NULL) ne sont pas cassées ; un tombstone
  libère la clé. Côté app, les `client_key` sont trimmées, bornées à 1–64 et
  validées avant tout appel réseau.
- **Note PostgREST** : un index unique partiel ne peut pas être inféré par un
  `ON CONFLICT (user_id, client_key)` PostgREST sans prédicat. L'app P1.3 fait
  donc un `SELECT` par `client_key` puis un `INSERT` des seules lignes
  manquantes (idempotent, reprise après échec partiel) ; les index partiels
  restent le garde-fou serveur (23505 en cas de course).

### RPC `public.delete_own_account()`

- `returns void`, `language plpgsql`, `security definer`, `set search_path = ''`.
- Refuse si `auth.uid()` est NULL (`insufficient_privilege`).
- Supprime les données de l'utilisateur courant dans l'ordre enfants → parents :
  `program_exercises` (via `program_sessions` → `programs`), `program_sessions`,
  `programs`, `workout_logs`, `user_settings`, `consents`, `profiles`, puis la
  ligne `auth.users` (`id = auth.uid()`), ce qui déclenche les cascades
  restantes.
- Tables P4/P5 (non créées à ce jour), purge conditionnelle explicite via
  `to_regclass` + présence de colonne pour éviter toute boucle générique qui
  supprimerait les données d'autres comptes :
  - `shares.owner_id` : partages possédés par l'utilisateur ;
  - `share_imports.user_id` : uniquement les imports effectués par
    l'utilisateur supprimé (jamais ceux des autres comptes) ;
  - `ai_messages.conversation_id` : messages supprimés via les conversations
    `ai_conversations.user_id` de l'utilisateur (avant leurs conversations), les
    futures migrations P5 porteront la FK `ON DELETE CASCADE` ;
  - les futures migrations P4/P5 devront confirmer ces colonnes/cascades
    (`share_imports.share_id` vers `shares`, `ai_messages.conversation_id` vers
    `ai_conversations`) et compléter cette fonction si besoin.
- Privilèges : `revoke all on function public.delete_own_account() from public,
  anon;` puis `grant execute on function public.delete_own_account() to
  authenticated;`. `anon` ne peut pas l'appeler ; les tables restent protégées
  par RLS pour les accès directs.
- **Prérequis / test après application** : la fonction est créée avec les
  droits de son propriétaire (rôle `postgres` de migration sur Supabase), qui
  doit pouvoir supprimer dans `auth.users` (et cascader sur le schéma `auth`).
  Après application, créer un compte de test, insérer au moins un programme,
  une séance, un exercice, un log et un consentement, appeler
  `supabase.rpc('delete_own_account')` en tant qu'utilisateur `authenticated`,
  puis vérifier : retour sans erreur, ligne `auth.users` supprimée, 0 ligne
  dans les 7 tables `public.*` pour cet utilisateur, lignes d'un autre compte
  intactes, appel `anon` refusé. Si le rôle de migration n'avait pas le
  privilège requis sur `auth.users`, basculer la suppression sur l'Admin API
  via une Edge Function `service_role` (aucune clé serveur dans l'app).

### Application

Depuis la racine du dépôt (mot de passe base dans `.env`, jamais affiché) :

```bash
npx supabase@latest db push --remote="$DATABASE_URL" --yes
npx supabase@latest db push --remote="$DATABASE_URL" --yes --dry-run
```

Puis contrôler les lignes `20261226000001` et `20261226000002` dans
`supabase_migrations.schema_migrations`, exécuter `tests/p1_3_checks.sql`
(lecture seule), vérifier les colonnes/index et dérouler le test RPC ci-dessus.
Le MCP local pointe toujours sur CinéLyon : ne pas l'utiliser pour Soma.

## P1.4a — synchronisation continue offline-first (migrations 0003 et 0004 appliquées)

Migrations : `migrations/20261226000003_p1_4a_sync_support.sql` (**appliquée**)
et correctifs de revue `migrations/20261226000004_p1_4a_fixes.sql`
(**appliquée et vérifiée** sur le projet Soma `oxxdlmnhbnbvdblyafxx`). Contenu
idempotent et transactionnel :

- **0003 (appliquée)** : `program_sessions.client_key` et
  `program_exercises.client_key` (NULL ou `btrim` 1–64) + index uniques
  partiels par parent (`(program_id, btrim(client_key))` et
  `(session_id, btrim(client_key))` où `deleted_at is null`) ; rattrapage
  `client_key = id::text` sur `programs` et `workout_logs` ; triggers
  `trg_program_sessions_touch_program` / `trg_program_exercises_touch_session`
  qui remontent `updated_at`/`revision` du parent ; RPC
  `public.soma_sync_server_time()` (`returns timestamptz`, `stable`,
  `search_path = ''`, EXECUTE `authenticated` + `service_role`).
- **0004 (appliquée et vérifiée)** : défaut `user_settings.theme = 'dark'`
  (colonne + `handle_new_user()`) et rattrapage des lignes jamais modifiées
  `theme='auto', sound=true, revision=1` → `dark` (revision passée à 2) ;
  `set_updated_at()` en `clock_timestamp()` ; triggers de propagation réécrits
  avec `clock_timestamp()` et garde `is distinct from` sur les colonnes métier
  (aucun UPDATE parent si la séance/exercice n'a pas réellement changé).

Contrôles : `tests/p1_4a_checks.sql` exécuté en lecture seule sur la base
réelle le 26/12/2026 → 7 jeux de résultats, tous `OK` (dont défaut
`'dark'::text`, `anon_can_execute = false`, `authenticated_can_execute = true`,
5 contrôles de corps `clock_timestamp()` / `is not distinct from`, 0
`client_key` NULL). Le scénario comportemental détaillé en commentaire du
fichier reste à rejouer manuellement sur une transaction annulée / base de
test (les triggers de propagation ne doivent pas contourner RLS : un enfant
appartient au même propriétaire que son parent).

### Moteur mobile (`mobile/src/sync/**` + `mobile/src/cloud/sync*`)

- **État persisté** : clé AsyncStorage `soma.sync.v1`, une entrée par compte
  (`userId`) avec `status`, `lastPulledAt`, snapshot d'empreintes
  (`settings`/`programs`/`logs`), outbox d'opérations coalescées par entité
  (`upsert`/`delete` + `version`), compteurs, erreur classée (avec entité
  bloquée), tentatives, `retryAt`, `deferredProgramKeys` et marqueurs de
  baseline (`baselineOwnerId`/`baselineEpoch`). L'état local étant partagé
  entre comptes sur l'appareil, une clé `soma.sync.device.v1` mémorise le
  propriétaire d'appareil courant et son époque : à l'activation, si le
  snapshot n'a pas été produit par la session/le propriétaire courant (ex.
  A → B → A), il est **re-base** sur l'état local courant en restaurant
  l'ancienne valeur de snapshot uniquement pour les clés présentes dans
  l'outbox du compte. Les données créées par B ne partent donc jamais vers A,
  et la file propre de A est préservée. Survit au kill.
- **Détection locale** : abonnement à `stateStore` + diff snapshot ↔ empreintes
  (`user_settings`, chaque programme personnalisé en agrégat, chaque
  `WorkoutLog`). Aucun mutateur métier touché ; la séance active
  (`ActiveWorkout`) et les sélections locales ne font jamais partie du modèle
  synchronisé.
- **Mapping** : `client_key` = id local pour `programs`, `workout_logs`,
  `program_sessions` et `program_exercises` (trim 1–64). Le push d'un
  programme est un agrégat idempotent (programme → séances → exercices dans
  l'ordre) qui adopte les lignes P1.3 sans `client_key` par nom/`exercise_id`/
  position avant de les renseigner, et marque `deleted_at` sur les lignes
  actives disparues localement. Les suppressions locales de programme/log
  poussent un tombstone `deleted_at` (ou un simple succès si la ligne n'existe
  pas côté serveur).
- **Push puis pull** : upserts idempotents ; le succès met à jour le snapshot
  local et retire l'opération seulement si sa version n'a pas changé pendant
  l'appel (une modification concurrente reste dans la file). Pull incrémental
  `updated_at > lastPulledAt` pour `user_settings`, `programs` (agrégat
  séances/exercices), `workout_logs` ; `lastPulledAt` = horodatage serveur
  capturé avant les requêtes. **Repli sans RPC serveur** : curseur =
  `max(updated_at) reçu - 1 ms` (re-lecture idempotente à la même
  milliseconde), et **inchangé** si aucune ligne n'est revenue (jamais
  d'horloge cliente qui pourrait masquer une modification distante). Premier
  pull avec un `user_settings` serveur resté au défaut historique
  `auto/true/revision 1` : les réglages locaux ne sont pas écrasés et sont
  poussés au cycle suivant. Les entités locales dirty ne sont jamais
  écrasées ; un tombstone distant retire l'entité locale si elle n'est pas
  dirty ; la sélection est réconciliée via `reconcileProgramSelection`.
  **Programme actif** : si un changement/tombstone distant concerne le
  programme de la séance active et casserait cette séance, il est mémorisé
  dans `deferredProgramKeys` et le curseur `lastPulledAt` est **clampé** (non
  avancé) ; le pull est rejoué dès que la séance active se termine et le
  changement est alors appliqué. La limite de 20 programmes personnalisés est
  tronquée explicitement au merge (pas d'erreur bloquante).
- **Déclencheurs** : démarrage si connecté, changement d'état local (debounce
  1,5 s), retour au premier plan (`AppState active`), bouton manuel
  « Synchroniser maintenant », rattrapage après connexion. Verrou : un seul
  cycle à la fois ; aucun push déclenché par un pull (les écritures de pull
  sont suppressées de la détection).
- **Erreurs / reprise** : classification `network` (hors ligne, retry),
  `auth` (RLS/session expirée), `server` (5xx/429 et codes schéma/DB
  indisponible `42703`, `42P01`, `42883`, `PGRST205`), `validation`
  (4xx/contrainte). La file n'est jamais perdue ; backoff borné 5 s / 30 s /
  2 min ; reprise au prochain déclencheur ou au timer. Une erreur de
  validation sur une entité n'empêche pas le pull ni les autres entités ;
  l'entité en cause est stockée dans l'erreur (`entity`/`entityId`), aucune
  boucle de retry/annonce automatique n'est déclenchée : **réessai manuel
  uniquement** (les déclencheurs automatiques sont ignorés tant que l'état est
  bloqué en validation). Les erreurs réseau/auth/serveur interrompent le cycle.
- **Déconnexion / suppression** : la déconnexion arrête le moteur et les
  timers, et libère le propriétaire d'appareil (`soma.sync.device.v1`) pour
  qu'une reconnexion reparte sur une baseline saine ; l'outbox et le curseur
  sont **conservés par utilisateur** (un autre compte ne les voit ni ne les
  pousse) et reprennent à la reconnexion de ce compte. La suppression de
  compte efface aussi les entrées `soma.sync.v1` de l'utilisateur (via
  `deleteOwnAccountOnServer` et `syncEngine.resetUser`) et l'ownership
  d'appareil associé.
- **UI Compte** : carte Synchronisation avec libellés « Synchronisé à
  l'instant / il y a X », « N modification(s) en attente », « Synchronisation… »,
  « Hors ligne — N en attente », « Erreur de synchronisation » (sans
  « — Réessayer », le bouton s'appelle « Synchroniser maintenant »), bouton
  manuel désactivé pendant un cycle, **boutons « Importer mes données » et
  « Supprimer mon compte » désactivés pendant un cycle**, entité bloquée
  affichée en cas d'erreur de validation (`Élément bloqué : programme « … »`,
  réglages, séance d'historique), annonces `AccessibilityInfo` non intrusives
  (succès annoncé uniquement pour un cycle manuel ; erreurs une seule fois par
  type), erreur détaillée en français. La section P1.3 « Tes données locales »
  et la suppression de compte restent intactes.

### P1.4b — conflits concurrents, tombstones, purge et collisions

Implémentation mobile livrée (`mobile/src/sync/**`, `mobile/src/cloud/syncClient.ts`,
`syncTypes.ts`, carte Synchronisation de `AccountScreen.tsx`, faux serveur
`test-utils/sync.ts`, tests `__tests__/sync/syncConflicts.test.ts` et
`__tests__/sync/syncProgramReconcile.test.ts`) et migration serveur
`20261226000005_p1_4b_conflicts.sql` **appliquée** (aucun objet 0006 nécessaire
pour les correctifs de revue P1.4b ; 0006 = P1.5, 0007 = correctif P1.5).

#### Concurrence optimiste (CAS)

- Chaque écriture passe par une méthode conditionnelle du client Supabase :
  `update(...).eq('id', id).eq('revision', expectedRevision).select('id, revision, updated_at').maybeSingle()`
  (et `eq('user_id', userId).eq('revision', ...)` pour `user_settings`). Le
  résultat est `updated: false` quand 0 ligne est affectée ; un `23505`
  (ligne `user_settings` déjà existante, ou collision d'index unique) est aussi
  traité comme un conflit à arbitrer, jamais comme une erreur bloquante.
- Le moteur mémorise dans `soma.sync.v1` (`bases`) la `revision` et
  `updated_at` de base de chaque entité (réglages, logs, agrégat programme
  avec `revision`/`updated_at`/nom/position des séances et empreinte des
  exercices). Un push réessaie au plus **4 tentatives CAS** avant de bloquer
  l'entité en validation/conflit visible (`Élément bloqué : …`, réessai
  manuel « Synchroniser maintenant »).
- **Politique déterministe par entité** (horodatage local = `updatedAt` de
  l'opération d'outbox, horodatage serveur = `updated_at` de la ligne) :
  - **Réglages / séance d'historique** : si la base n'existe pas (première
    synchro/adoption), le local est autoritaire ; si la base existe et que le
    serveur est inchangé (`revision` de base), le local est poussé ; si le
    serveur a changé concurremment, la modification la plus récente gagne
    (`updatedAt` local strictement > `updated_at` serveur), **en cas d'égalité
    le serveur gagne**. Le gagnant est aplati dans l'état local et la base est
    remise à jour ; chaque résolution incrémente `counters.conflicts` et
    `lastCycle.conflicts` (aucun écrasement silencieux).
  - **Agrégat programme** (programme + séances + exercices) : les champs et
    enfants sont arbitrés finement via la base (nom/position du programme, du
    nom/de la position des séances, empreinte des champs des exercices). Un
    champ/enfant distant inchangé cède au local ; un enfant local **non
    modifié** cède toujours à un enfant distant modifié (jamais d'écrasement
    d'un enfant distant plus récent par un enfant local non modifié) ; un
    champ modifié des deux côtés se tranche par horodatage (égalité =
    serveur) ; une suppression locale d'un enfant connu de la base est
    poussée en tombstone ; une séance/exercice distant inconnu de la base est
    adopté localement (pas de perte d'une addition concurrente). Base absente
    (première synchro, adoption P1.3) : le local est autoritaire.
  - **Créations concurrentes à ids déterministes** (`session-2`, `ex-2`) :
    même `client_key` + même nom (séance) ou même `exercise_id` (exercice) →
    même entité créée des deux côtés (`conflicts += 1`, arbitrage par
    horodatage, égalité = serveur). Même `client_key` avec des noms de séance
    différents ou des `exercise_id` différents → deux entités distinctes
    conservées : celle du serveur garde la clé, la locale est re-clée de façon
    déterministe (`session-2~2`, `ex-2~2`, bornée à 64 caractères) et insérée,
    conflit compté ; les noms de séance restent uniques via le suffixe.
  - **Tombstone distant** (`deleted_at` non NULL) : gagne **toujours** sur une
    édition locale, y compris si le serveur est édité concurremment, et même
    si le tombstone a déjà été purgé (base ou marqueur `syncedPrograms`/
    `syncedLogs` présent + ligne serveur absente = suppression distante
    gagnante : le local, la base et l'opération sont retirés, conflit compté).
    **Exception** : un programme dont la séance est active est différé
    (`deferredProgramKeys`, curseur `lastPulledAt` non avancé). Cela vaut aussi
    pour une **suppression locale** pendant la séance : le pull conserve la clé
    différée tant que l'opération `program:<key>` est en outbox et que
    `active.programId === key`, ce qui évite toute boucle de `followup`. Quand
    `active` repasse à `null`, le moteur déclenche immédiatement un cycle qui
    applique le tombstone/la mise à jour en attente, retire le programme local
    et réconcilie la sélection.
  - **Programme sans séance restante** : si tous les tombstones distants de
    séances épuisent le programme local, le plan de réconciliation renvoie
    `deleteProgram: true` (`conflicts >= 1`) et le moteur pousse un tombstone
    programme puis retire le programme local (différé si la séance active est
    concernée).
  - **Non-résurrection** : une ligne supprimée (`deleted_at` ou purgée) n'est
    jamais recréée par un outbox local portant le même `client_key` ; la
    suppression distante gagne, l'opération et l'entité locale sont retirées
    (pas de blocage : l'utilisateur doit créer une nouvelle entité avec une
    nouvelle clé). Les marqueurs `bases.syncedPrograms` / `bases.syncedLogs`
    sont posés au pull et au push réussi et survivent à l'effacement de la base
    après push (même si le pull suivant échoue). Une suppression locale pousse
    un tombstone uniquement si la ligne existe (idempotent sinon) et gagne
    toujours sur une édition distante concurrente (retry CAS borné).

#### Contraintes uniques, noms de séance et quotas

- **Nom de séance unique par programme** (`lower(btrim(name))`) : les
  sessions finales sont triées par `client_key` croissant ; la première garde
  le nom, les collisions reçoivent un suffixe déterministe ` (2)`, ` (3)`…
  (y compris au-delà de 999 : ` (1000)`, ` (1001)`…) en tronquant à 60
  caractères, sans dépendre de l'horloge. Les renommages serveur sont ordonnés
  pour éviter une collision transitoire d'index unique ; le local est aligné
  sur le nom canonique. Conflit compté.
- **`exercise_id` unique par séance** : deux lignes ajoutées concurremment
  avec le même exercice du catalogue sont fusionnées en une seule ligne de
  `client_key` canonique = min lexicographique des deux clés (ou la clé locale
  pour une ligne héritée sans `client_key`), contenu tranché par la même règle
  d'horodatage. Pas de doublon, convergence des deux appareils.
- **`client_key`** : l'appariement se fait d'abord par `client_key`, puis par
  nom/`exercise_id`/position uniquement pour les lignes héritées sans
  `client_key` (P1.3). Une course d'insertion (`23505`) relance la
  réconciliation (bornée par les 4 tentatives CAS).
- **Quotas 10 séances / 15 exercices / 20 programmes** : la réconciliation
  plafonne les séances d'un programme à 10 et les exercices d'une séance à 15
  en privilégiant les lignes déjà présentes côté serveur ; les créations
  locales en trop sont écartées avec `conflicts += 1` (pas de `23514`
  bloquant). Un `23514` renvoyé par une course entre relecture et insertion
  est traité comme `23505` (relance bornée de la réconciliation). Pour un
  21e programme actif (limite 20), l'insertion renvoie une erreur de conflit
  explicite (`SYNC_ERROR_MESSAGES.conflict`, entité bloquée visible).

#### Tombstones, rétention et purge

- **Rétention : 30 jours** (`TOMBSTONE_RETENTION_DAYS` côté mobile,
  `p_retention_days default 30` côté RPC, bornes 1–3650).
- **Serveur** : le moteur appelle `soma_purge_tombstones(30)` en fin de pull
  (best-effort ; silencieusement ignorée si la RPC n'existe pas avant 0005 ou
  en cas d'erreur passagère). La RPC supprime physiquement, pour
  `auth.uid()` uniquement, les `program_exercises`, `program_sessions`,
  `programs` (cascade) et `workout_logs` dont `deleted_at < now() - 30 j`.
  Aucune tâche planifiée serveur n'est créée : la purge s'active à chaque
  synchro d'un appareil connecté.
- **Local** : après pull/push réussi, les entrées de snapshot/base/marqueurs
  orphelines (absentes du modèle local et de l'outbox) sont purgées. Si
  `lastPulledAt` est antérieur de plus de 30 jours à l'**heure serveur**
  (`soma_sync_server_time`), le pull est **complet** (`since = null`, mode
  *purge recovery*) : toute entité synchronisée absente du serveur est retirée
  localement (non dirty comme dirty, cette dernière comptant un conflit et
  vidant l'opération d'outbox). Si la RPC d'horodatage serveur est absente ou
  en erreur, le mode *purge recovery* est **désactivé** (pull incrémental
  `since = lastPulledAt`, aucune comparaison avec l'horloge cliente). Conséquence :
  un appareil resté hors ligne plus de 30 jours fait un re-pull complet et ne
  peut pas ressusciter une entité supprimée puis purgée.
- **UI** : la carte Synchronisation affiche « N conflit(s) arbitré(s) lors de
  la dernière synchronisation » dès que `lastCycle.conflicts > 0` (libellé
  neutre, aucune annonce vocale supplémentaire ; le compteur disparaît après
  un cycle sans conflit). `counters.conflicts` reste un cumul à vie persisté
  (plusieurs arbitrages par cycle, retries CAS, purge recovery) destiné à
  l'état/logs, pas à l'affichage ; une entité irrésolue reste affichée comme
  « Élément bloqué : … » avec le bouton « Synchroniser maintenant ».

#### Limites restantes (P1.4b)

- La purge serveur n'est déclenchée que par un client connecté (pas de cron
  pg_cron) ; un tombstone peut donc dépasser 30 jours tant qu'aucun appareil
  ne synchronise.
- L'arbitrage par horodatage compare l'horloge locale de mutation (outbox) à
  `updated_at` serveur ; une horloge cliente très décalée peut faire gagner le
  serveur (ou l'inverse) — choix documenté, l'égalité donne toujours le
  serveur. Les enfants de programme sont en revanche protégés par la détection
  « local non modifié » (empreintes de base), indépendante de l'horloge.
- Le push d'un agrégat programme relit l'agrégat serveur avant d'appliquer
  les écritures conditionnelles sur les révisions observées (la base sert à
  détecter les changements concurrents et à arbitrer) ; les courses entre la
  relecture et l'écriture sont détectées par le CAS (`updated: false`) et
  relancées dans la limite de 4 tentatives.
- Pas de pagination explicite du pull (volumes personnels attendus < limite
  PostgREST) ; les programmes distants au-delà de la limite de 20 programmes
  actifs sont écartés au merge. Les triggers de propagation ajoutent des
  UPDATE parents uniquement quand l'enfant a réellement changé (garde 0004).

## P1.5 — consentements, export et pages légales (0006 et 0007 appliquées)

- **Migration `migrations/20261226000006_p1_5_consents_export.sql` (APPLIQUÉE)** :
  - `consents.revoked_at timestamptz` nullable (date de retrait, heure serveur) ;
  - RPC `public.soma_accept_consent(p_type text, p_version text, p_document_url text default null)`
    (`returns void`, `security definer`, `search_path = ''`) : valide `auth.uid()`,
    type (1–64), version (1–32), URL (≤ 2048, `^https?://`), puis
    `insert … on conflict (user_id, type, version) do update set granted_at = clock_timestamp(), revoked_at = null, document_url = excluded.document_url` ;
  - RPC `public.soma_revoke_consent(p_type text, p_version text default null)`
    (`returns integer`, `security definer`, `search_path = ''`) : pose
    `revoked_at = clock_timestamp()` sur les lignes actives de `auth.uid()`
    pour le type (et la version si fournie), retourne le nombre de lignes ;
  - `EXECUTE` réservé à `authenticated` et `service_role` (`public`/`anon` révoqués) ;
  - policies et privilèges directs de `consents` inchangés (append-only :
    `SELECT` + `INSERT` seulement pour `authenticated`).
- **Correctif `migrations/20261226000007_p1_5_fixes.sql` (appliqué et vérifié)** :
  - `soma_accept_consent` révoque d'abord les versions antérieures encore actives
    du même type (`version <> v_version and revoked_at is null`) puis upsert la
    version acceptée : accepter une nouvelle version ne laisse aucune ancienne
    version active, y compris en cas de refus ultérieur d'une version suivante ;
  - `soma_revoke_consent(p_type, p_version default null)` : `p_version = null`
    révoque toutes les versions actives du type (le mobile appelle désormais
    toujours le retrait sans version) ; `updated = 0` est traité comme « aucune
    version active côté serveur » ;
  - signatures, `search_path`, privilèges et policies inchangés.
- **Côté mobile** (`mobile/src/legal/**`, `mobile/src/cloud/**`, `mobile/src/sync/**`, `mobile/src/screens/**`) :
  accord local `soma.consent.v1` + envoi `insertConsent` (RPC 0006/0007, repli
  sur `insert into consents` P1.1 uniquement si la RPC est absente —
  `42883`/`PGRST202`/404/« could not find the function » — `23505` traité comme
  déjà enregistré) ; retrait local + `revokeConsent(type, null)` (toutes versions
  actives ; preuve locale conservée et resynchronisée plus tard si le serveur
  échoue) ; **resynchronisation de l'accord ou du retrait en attente** au
  démarrage, au retour au premier plan et avant le push du `SyncEngine`
  (`activateForCurrentSession` + début de cycle) ; **vérification de l'état
  serveur** (`consents.revoked_at`) avant chaque cycle : un retrait fait sur un
  autre appareil marque la preuve locale `revoked`, déconnecte la session
  (clearLocalSession) et refuse le cycle sans push/pull. L'export cloud lit
  `user_settings`, `programs` (agrégat), `workout_logs` et `consents`
  (`select *` pour tolérer l'absence de `revoked_at` avant 0006) et n'est
  inclus que si connecté **et** consenti (`cloud.status = no_consent` sinon).
- **Contrôles** : `tests/p1_5_checks.sql` corrigé (détection `search_path` via
  `proconfig`, arguments par défaut vérifiés) et exécuté en lecture seule sur la
  base réelle : les 8 contrôles passent après application de 0007, ainsi que le
  scénario multi-versions (accord v1 → accord v2 révoque v1 → retrait sans
  version → ré-accord).
- **Contrôles après 0007** : rejouer `tests/p1_5_checks.sql` (les 8 contrôles
  `OK`) et le scénario commenté (accord → retrait → ré-accord → isolation A/B).
  Les placeholders légaux `[À COMPLÉTER : …]` dans `privacy.html` /
  `mentions-legales.html` restent à renseigner par l'utilisateur.

## P3.1 — rappels de séance sur `user_settings` (0008 appliquée)

Migration `migrations/20261226000008_p3_reminders.sql` (idempotente,
transactionnelle, `notify pgrst, 'reload schema';`), **appliquée et vérifiée** :

- **Colonnes ajoutées à `user_settings`** (`timezone text` existait déjà
  depuis 0001 et sert de fuseau IANA des rappels, `NULL` = fuseau de
  l'appareil côté mobile) :
  - `reminders_enabled boolean not null default false` ;
  - `reminder_days smallint[] not null default '{}'::smallint[]` (jours ISO
    0 = lundi … 6 = dimanche) ;
  - `reminder_time text not null default '18:00'` (`HH:MM`, 24 h) ;
  - `reminder_program_id text` (identifiant local `full-body-maison` ou
    programme personnalisé, 1–64 après trim, `NULL` = séance suggérée) ;
  - `reminder_session_id text` (séance du programme, 1–64, `NULL` = séance
    suivante ; exige `reminder_program_id` non `NULL`).
- **Contraintes — périmètre réel** : jours ⊆ {0…6} et ≤ 7 éléments ;
  `reminders_enabled` exige au moins un jour ; heure au format
  `^([01][0-9]|2[0-3]):[0-5][0-9]$` ; identifiants 1–64 après trim ; cohérence
  cible (`reminder_session_id is null or reminder_program_id is not null`).
  Ajout idempotent via blocs `DO` / `pg_constraint`. **Non couvert par SQL**
  (validé côté mobile par Zod/domaine, et documenté/contrôlé comme tel dans
  `tests/p3_checks.sql` contrôle 7) : jours dédupliqués et triés, séance `A`/`B`
  uniquement pour le programme préréglé `full-body-maison` (une valeur `C`
  passerait la contrainte SQL), fuseau réellement IANA (`timezone` reste borné
  en longueur 1–64 depuis 0001), existence du programme/séance personnalisée
  (données locales).
- **Rétrocompatibilité** : anciens clients (`theme/sound` seuls) → DEFAULT à
  l'insertion, colonnes conservées lors d'un UPDATE partiel, lecture
  inchangée. Lignes existantes : colonnes remplies avec les défauts
  (rappels désactivés, aucun jour, 18:00, fuseau `NULL`).
- **Mobile** (`src/domain/reminders.ts`, `src/sync/syncMapping.ts`,
  `src/cloud/syncClient.ts`, `src/sync/syncMerge.ts`) : les réglages rappels
  entrent dans l'empreinte `settings` synchronisée (`pushUserSettings` /
  `pullUserSettings`) ; le pull lit les nouvelles colonnes et retombe sur un
  `select` sans ces colonnes si le serveur renvoie une colonne inconnue
  (`42703`/`PGRST204`) ; le push retombe sur `theme/sound/timezone` si les
  colonnes manquent. Une ligne serveur par défaut de révision 1 n'écrase pas
  des rappels locaux non désactivés au premier alignement (les rappels locaux
  sont poussés) ; un réglage distant plus récent (révision > 1) s'applique.
  Aucun changement de RLS/policies : `user_settings` reste limité au
  propriétaire (`auth.uid() = user_id`) et `anon` n'a aucun accès.
- **Client legacy / serveur sans 0008** : le pull expose
  `remindersSupported: false` quand le `select` complet échoue (`42703` /
  `PGRST204`) et retombe sur le `select` historique ; le push renvoie aussi
  `remindersSupported: false` quand l'insert/update complet retombe sur
  `theme/sound/timezone`. Dans `syncMerge`, si non supporté : `current.reminders`
  est conservé tel quel et les rappels sont **exclus** de l'empreinte/snapshot
  comparé (`sync.settingsRemindersSupported = false`) ; dans
  `pushSettingsOperation`, un push legacy ne marque pas les rappels comme
  synchronisés (le snapshot reste limité à theme/sound/fuseau). Quand 0008
  devient disponible (`wasRemindersUnsupported`), des rappels locaux non
  désactivés ne sont pas écrasés par les défauts de migration (révision 1 ou
  serveur qui vient d'être migré) et sont poussés.
- **Contrôles** : `tests/p3_checks.sql` (7 contrôles en lecture seule) est à
  rejouer sur le projet Soma `oxxdlmnhbnbvdblyafxx` (attendu : 7 `OK`) ainsi que
  le scénario commenté dans une transaction annulée. Ne pas utiliser le MCP
  local (CinéLyon). Aucune nouvelle migration n'est nécessaire.

## État et ré-application

Projet cible : **`oxxdlmnhbnbvdblyafxx`** —
`https://oxxdlmnhbnbvdblyafxx.supabase.co`. Dashboard :
`https://supabase.com/dashboard/project/oxxdlmnhbnbvdblyafxx`.

> **Interdit** : appliquer sur `nnudgmytwfmxsdwectzf` (CinéLyon production) ou
> avec le MCP actuellement configuré qui pointe dessus. Avant toute action,
> vérifier que la cible est bien le projet Soma (référence projet dans l'URL du
> Dashboard / `supabase projects list`).

La migration `migrations/20261225000001_soma_initial_schema.sql` est **déjà
appliquée** sur le projet Soma `oxxdlmnhbnbvdblyafxx` (vérifications en tête de
document) et enregistrée dans `supabase_migrations.schema_migrations`.

### Future migration — CLI Supabase

Pour une future migration : ajouter le fichier SQL dans `supabase/migrations/`,
puis depuis la racine du dépôt (le mot de passe base étant renseigné dans
`.env` racine, ignoré par git — ne jamais afficher ces variables) :

```bash
npx supabase@latest db push --remote="$DATABASE_URL" --yes
```

La commande applique les migrations en attente et les enregistre dans
`supabase_migrations.schema_migrations`. Contrôler ensuite que
`db push --dry-run` répond « Remote database is up to date ». Le MCP local
reste limité à CinéLyon : ne pas l'utiliser pour Soma.

### Application manuelle — Dashboard SQL Editor (projet Soma)

Pour les cas manuels (ou si la CLI n'est pas disponible) :

1. Ouvrir le projet Supabase **Soma** (`oxxdlmnhbnbvdblyafxx`) → SQL Editor →
   New query.
2. Coller l'intégralité du fichier de migration (celui-ci contient
   `begin; … commit;` et `notify pgrst, 'reload schema';`) et exécuter.
3. Enregistrer la migration dans l'historique (voir ci-dessous), puis lancer
   `tests/p1_1_rls_checks.sql` et `tests/p1_3_checks.sql` (lecture seule).

En local, si un jour Docker/CLI sont disponibles :

```bash
supabase start
supabase db reset        # rejoue toutes les migrations dans l'ordre, dont 20261225000001
# ou, sur une base locale déjà démarrée :
supabase migration up
```

## Variables d'environnement

- **`.env` racine** (ignoré par git, jamais suivi ni exposé au client) : secrets
  **serveur uniquement** — `SUPABASE_PROJECT_REF`, `SUPABASE_URL`,
  `SUPABASE_ANON_KEY`, `SUPABASE_PUBLISHABLE_KEY`,
  `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SECRET_KEY`, ainsi que `DATABASE_URL` /
  `SUPABASE_DB_PASSWORD` (renseignés localement pour les migrations CLI, jamais
  affichés). Voir `.env.example` racine (placeholders uniquement).
- **`mobile/.env`** (ignoré par git) : variables `EXPO_PUBLIC_*` **publiques
  uniquement** — `EXPO_PUBLIC_SUPABASE_URL` et
  `EXPO_PUBLIC_SUPABASE_ANON_KEY` (clé anon JWT, remplaçable à terme par une
  clé `sb_publishable_…`). Jamais de clé `service_role` / secret dans l'app.
  Voir `mobile/.env.example`.
- **`.env.example`** (racine et `mobile/`) : placeholders uniquement, versionnés.
  Il documente aussi les **noms** des secrets Edge Function du coach IA
  (`GROQ_API_KEY`, `NVIDIA_NIM_API_KEY`, `GROQ_MODEL`, `NVIDIA_NIM_MODEL`
  et `AI_IP_HASH_SECRET` optionnels) sans aucune valeur : ils se posent
  uniquement via
  `npx supabase@latest secrets set ... --project-ref oxxdlmnhbnbvdblyafxx`.
- **`.vercelignore`** (racine) : exclut `.env` et `.env.*` du déploiement Vercel
  de la PWA.

## Configuration Auth P1.2 (code OTP à 6 chiffres)

L'application utilise `supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: true } })`
puis `verifyOtp({ email, token, type: 'email' })`. **Par défaut, le modèle
« Magic Link » de Supabase envoie un lien (`{{ .ConfirmationURL }}`), pas un
code à 6 chiffres** : sans la configuration ci-dessous, la connexion Compte
échouera (le message reçu ne contient aucun code).

Ces réglages se font **manuellement dans le Dashboard** du projet **Soma
`oxxdlmnhbnbvdblyafxx`**
(`https://supabase.com/dashboard/project/oxxdlmnhbnbvdblyafxx`) : aucun
Personal Access Token Management n'est configuré sur cette machine et le MCP
Supabase local pointe sur CinéLyon (interdit pour Soma). Aucune migration SQL
n'est nécessaire pour l'Auth.

### 1. Modèle d'e-mail avec `{{ .Token }}`

Dashboard → **Authentication → Emails** (ou **Email Templates**) :

1. Ouvrir le modèle **Magic Link** (et, selon le parcours de création de
   compte, **Confirm signup** / **Email OTP** s'il est proposé séparément).
2. **Retirer** le lien magique `{{ .ConfirmationURL }}` (l'app n'utilise pas
   de deep link : `detectSessionInUrl: false`).
3. Inclure le code à 6 chiffres `{{ .Token }}` dans l'objet, le texte et le
   HTML. Exemple d'objet : `Code de connexion Soma`.
4. Exemple de contenu **texte** :

```text
Ton code de connexion Soma : {{ .Token }}

Ce code expire dans 10 minutes. Ne le partage avec personne.
Si tu n'es pas à l'origine de cette demande, ignore cet e-mail.
```

5. Exemple de contenu **HTML** (code lisible, sans lien) :

```html
<p>Bonjour,</p>
<p>Ton code de connexion Soma est :</p>
<p style="font-size: 28px; font-weight: 700; letter-spacing: 6px">{{ .Token }}</p>
<p>Ce code expire dans 10 minutes. Ne le partage avec personne.</p>
<p>Si tu n'es pas à l'origine de cette demande, ignore cet e-mail.</p>
```

6. Enregistrer, puis vérifier en demandant un code depuis l'écran
   **Progrès → Réglages → Compte** sur l'appareil : l'e-mail doit contenir
   6 chiffres et non un bouton/lien de confirmation.

### 2. Durée d'expiration OTP

Dashboard → **Authentication → Providers → Email** (ou
**Authentication → Settings → Auth settings**, selon l'interface) :
régler **Email OTP Expiration** sur **300 à 600 secondes** (5 à 10 minutes).
Valeur conseillée : **600 s** (10 minutes), cohérente avec l'exemple de
modèle ci-dessus. Ne pas laisser une durée très longue (sécurité) ni trop
courte (l'utilisateur doit avoir le temps de relever l'e-mail).

### 3. Limites de débit Auth (Dashboard → Authentication → Rate Limits)

Valeurs conseillées pour un usage personnel (à ajuster si l'IP partagée
gêne) :

| Limite | Valeur conseillée | Remarque |
| --- | --- | --- |
| E-mails envoyés par heure (par compte / e-mail) | **3 à 5 / h** | Le défaut Supabase est souvent plus bas (2 / h) ; ne pas monter trop haut. |
| Vérifications de jeton / OTP par heure (par IP et compte) | **10 à 20 / h** | Freine le bruteforce du code à 6 chiffres. |
| Inscriptions (Sign ups) par heure par IP | **5 à 10 / h** | `shouldCreateUser: true` crée le compte au premier code ; limite les comptes jetables. |
| Envois / requêtes Auth par IP | garder les valeurs par défaut ou **10 à 20 / h** | À durcir si abus constaté dans les logs Auth. |

Le client applique en plus un **cooldown de 60 s** après un envoi réussi et
réutilise le délai renvoyé par Supabase (`retryAfterSec`) après un **429** :
c'est un confort d'interface, **pas une barrière de sécurité** — les limites
serveur du Dashboard restent la référence.

Si des limites plus fines par compte/IP sont nécessaires (anti-abus,
CAPTCHA Turnstile/hCaptcha, quotas applicatifs), prévoir côté serveur un
**hook / proxy Edge Function** autour de l'envoi OTP (clé `service_role`
uniquement côté serveur, jamais dans l'app) ; ce n'est pas implémenté en
P1.2 et le CAPTCHA est prévu en P5.1. Les limites Dashboard suffisent pour
démarrer.

### 4. Prérequis dev build (`expo-secure-store`)

La session Auth est stockée dans **`expo-secure-store`** (hors AsyncStorage)
et le plugin `expo-secure-store` a été ajouté à `mobile/app.json`. Expo Go
inclut le module, mais un **dev build déjà installé** doit être régénéré par
l'utilisateur après cette modification :

```bash
cd mobile
npx expo prebuild --no-install
npx expo run:ios --device   # ou npx expo run:android --device
```

Sans re-prebuild, un ancien dev build peut ne pas embarquer le module natif
SecureStore. Aucun build n'est lancé par un agent.

## Enregistrer la migration dans `supabase_migrations.schema_migrations`

- La migration initiale y est déjà enregistrée : ligne
  `20261225000001 soma_initial_schema` (vérifiée après application).
- Avec `supabase db push` / `supabase migration up` / MCP `apply_migration`,
  l'enregistrement est normalement fait par l'outil : vérifier simplement la
  ligne `version = '20261225000001'` (ou la version de la nouvelle migration).
- Après une application manuelle (Dashboard SQL Editor ou `execute_sql`), faire :

```sql
insert into supabase_migrations.schema_migrations (version, name)
values ('20261225000001', 'soma_initial_schema')
on conflict (version) do nothing;

notify pgrst, 'reload schema';
```

Cela évite qu'un `supabase db push` ultérieur rejoue la migration (elle est
idempotente, mais l'historique doit rester exact). Si le schéma
`supabase_migrations` n'existe pas encore, passer par la CLI ou créer la table
selon la documentation Supabase.

### Recharger PostgREST

Le cache de schéma PostgREST est rechargé :

- automatiquement par la commande `notify pgrst, 'reload schema';` présente en
  fin de migration (exécutée dans la même transaction) ;
- ou manuellement après une modification hors migration :

```sql
notify pgrst, 'reload schema';
```

## Contrôles et tests RLS

- `tests/p1_1_rls_checks.sql` : 12 requêtes `SELECT` en lecture seule
  (existence + RLS, absence P4/P5, policies, comptage, policies anon,
  15 triggers attendus, définitions, fonctions + `search_path` + EXECUTE,
  index, contraintes, privilèges par rôle, commentaires). La checklist est en
  tête de fichier.
- Le scénario RLS à deux comptes A/B, `anon` et `service_role` est en
  commentaire en fin de fichier. Il reste à rejouer sur une base de **test**
  (ou dans une transaction `begin; … rollback;`) sur le schéma appliqué : A ne
  lit/écrit jamais les lignes de B, `anon` est refusé, `service_role` passe, la
  suppression `auth.users` cascade partout.
- La migration a été appliquée le 25/12/2026 sur le projet Soma distant et les
  contrôles post-application listés en tête (tables, RLS, policies, triggers,
  `anon`/`service_role`, historique) sont passés. `tests/p1_1_rls_checks.sql`
  et le scénario A/B n'ont pas encore été exécutés ; aucune base locale/Docker
  n'est disponible à ce jour.

## Ce qui reste pour P1.2 à P1.5

- **P1.2 — Authentification optionnelle par code e-mail (OTP)** : pas de
  changement de schéma prévu côté `public` (Supabase Auth gère `auth.users`,
  le trigger crée `profiles`/`user_settings`). Côté app : mode local par
  défaut, session dans `expo-secure-store`, écran Compte et cooldown 60 s
  livrés. **Reste à faire manuellement dans le Dashboard** : configuration
  Auth OTP décrite ci-dessus (modèle « Magic Link » avec `{{ .Token }}`,
  expiration 300–600 s, limites de débit), puis re-prebuild du dev build pour
  `expo-secure-store`. Limitation serveur plus fine par IP/compte : optionnelle
  (hook / Edge Function), non implémentée en P1.2.
- **P1.3 — Liaison local → compte et suppression** : migrations SQL (`0001` et
  `0002` appliquées) et module mobile `src/cloud/**` livrés (import idempotent
  réglages/programmes/séances/exercices/logs avec `client_key`, suivi local par
  utilisateur `soma.account.link.v1`, écran Compte avec compteurs/statut/
  confirmation et retours dans chaque carte, suppression de compte via RPC
  `delete_own_account()` puis purge session/état local, purge de l'état de
  synchronisation `soma.sync.v1` du compte supprimé). La RPC supprime déjà
  `consents` et prévoit les tables P4/P5 ; **seule la saisie des consentements**
  (écran/insertion dans `consents`, P1.5) reste à venir, ainsi que la
  finalisation des colonnes/cascades P4/P5 dans leurs lots dédiés. **Reste
  aussi** : lancer `tests/p1_3_checks.sql` et dérouler le test RPC post-
  application si ce n'est pas déjà fait.
- **P1.4a — Synchronisation offline-first** : livré côté mobile (moteur
  `src/sync/**`, client `src/cloud/syncClient.ts`, UI Compte, tests Jest/RNTL
  avec faux serveur en mémoire) et corrigé après revue (isolation par compte
  via re-base de snapshot/propriétaire d'appareil, réglages par défaut,
  curseur sans RPC, programme actif différé, validation bloquée manuelle,
  boutons désactivés pendant un cycle, annonces non intrusives). Le correctif
  `20261226000004` est appliqué et vérifié, et `tests/p1_4a_checks.sql` passe
  en lecture seule sur la base réelle (7/7 jeux `OK`) ; **reste** seulement à
  rejouer manuellement le scénario comportemental commenté (transaction
  annulée / base de test).
- **P1.4b — Conflits et tombstones** : livré côté mobile (CAS
  `revision`/`updated_at` par entité, fusion fine de l'agrégat programme,
  tombstones distants prioritaires sans résurrection avec marqueurs
  `syncedPrograms`/`syncedLogs`, purge serveur 30 jours via RPC + purge
  locale/reprise complète conditionnée à l'horloge serveur, renommage suffixé
  déterministe des séances, créations concurrentes à ids déterministes
  `session-2`/`ex-2` fusionnées ou re-clées, fusion des `exercise_id`
  concurrents, plafonnement des quotas 10/15 sans `23514` bloquant, tombstone
  programme si plus aucune séance, déblocage des programmes différés sans
  boucle de `followup`, affichage du nombre de conflits du dernier cycle, tests
  deux appareils + tests purs `uniqueSessionName`/`reconcileProgramAggregate`).
  Migration `20261226000005` **appliquée** ; aucun objet 0006 nécessaire pour
  P1.4b (0006 = P1.5) : reste à exécuter `tests/p1_4b_checks.sql` et rejouer le
  scénario commenté (transaction annulée / base de test).
- **P1.5 — Consentement, export et pages légales** : **livré côté mobile et
  pages HTML** (`privacy.html`, `mentions-legales.html` à la racine, liens dans
  la PWA, README racine) : écran de consentement (acceptation locale + serveur,
  refus = suppression du compte côté serveur si possible + mode local, retrait
  multi-versions = enregistrement + déconnexion + synchro suspendue,
  resynchronisation hors ligne et détection de retrait multi-appareils), export
  JSON local/cloud avec preuve de consentement, partage puis suppression du
  fichier temporaire, copie JSON (`expo-clipboard`), effacement local sans
  tombstones, section Confidentialité dans Compte et route `/privacy` avec
  mentions légales intégrées, durées de conservation par table, sous-traitants
  et transferts documentés. **Migrations appliquées** : `0001` à `0008` sur le
  projet Soma `oxxdlmnhbnbvdblyafxx` (dont `20261226000007_p1_5_fixes.sql` et la
  migration P3 `0008`), avec `tests/p1_5_checks.sql` et `tests/p3_checks.sql` à
  rejouer en lecture seule. Renseigner aussi les placeholders
  `[À COMPLÉTER : …]` (éditeur, e-mail de contact) dans les deux pages HTML.

## P5 — coach IA musculation (0011 appliquée, 0012 préparée, Edge Function non déployée)

Décisions actées : fournisseurs **Groq** (prioritaire) puis **NVIDIA NIM**
(bascule automatique), offres gratuites uniquement, appelés **uniquement depuis
l'Edge Function Supabase `ai-coach`** qui garde les clés côté serveur
(`GROQ_API_KEY`, `NVIDIA_NIM_API_KEY` en secrets Edge Function ; aucune clé
dans l'app ni dans le dépôt). Coach réservé aux comptes connectés avec
consentement actif `privacy_policy` `v1-2026-12-26` (aligné P1.5/P4). Aucune
dépense, aucun paywall, aucun IAP.

### Migration `20261226000011_p5_ai_coach.sql` (APPLIQUÉE) et correctifs `20261226000012_p5_fixes.sql` (PRÉPARÉS, NON APPLIQUÉS)

- **Tables** : `ai_conversations` (`id`, `user_id` → `auth.users` cascade,
  `title` 1–80, `created_at`, `updated_at`, `deleted_at` tombstone), `ai_messages`
  (`id`, `conversation_id` → `ai_conversations` cascade, `user_id`, `role`
  `user`/`assistant`, `content` 1–8000, `metadata` jsonb objet ≤ 8 Ko pour la
  proposition de séance structurée, `created_at`), `ai_usage` (PK
  `(user_id, usage_date)`, `message_count`), `ai_ip_usage` (PK
  `(ip_hash, usage_date)` où `ip_hash` = empreinte HMAC-SHA256 hex 64,
  `request_count`).
- **RLS / privilèges** : `anon` aucun accès ; `authenticated` : SELECT sur ses
  conversations/messages/quota et DELETE sur ses conversations uniquement
  (messages en cascade), aucune écriture directe (les insertions passent par
  l'Edge Function avec `service_role` après vérification JWT + consentement +
  quota) ; `service_role` : tout. Trigger `trg_ai_conversations_updated_at`
  (`set_updated_at()`).
- **RPC** (`security definer`, `search_path = ''`) :
  - `soma_ai_consume_quota(p_limit integer default 20)` → jsonb
    `{allowed, used, limit, remaining, date, reset_at}` : `auth.uid()`, jour
    UTC, incrément atomique plafonné (`message_count < v_limit`), bornes 1–100,
    purge **globale** (0012) `delete from public.ai_usage where usage_date <
    v_day - 30` (index `ai_usage_usage_date_idx`). EXECUTE `authenticated` +
    `service_role`.
  - `soma_ai_refund_quota(p_user_id uuid)` (0012 ; remplace l'ancienne
    surcharge `soma_ai_refund_quota()` qui était appelable par `authenticated`
    et permettait de contourner le quota) → jsonb `{used, date}` : décrémente
    (jamais < 0) le quota du jour du compte `p_user_id` ; `p_user_id` requis
    (SQLSTATE `22023`). **EXECUTE `service_role` uniquement** (`revoke all ...
    from public, anon, authenticated`), appelée par l'Edge Function après échec
    de tous les fournisseurs.
  - `soma_ai_consume_ip_quota(p_ip_hash text, p_limit integer default 60)` →
    jsonb `{allowed, used, limit, date}` : empreinte HMAC-SHA256 hex 64
    validée, borne 1–1000, purge **globale** (0012) `delete from
    public.ai_ip_usage where usage_date < v_day - 30` (index
    `ai_ip_usage_usage_date_idx`). EXECUTE **`service_role` uniquement**.
- **Suppression RGPD / conservation** : `delete_own_account()` est redéfinie
  (0011) pour purger explicitement `ai_messages` (par `user_id` ou via les
  conversations de l'utilisateur), `ai_conversations`, `ai_usage`, en plus des
  tables P1/P4, avant `auth.users`. `ai_ip_usage` n'est pas liée au compte
  (empreinte HMAC) et est purgée **globalement** au-delà de 30 jours glissants
  par la RPC de quota IP (0012) ; `ai_usage` est purgé globalement au-delà de
  30 jours et supprimé avec le compte. Les conversations/messages IA sont
  inclus dans l'export JSON du compte (`fetchExportData`, RLS propriétaire).
- **Contrôles** : `tests/p5_checks.sql` (8 contrôles en lecture seule) affiche
  `A_APPLIQUER_0011` avant 0011 ; sur la base actuelle (0011 appliquée, 0012
  non appliquée) les contrôles 1, 2, 3, 4, 7, 8 sont `OK` et 5, 6 affichent
  `A_APPLIQUER_0012` ; après 0012 + rejeu idempotent, les 8 sont `OK`. Le
  scénario comportemental (isolation A/B, refus des écritures directes, 21e
  message `quota_exceeded`, remboursement `service_role` seul, quota IP, purge
  globale 30 jours, `delete_own_account`) est commenté en tête du fichier.

### Edge Function `ai-coach` (code prêt, NON déployée)

Détail complet dans `functions/ai-coach/README.md`. Points clés :

- `POST /functions/v1/ai-coach`, JWT Supabase vérifié (vérification JWT de la
  plateforme conservée : **jamais** `--no-verify-jwt`) puis `auth.getUser`,
  consentement `consents` actif vérifié, quota compte (20/jour) + quota IP
  secondaire (60/24 h UTC, empreinte **HMAC-SHA256** de l'IP avec
  `AI_IP_HASH_SECRET` ou à défaut la clé service_role ; IP lue via
  `cf-connecting-ip` / `x-real-ip` / **dernier** maillon `x-forwarded-for`),
  corps ≤ 24 Ko, message ≤ 2000, contexte borné, réponse ≤ 4000, `max_tokens`
  900, historique limité à 8 messages.
- Groq → NVIDIA NIM : bascule sur erreur HTTP (dont 429), timeout 15 s, réseau
  ou sortie JSON inexploitable. Si les deux échouent : HTTP 503
  `provider_unavailable`, quota remboursé via
  `serviceClient.rpc('soma_ai_refund_quota', { p_user_id })` (`{ error }`
  contrôlé, `refund_failed` journalisé, une nouvelle tentative), repli UI vers
  la création manuelle.
- Codes d'erreur : `invalid_request` (400/405/413), `unauthorized` (401),
  `consent_required` (403), `conversation_not_found` (404), `quota_exceeded`
  (429 + `quota`), `rate_limited` (429 + `retryAfterSec` jusqu'à minuit UTC),
  `provider_unavailable` (503), `server_error` (500).
- Anti-injection : données utilisateur encadrées (`<donnees_utilisateur>`,
  `<message_utilisateur>`, `<echange_precedent>`), délimiteurs neutralisés,
  consigne système explicite, sortie JSON stricte validée Zod (serveur) puis
  Zod + catalogue local (app). Proposition de séance : `type:
  'program_session_proposal'`, `name`, `exercises[{exerciseId, sets, reps,
  rest}]`, IDs du catalogue uniquement, 1–15 exercices, 1–10 séries, reps 1–30,
  repos 0–300, doublons refusés.
- Journalisation minimale (statut, fournisseur, bascule, durée, présence de
  proposition) : jamais contenu, e-mail, `user_id`, IP, jetons ni clés.
- CAPTCHA Turnstile/hCaptcha : **non implémenté** (pas de widget dans l'app) ;
  mitigations : OTP Auth rate-limité, JWT + consentement, quotas compte/IP
  (limite IP secondaire/best-effort, le quota par compte restant la barrière
  principale). À ajouter si des comptes jetables abusent du service.
- **Tests Edge comportementaux** (`providers_test.ts`, `schemas_test.ts`,
  `prompt_test.ts`, mock `globalThis.fetch`) : gate documenté dans
  `functions/ai-coach/README.md` (`deno check`, `deno lint`, `deno test
  --allow-env`) — non exécuté ici car `deno` n'est pas installé sur le poste ;
  les fichiers sont vérifiés par lecture statique et par les contrôles de
  conformité mobile.
- **Déploiement (par le coordinateur, jamais par un agent)** :

```bash
npx supabase@latest secrets set \
  GROQ_API_KEY=... NVIDIA_NIM_API_KEY=... \
  --project-ref oxxdlmnhbnbvdblyafxx
# optionnels : GROQ_MODEL, NVIDIA_NIM_MODEL, AI_IP_HASH_SECRET
npx supabase@latest functions deploy ai-coach \
  --project-ref oxxdlmnhbnbvdblyafxx
```

  (`GROQ_MODEL` / `NVIDIA_NIM_MODEL` / `AI_IP_HASH_SECRET` optionnels ;
  `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` sont injectés
  automatiquement par Supabase.) Appliquer d'abord la migration 0012 via
  `db push`. Rien n'a été déployé ni appelé par l'agent : aucune clé fournisseur
  n'est présente dans le dépôt, dans `mobile/.env` ni dans la base.
- **Conditions fournisseurs** : offres gratuites Groq / NVIDIA NIM, quotas et
  disponibilité susceptibles de changer ; Soma n'entraîne pas de modèle propre
  et n'envoie aucun identifiant de compte (contexte pseudonymisé) ; les
  conditions d'utilisation et durées de rétention de Groq et NVIDIA NIM
  s'appliquent et doivent être revérifiées avant la mise en service. La
  politique publiée (`privacy.html` section 9 « Coach IA ») et `PrivacyScreen`
  nomment les fournisseurs, les données envoyées, les durées de conservation
  (`ai_conversations`/`ai_messages` supprimés manuellement ou avec le compte et
  inclus dans l'export JSON ; `ai_usage`/`ai_ip_usage` purgés globalement à
  30 jours, `ai_usage` aussi avec le compte), la transparence UE AI Act et
  « pas un dispositif médical ».

### Côté mobile P5

- `mobile/src/cloud/coachClient.ts` : `functions.invoke('ai-coach')` + lectures
  RLS paginées (`ai_conversations` par pages de 50, `ai_messages` 100 derniers
  remis dans l'ordre chronologique, `ai_usage`), suppression d'une conversation
  ou de tout l'historique (`deleteAllConversations`), erreurs normalisées avec
  code/statut/quota (`conversation_not_found` inclus) ; l'export RGPD
  (`fetchExportData`) inclut `ai_conversations` et `ai_messages`.
- `mobile/src/coach/**` : `CoachService` (porte compte + consentement local,
  quotas avec rafraîchissement au changement de jour UTC, envoi, historique,
  suppression), `buildCoachContext` (contexte borné sans identité), validation
  Zod des propositions (`proposal.ts`), brouillon transitoire
  (`creatorDraft.ts`).
- Écran `/coach` (`CoachScreen`) accessible depuis Progrès → Réglages → « Coach
  IA » et depuis l'en-tête de Séances ; sans compte : invitation à se
  connecter ; sans consentement : renvoi vers Compte ; avertissement santé/AI
  Act visible ; quota « X messages restants aujourd'hui » ; historique
  supprimable (confirmation obligatoire par conversation et pour tout
  l'historique, lignes désactivées pendant la requête) ; défilement
  automatique vers le dernier message et champ de saisie fixe hors du
  `ScrollView` (clavier géré par `KeyboardAvoidingView`) ; erreurs/quota/hors
  ligne avec repli « Créer ma séance manuellement » ; conversation supprimée
  ailleurs (`conversation_not_found`) → repart en nouvelle conversation en
  conservant le texte saisi.
- Proposition de séance : aperçu puis « Ouvrir dans le créateur » →
  `/session/new` préremplit `SessionEditorScreen` (nouvelle séance dans un
  programme personnalisé choisi) ; **jamais de sauvegarde automatique**, la
  création n'a lieu qu'au clic « Enregistrer » (`createSession` du domaine,
  validation commune avec `saveSession`).
- Suppression de compte : la RPC `delete_own_account` (0011) purge les tables
  `ai_*` (`ai_conversations`, `ai_messages`, `ai_usage`) ; l'historique n'est
  pas stocké localement sur l'appareil ; `ai_ip_usage` (empreinte HMAC non liée
  au compte) est purgée globalement à 30 jours.

### Ce qui reste avant mise en service P5

1. Pousser la migration 0012 (`20261226000012_p5_fixes.sql`, 0011 déjà
   appliquée) sur le projet Soma `oxxdlmnhbnbvdblyafxx`
   (`npx supabase@latest db push --remote="$DATABASE_URL" --yes`), puis rejouer
   `tests/p5_checks.sql` (attendu : 8 `OK`, contrôles 5 et 6 passant de
   `A_APPLIQUER_0012` à `OK`) et le scénario commenté.
2. Exécuter le gate Deno de l'Edge Function (`deno check`, `deno lint`, `deno
   test --allow-env`) puis créer les clés gratuites Groq et NVIDIA NIM, poser
   les secrets (`GROQ_API_KEY`, `NVIDIA_NIM_API_KEY`, optionnels `GROQ_MODEL`,
   `NVIDIA_NIM_MODEL`, `AI_IP_HASH_SECRET`) et déployer `ai-coach` (commandes
   ci-dessus). Aucune valeur secrète n'est versionnée.
3. Tester en réel sur appareil : consentement, envoi, proposition de séance →
   créateur, quota (21e message), panne/bascule fournisseur (couper la clé Groq),
   hors ligne, suppression de conversation confirmée et de compte (`ai_*`
   purgées), export JSON incluant les conversations IA.
4. Relire les conditions des fournisseurs (rétention, entraînement) et
   renseigner les placeholders `[À COMPLÉTER]` de `privacy.html` /
   `mentions-legales.html`.
5. Optionnel : brancher un CAPTCHA (Turnstile/hCaptcha) si abus constatés.

## Écarts et risques connus

- **Migration appliquée, non rejouée en local** : la syntaxe a été validée par
  l'application réelle du 25/12/2026 sur le projet Soma (`db push --remote`,
  puis `--dry-run` → « Remote database is up to date »). Aucun `supabase db
  reset` local n'a été exécuté (pas de Docker/CLI local) ; le premier reset
  local restera à faire si une base locale est mise en place.
- **Idempotence partielle** : elle couvre un rejeu complet sur une base déjà
  migrée (tables/colonnes inchangées). Une base créée avec une version
  antérieure du fichier ne recevrait pas les modifications de contraintes,
  puisque `create table if not exists` ne touche pas une table existante ; en
  cas de changement futur, créer une nouvelle migration.
- **Ids locaux non UUID** : P1.3 les conserve dans `client_key` (programmes,
  logs) et laisse Postgres générer les UUID serveur ; les enfants sont reliés
  par les UUID renvoyés à l'insertion. Les ids locaux de type `s<horodatage>`
  et `prog-…` restent hors UUID côté serveur (P1.4a devra s'appuyer sur
  `client_key` ou une table de correspondance pour la synchro continue).
- **Index uniques partiels** : un `on conflict` PostgREST ne peut pas cibler
  un index partiel ; les collisions de nom de séance et d'`exercise_id` sont
  désormais traitées côté moteur P1.4b (renommage suffixé ` (2)` et fusion en
  clé canonique) et une course d'insertion `23505` relance la réconciliation
  (CAS borné).
- **Correctif `20261226000002`** (appliqué) : la normalisation `btrim(client_key)`
  puis la recréation des index uniques échouent proprement (transaction
  annulée) si des doublons de `client_key` après trim existaient déjà pour un
  même utilisateur ; à vérifier avec `tests/p1_3_checks.sql` (0 ligne non trim
  attendue).
- **Conflits de nom de séance** : l'index unique partiel
  `(program_id, lower(btrim(name))) where deleted_at is null` est plus strict
  que la seule validation app (il s'applique aussi aux écritures concurrentes
  hors app) ; P1.4b le gère par renommage suffixé déterministe et retry CAS
  borné (un échec `23505` après 4 tentatives bloque visiblement l'entité).
- **Horloges clientes** : l'arbitrage des conflits compare l'horodatage local
  de mutation (outbox) à `updated_at` serveur ; un décalage d'horloge important
  peut changer le gagnant (l'égalité donne le serveur). Les enfants de
  programme non modifiés localement sont protégés par les empreintes de base.
- **Purge des tombstones** : la migration 0005 est appliquée mais la purge
  n'est déclenchée que par au moins une synchro connectée (pas de cron
  serveur). Un appareil hors ligne > 30 jours fait un pull complet (purge
  recovery) et perd les entités supprimées puis purgées, y compris ses
  éditions locales dirty associées (conflit compté) ; sans RPC d'horodatage
  serveur (`soma_sync_server_time`), ce mode purge recovery est désactivé et
  le pull reste incrémental (aucune décision sur l'horloge cliente).
- **`workout_logs.exercises`** est un champ jsonb réservé sans schéma interne
  validé (simple vérification `jsonb_typeof = 'array'`).
- **`duration_sec` entier** : un export legacy avec une durée fractionnaire
  doit être arrondi par la synchro.
- **Compte Supabase actuel** : le MCP de la machine pointe sur CinéLyon ; toute
  intervention (MCP, CLI, Dashboard) doit viser le projet Soma
  `oxxdlmnhbnbvdblyafxx`, et aucune clé `service_role` ne doit entrer dans
  l'app.

## P4.1a — partage de programme (0009 appliquée, correctifs 0010 préparés non appliqués)

Migrations `migrations/20261226000009_p4_shares.sql` (**appliquée**,
idempotente, transactionnelle, `notify pgrst, 'reload schema';`) et
`migrations/20261226000010_p4_fixes.sql` (**préparée, non appliquée**).
Contrôles en lecture seule : `tests/p4_checks.sql`.

### Décisions

- **Un partage = un lien vers un instantané figé** du programme : payload JSON
  `{ version: 1, programName, sessions: [{ name, exercises: [{ exerciseId,
  sets, reps, rest }] }] }`, validé côté client par Zod (bornes alignées sur
  `customProgramSchema` : 1–10 séances, ≤ 15 exercices par séance, séries 1–10,
  reps 1–30, repos 0–300). À la **création**, le mobile ne conserve que les
  exercices présents dans son `CATALOG` (les exercices retirés sont ignorés ;
  un programme sans exercice valide est refusé). À la **résolution/import**, un
  `exerciseId` inconnu du catalogue local est accepté (chaîne 1–64) et conservé
  en copie comme « Exercice retiré du catalogue » (fallback du domaine, ligne
  remplaçable/retirable) : un lien émis avec un catalogue plus récent ne casse
  pas. Taille : le client plafonne le JSON brut à **30 Ko** (marge) et le
  serveur contrôle `payload::text` jsonb (espaces compris) à **32 Ko**.
  **Aucune donnée personnelle** dans le payload ni dans le lien (pas de
  `owner_id`, d'e-mail, d'identifiant local ni d'auteur).
- **Créateur** : compte connecté avec consentement P1.5 actif sur la version
  courante (`consents.type = 'privacy_policy'`, `version = 'v1-2026-12-26'`,
  `revoked_at is null` — aligné sur `PRIVACY_POLICY_VERSION`, à faire évoluer
  dans une future migration en cas de nouvelle version), vérifié côté app
  (porte de consentement) **et** dans `soma_create_share` (`42501` sinon). Un
  retrait de consentement `privacy_policy` (`soma_revoke_consent`, 0010)
  révoque aussi immédiatement tous les partages actifs du compte.
- **Destinataire** : peut résoudre un lien sans compte (`soma_resolve_share`
  accessible à `anon` + `authenticated`) car l'import en copie est **local**
  dans `AppState.programs` et ne nécessite aucun compte. Aucune écriture n'est
  possible par `anon` : `share_imports` reste réservé à `authenticated`.
- **Révocation** : `revoked_at` (soft) empêche les nouveaux imports et retire
  le lien ; **les copies déjà importées restent utilisables** (aucune
  suppression à distance : la copie est locale, `share_imports` n'est qu'une
  trace « déjà importé » par compte).
- **Jeton** : 16 octets aléatoires pgcrypto = 32 hex (128 bits), retourné en
  clair **une seule fois** par `soma_create_share` ; seul `token_hash`
  (SHA-256 hex, 64 caractères) est stocké. Le « code court » lisible est le
  même jeton regroupé par 4 (`XXXX-XXXX-…`), saisi de façon tolérante.
- **Anti-énumération** : jeton non devinable et **erreur générique unique**
  (`22023` « Lien de partage introuvable, expiré ou révoqué ») pour format
  invalide, jeton inconnu, lien expiré ou révoqué ; aucun jeton journalisé.
- **Expiration** : le client demande **30 jours par défaut** (bornes 1–365) ;
  si `p_expires_at` est NULL, le serveur applique un repli de **90 jours** ;
  maximum serveur 365 jours, date strictement future.
- **Plafond et purge (0010)** : au plus **50 partages actifs** par compte
  (non révoqués, non expirés) — le 51e appel renvoie SQLSTATE `54000` et un
  message clair côté app ; `soma_purge_shares(p_retention_days default 30)`
  supprime, pour le compte courant uniquement, les liens révoqués ou expirés
  depuis plus de N jours (bornes 1–3650), appelée en best-effort au listage et
  à la création. Les liens récents restent listés (Actif/Révoqué/Expiré).
- **Rate limiting / DoS** : aucun rate limiting par IP ou par compte n'est
  implémenté côté base en P4 (pas de table de tentatives ni de cron). Mitigations
  en place : jetons 128 bits non devinables, erreur générique sans oracle,
  aucune donnée personnelle dans le payload/lien, résolution seule accessible
  à `anon` (lecture seule), plafond de 50 partages actifs, purge des liens
  anciens, consentement requis pour créer, liens expirant au plus en 365 jours,
  RLS stricte (lecture seule propriétaire sur `shares`). Limite résiduelle :
  un compte authentifié peut créer/révoquer des liens à la limite du plafond et
  la résolution publique peut être appelée en boucle ; si besoin, configurer
  des limites de débit PostgREST/Supabase ou une Edge Function dédiée.
- **Suppression de compte** : `delete_own_account()` (0002) purge déjà
  `shares.owner_id = auth.uid()` et `share_imports.user_id = auth.uid()` ; les
  FK `on delete cascade` complètent le nettoyage.

### Tables et RLS

- `shares` : `id uuid`, `owner_id uuid → auth.users` (cascade), `token_hash
  text unique` (format `^[0-9a-f]{64}$`), `program_key text` (optionnel 1–64),
  `program_name text` (1–60), `payload jsonb` (objet ≤ 32 Ko), `created_at`,
  `expires_at`, `revoked_at`. Depuis **0010** : `authenticated` n'a que
  `SELECT` (policy `shares_select_own` propriétaire uniquement) ; les policies
  et grants d'écriture directe de 0009 (`shares_insert_own`,
  `shares_update_own`, `shares_delete_own`) sont supprimés/révoqués — toute
  écriture passe par les RPC `security definer`. `anon` aucun privilège ni
  policy.
- `share_imports` : `id uuid`, `share_id uuid → shares` (cascade), `user_id
  uuid → auth.users` (cascade), `source_program_name text`, `imported_at`,
  contrainte unique `(share_id, user_id)`. RLS : `share_imports_select_own`
  (lecture seule de ses propres imports) ; écritures via
  `soma_record_share_import` (lien actif vérifié, idempotent). `anon` aucun
  privilège.
- Index : `shares_owner_created_idx`, `shares_owner_program_idx`,
  `shares_active_expires_idx`, `share_imports_user_imported_idx`,
  `share_imports_share_idx` (+ unicité `token_hash` et `(share_id, user_id)`).

### RPC (`security definer`, `search_path = ''`)

| RPC | Signature | Retour | EXECUTE |
| --- | --- | --- | --- |
| `soma_create_share` | `(p_payload jsonb, p_expires_at timestamptz default null, p_program_key text default null)` | `jsonb` (`share_id`, `token` en clair une seule fois, `program_name`, `program_key`, `created_at`, `expires_at`) | `authenticated`, `service_role` |
| `soma_resolve_share` | `(p_token text)` | `jsonb` (`share_id`, `program_name`, `payload`, `created_at`, `expires_at`) ; erreur générique sinon | `anon`, `authenticated`, `service_role` |
| `soma_revoke_share` | `(p_share_id uuid)` | `boolean` (`true` si un partage actif du propriétaire a été révoqué) | `authenticated`, `service_role` |
| `soma_record_share_import` | `(p_token text)` | `jsonb` (`share_id`, `imported_at`) ; idempotent, refuse lien expiré/révoqué | `authenticated`, `service_role` |
| `soma_purge_shares` (0010) | `(p_retention_days integer default 30)` | `integer` : nombre de partages révoqués/expirés du compte supprimés (rétention 1–3650 j, imports en cascade) | `authenticated`, `service_role` |

`public` est révoqué sur toutes les RPC ; `anon` n'a que
`soma_resolve_share`. Le jeton est normalisé (tirets/espaces retirés,
minuscules) et haché en SHA-256 avant recherche. `soma_create_share` (0010)
refuse les clés JSON inconnues, les types non stricts, les doublons de séance
ou d'exercice, applique le plafond de 50 partages actifs et la version
courante du consentement.

### Contrôles et scénario

Exécuter `tests/p4_checks.sql` (lecture seule) : sur la base actuelle (0009
appliquée, 0010 non appliquée), les contrôles 1, 2, 3, 5, 6, 7 sont `OK` et les
contrôles 4 et 8 affichent `A_APPLIQUER_0010`. Après application de 0010 (et
rejeu idempotent), les 8 contrôles sont `OK`. Dérouler ensuite le scénario
commenté dans le fichier (création sans consentement/version obsolète refusée,
création + hash, payload invalide/plafond 50, résolution anon avec exercice
inconnu accepté, erreur générique, import idempotent, isolation RLS, écritures
directes refusées, révocation, retrait du consentement révoquant les liens,
purge des liens anciens, `delete_own_account`). La migration 0010 a été
validée en transaction annulée (`begin; … rollback;`, double exécution
idempotente + 8 contrôles `OK`) sans être appliquée. Le mobile ne dépend
d'aucune modification du projet CinéLyon.
