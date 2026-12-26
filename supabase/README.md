# Supabase — Soma (lots P1.1 à P1.3)

Ce dossier contient les fichiers de migration et de contrôle **versionnés** du
schéma Supabase de Soma (modèle aligné sur `mobile/src/domain/types.ts`,
`schemas.ts`, `programs.ts` et `workout.ts`, schéma mobile v3).

> **État au 26/12/2026 — P1.3 : `20261226000001` appliquée, correctif
> `20261226000002` PRÉPARÉ, PAS ENCORE APPLIQUÉ** :
> `migrations/20261226000002_p1_3_client_key_trim.sql` (index `client_key`
> normalisés `btrim` + purge P4/P5 explicite de `delete_own_account()`) doit
> être poussée sur le projet Soma `oxxdlmnhbnbvdblyafxx` via
> `npx supabase@latest db push --remote="$DATABASE_URL" --yes` (voir section
> « P1.3 » ci-dessous). La migration P1.1 reste celle appliquée le 25/12/2026.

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
| `migrations/20261226000001_p1_3_account_link_and_delete.sql` | Migration P1.3, idempotente et transactionnelle : colonnes `client_key` (`programs`, `workout_logs`), contraintes de format, index uniques partiels par utilisateur, RPC `delete_own_account()`. Déjà appliquée. |
| `migrations/20261226000002_p1_3_client_key_trim.sql` | Correctif P1.3 : normalisation `btrim(client_key)`, index uniques sur `(user_id, btrim(client_key))`, redéfinition de `delete_own_account()` avec purge P4/P5 explicite. À appliquer. |
| `tests/p1_1_rls_checks.sql` | Requêtes de contrôle **en lecture seule** (catalogue `pg_*` + checklist) et scénario RLS attendu en commentaire, à rejouer sur une base de test. |
| `tests/p1_3_checks.sql` | Contrôles **en lecture seule** P1.3 : colonnes/contraintes `client_key`, index `btrim`, sécurité et privilèges EXECUTE de `delete_own_account()`, absence de `client_key` non trim. |
| `README.md` | Ce document. |

## Tables créées (schéma `public`)

Toutes les tables ont RLS activée, des commentaires français (`comment on
table/column`) et des privilèges explicites (`anon` : rien ; `authenticated` :
uniquement ce que les policies autorisent ; `service_role` : tout, bypass RLS).

| Table | Rôle | Colonnes principales | Synchro |
| --- | --- | --- | --- |
| `profiles` | Profil minimal, 1 ligne par compte | `id` (= `auth.users.id`, PK, cascade), `display_name`, `created_at`, `updated_at` | `updated_at` serveur |
| `user_settings` | Réglages du compte, 1 ligne par compte | `user_id` (PK, cascade), `theme` (`auto`/`light`/`dark`), `sound`, `timezone` (facultatif, réservé P3.1), `revision`, `created_at`, `updated_at`, `deleted_at` | complète |
| `programs` | Programmes personnalisés (le prédéfini « Full body maison » reste local) | `id` uuid, `user_id`, `name` (1–60), `position`, `revision`, `created_at`, `updated_at`, `deleted_at` | complète ; max 20 actifs par utilisateur (trigger) |
| `program_sessions` | Séances d'un programme | `id` uuid, `program_id` (cascade), `name` (1–60), `position`, `revision`, `created_at`, `updated_at`, `deleted_at` | complète ; max 10 actives par programme (trigger) ; nom unique par programme (index partiel) |
| `program_exercises` | Lignes d'exercices d'une séance | `id` uuid, `session_id` (cascade), `exercise_id` (texte, catalogue local), `sets` (1–10), `reps` (1–30), `rest` (0–300), `position`, `revision`, `created_at`, `updated_at`, `deleted_at` | complète ; max 15 actifs par séance (trigger) ; unique partiel `(session_id, exercise_id)` sur lignes actives |
| `workout_logs` | Historique des séances terminées | `id` uuid, `user_id`, `program_id` (texte, sans FK), `program_name`, `session`, `session_name`, `started_at`, `finished_at` (`timestamptz`), `duration_sec`, `sets_done`, `sets_total`, `exercises_done`, `exercises_total`, `skipped`, `exercises` (jsonb facultatif), `revision`, `created_at`, `updated_at`, `deleted_at` | complète |
| `consents` | Consentements horodatés (P1.5) | `id` uuid, `user_id`, `type`, `version`, `granted_at`, `document_url`, `created_at` ; unique `(user_id, type, version)` | append-only (pas de `revision`/`deleted_at`) |

Hors périmètre de cette migration (elles auront leurs propres migrations) :

- **P4.1a** : `shares`, `share_imports` ;
- **P5.1 / P5.2b** : `ai_conversations`, `ai_messages` ;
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
7. **`consents` append-only** : `authenticated` peut seulement lire et insérer
   ses lignes ; retrait/rectification se fera par nouvelle version ou colonne
   ajoutée en P1.5, suppression RGPD par cascade `auth.users` (service_role /
   Edge Function de suppression de compte).
8. **`profiles` sans DELETE authenticated** : évite qu'un client supprime sa
   ligne de profil par erreur alors que le compte existe ; la suppression du
   compte (`auth.users`) cascade sur toutes les tables.
9. **`user_settings.timezone`** : colonne nullable prête pour P3.1, non
   utilisée par l'app aujourd'hui.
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
- `migrations/20261226000002_p1_3_client_key_trim.sql` (correctif à appliquer :
  normalisation `btrim`, index alignés sur `btrim(client_key)`, purge P4/P5
  explicite dans `delete_own_account()`).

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
- **P1.3 — Liaison local → compte et suppression** : migrations SQL (`0001`
  appliquée, correctif `0002` à appliquer) et module mobile `src/cloud/**`
  livrés (import idempotent réglages/programmes/séances/exercices/logs avec
  `client_key`, suivi local par utilisateur `soma.account.link.v1`, écran
  Compte avec compteurs/statut/confirmation et retours dans chaque carte,
  suppression de compte via RPC `delete_own_account()` puis purge session/état
  local). La RPC supprime déjà `consents` et prévoit les tables P4/P5 ; **seule
  la saisie des consentements** (écran/insertion dans `consents`, P1.5) reste à
  venir, ainsi que la finalisation des colonnes/cascades P4/P5 dans leurs lots
  dédiés. **Reste aussi** : appliquer `20261226000002` sur le projet Soma,
  lancer `tests/p1_3_checks.sql` et dérouler le test RPC après application.
- **P1.4a — Synchronisation offline-first** : outbox locale, push en upserts
  PostgREST sous RLS (ordre programmes → séances → exercices, logs,
  réglages), pull incrémental par `updated_at` (curseur par table ou par
  entité), reprise réseau, séances actives exclues.
- **P1.4b — Conflits et tombstones** : arbitrage `revision` + `updated_at`
  (mise à jour conditionnelle ou RPC), propagation des `deleted_at`, purge des
  tombstones anciens (index partiels déjà prévus), tests deux appareils,
  aucune résurrection après suppression.
- **P1.5 — Consentement, export et pages légales** : écran de consentement et
  insertion dans `consents`, export des données, politique de confidentialité
  HTML, durées de conservation par table, sous-traitants ; possibilité
  d'ajouter `revoked_at` ou une nouvelle version pour le retrait de
  consentement.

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
- **Index uniques partiels** : un `on conflict` PostgREST devra cibler
  `(session_id, exercise_id) where deleted_at is null` (ou passer par une RPC
  `security definer` / un upsert applicatif) ; une collision de nom de séance
  entre deux appareils renverra 23505 et devra être traitée par P1.4b.
- **Correctif `20261226000002`** : la normalisation `btrim(client_key)` puis la
  recréation des index uniques échouent proprement (transaction annulée) si des
  doublons de `client_key` après trim existaient déjà pour un même utilisateur ;
  à vérifier avec `tests/p1_3_checks.sql` (0 ligne non trim attendue) avant ou
  après application.
- **Conflits de nom de séance** : l'index unique partiel
  `(program_id, lower(btrim(name))) where deleted_at is null` est plus strict
  que la seule validation app (il s'applique aussi aux écritures concurrentes
  hors app) ; à prendre en compte dans le mapping d'erreurs de synchro.
- **`workout_logs.exercises`** est un champ jsonb réservé sans schéma interne
  validé (simple vérification `jsonb_typeof = 'array'`).
- **`duration_sec` entier** : un export legacy avec une durée fractionnaire
  doit être arrondi par la synchro.
- **Compte Supabase actuel** : le MCP de la machine pointe sur CinéLyon ; toute
  intervention (MCP, CLI, Dashboard) doit viser le projet Soma
  `oxxdlmnhbnbvdblyafxx`, et aucune clé `service_role` ne doit entrer dans
  l'app.
