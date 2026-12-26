# Soma Mobile

Application mobile Soma (React Native + Expo SDK 58, Expo Router, TypeScript strict). La PWA à la racine du dépôt reste intacte.

## Lancement avec Expo Go

```bash
cd mobile
npm ci
cp .env.example .env   # renseigner les clés Supabase publiques si besoin
npm start              # puis scanner le QR code avec Expo Go
```

Autres variantes : `npm run ios` / `npm run android` compilent et lancent un dev build local sur simulateur / émulateur (`expo run:ios` / `expo run:android`) ; pour Expo Go, utiliser `npx expo start --go`.

## Scripts

| Commande               | Rôle                                |
| ---------------------- | ----------------------------------- |
| `npm start`            | Démarre le serveur Expo             |
| `npm run ios`          | Dev build local (simulateur iOS)    |
| `npm run android`      | Dev build local (émulateur Android) |
| `npm run typecheck`    | Vérifie les types (`tsc`)           |
| `npm run lint`         | ESLint                              |
| `npm run format`       | Formate avec Prettier               |
| `npm run format:check` | Vérifie le formatage                |
| `npm test`             | Tests Jest + RNTL                   |

## CI, tests e2e et parité

- **CI GitHub Actions** : `.github/workflows/mobile-ci.yml` se déclenche sur `push` et `pull_request` (chemins `mobile/**` et le workflow), avec `concurrency` pour annuler les runs obsolètes. Node 22, cache npm, puis `npm ci`, `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test`. Aucun secret, aucune publication, aucun déploiement.
- **Écrans actuels** : onglets Séances et Progrès (Réglages dans Progrès, avec la section « Rappels de séance » P3.1/P3.2), lecteur générique (`/player`) pour les séances prédéfinies A/B et les séances personnalisées, Programmes (`/programs`), détail d'un programme (`/program/[id]`), éditeur de séance (`/session/[programId]/[sessionId]`), Compte (`/account`) avec consentement/confidentialité/export et politique intégrée (`/privacy`). Les séances personnalisées sont jouables dès qu'elles contiennent au moins un exercice ; une séance vide est refusée avec explication.
- **Tests e2e Maestro** : flows dans `mobile/.maestro/flows/` (config `mobile/.maestro/config.yaml`), `appId: fr.soma.app` (dev build iOS). Chaque flow démarre sur un état vidé (`clearState: true`) et utilise les textes visibles, libellés d'accessibilité et `id` (testID) réels des écrans ; les libellés ambigus (`Séance A`/`Séance B`, `Programmes`, `Progrès`, `Passer…`, `Pause`, `Séries`, etc.) sont listés dans `PARITY.md`.

  | Flow                               | Parcours couvert                                                                                |
  | ---------------------------------- | ----------------------------------------------------------------------------------------------- |
  | `01-seances-bascule.yaml`          | Séances : Séance A (10 exercices) → bascule vers Séance B (`seg-B`), vérifie la liste B défilée |
  | `02-fiche-exercice.yaml`           | Défile jusqu'à Pompes (`exercise-card-pompes`), ouvre la fiche, contrôle son contenu, la ferme  |
  | `03-seance-serie-repos-pause.yaml` | Démarrer A, valider une série, repos, +15 s, passer le repos, pause/reprise (ids lecteur)       |
  | `04-gainage-chrono.yaml`           | Aller au gainage (`exercise-grid-5`), démarrer/pauser/reprendre/réinitialiser le chrono 40 s    |
  | `05-fin-seance-historique.yaml`    | Valider une série, passer les exercices (`player-skip`), fin de séance, historique dans Progrès |
  | `06-progres-theme.yaml`            | Progrès sans crash, bascule de thème Auto / Clair / Sombre (`theme-option-*`)                   |
  | `07-abandon.yaml`                  | Passer tous les exercices sans série : abandon propre, historique vide dans Progrès             |

  Les flows couvrent le parcours historique A/B ; les écrans Programmes, détail de programme, éditeur de séance et le parcours complet d'une séance personnalisée (P2.1–P2.4, lecture générique incluse) ne sont pas encore couverts par Maestro (limite connue).

  Prérequis : macOS avec Xcode, un simulateur iOS démarré, le dev build Soma installé (`npm run ios`, lancé par toi, jamais par un agent), le serveur Metro/dev client accessible (`npx expo start --dev-client`) et la CLI Maestro ([maestro.mobile.dev](https://maestro.mobile.dev)). Maestro n'est pas installé sur ce poste et les flows n'ont pas été exécutés en local ; seuls leur YAML, leurs `id` et leurs libellés ont été vérifiés. Les flows ne tournent pas dans la CI (simulateur macOS requis).

  ```bash
  cd mobile
  maestro test .maestro/flows                                      # tous les flows
  maestro test .maestro/flows/03-seance-serie-repos-pause.yaml     # un seul flow
  ```

  Limites connues : le flow gainage vérifie la présence et les commandes du chrono (sans attendre les 40 s réelles) ; le sélecteur A/B est désactivé pendant une séance active (P0.7), les flows basculent donc A/B avant de démarrer ; les écrans et le parcours d'une séance personnalisée (P2.1–P2.4) ne sont pas encore couverts.

- **Checklist de parité** : `PARITY.md` recense les fonctionnalités de la PWA (README racine), leur statut (porté / différé / non applicable), les 20 illustrations historiques (9 animées + 11 fixes) + les 12 illustrations RepDB du catalogue (32/32 exercices illustrés), les ajouts post-parité P2.1–P2.4, les libellés ambigus et les écarts connus.

## Illustrations des exercices

Le catalogue compte 32 exercices, tous illustrés dans `assets/exercises/` et mappés par `src/domain/images.ts` (`getExerciseImage`).

- **20 illustrations historiques** (séances A/B, 10 par séance) : fichiers WebP 700 × 700 existants conservés tels quels, adaptés de **weighttraining.guide** pour un usage personnel.
- **12 illustrations ajoutées** (`CATALOG_ADDITIONS` de `src/domain/catalog.ts`) : une image fixe **RepDB** par exercice (WebP 512 × 512, sans paire start/peak animée), copiée depuis `repdb-free/images/flat/` puis renommée d’après l’identifiant Soma :
  `pompes-inclinees`, `dips-banc`, `rowing-elastique`, `tirage-haltere`, `squat-gobelet`, `fentes`, `pont-fessier`, `hip-thrust`, `planche-laterale`, `mountain-climbers`, `burpees`, `developpe-epaules-halteres`.
- **Licence et attribution RepDB** : licence Free Tier (`repdb-free/LICENSE.md`, archive locale) — usage dans l’application autorisé, attribution visible requise **« Exercise data by RepDB (repdb.co) »** avec lien <https://repdb.co>, affichée dans l’écran de crédits (`CreditText` : Séances et Progrès) et dans ce dépôt. Le dossier source `repdb-free/` n’est pas versionné (dataset non redistribuable, ignoré par `.gitignore` et `.vercelignore`) ; seules les 12 images WebP nécessaires sont copiées dans `assets/exercises/`, sans `premium-samples/` ni modification IA.

## Configuration

- `app.json` : configuration statique Expo (identifiants `fr.soma.app`, iPhone uniquement `supportsTablet: false`, icône, icône adaptative Android, splash `expo-splash-screen` clair `#F3F2EE` / sombre `#111110`), permissions Android `POST_NOTIFICATIONS` et plugin `expo-notifications` (`defaultChannel: "soma-reminders"`, `enableRemoteNotifications: false` — notifications locales uniquement).
- `app.config.ts` : valeurs calculées / natives (sans dupliquer `app.json`).
- `eas.json` : profil `development` uniquement (aucun profil App Store).
- Variables : `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, et facultativement `EXPO_PUBLIC_SITE_URL` (URL publique Vercel sans slash final, ex. `https://soma.vercel.app`) pour ouvrir `privacy.html`/`mentions-legales.html` via le navigateur (voir `.env.example`). Sans les variables Supabase, l'app reste 100 % locale et l'écran Compte affiche « Non configuré » ; sans `EXPO_PUBLIC_SITE_URL`, la politique de confidentialité s'affiche dans l'application.
- **Consentement, confidentialité et export (P1.5)** :
  - **Authentification OTP vs consentement** : la connexion par code e-mail (OTP) transmet l'e-mail à Supabase Auth et crée le compte technique **avant** l'étape de consentement (base contractuelle). L'étape de consentement porte sur la synchronisation des données de séance.
  - **Consentement** : à la première connexion (ou pour un compte existant sans accord sur la version courante, y compris après changement de version), l'écran Compte affiche une étape de consentement claire (résumé, version `v1 (26/12/2026)`, lien vers la politique, case non pré-cochée + « J'accepte et je continue », « Refuser et rester en local »). L'acceptation enregistre une preuve locale (`soma.consent.v1`, par utilisateur : type, version, date, URL, état serveur) **et** insère/réactive côté serveur la ligne `consents` via la RPC `soma_accept_consent` (0006 ; la migration 0007 révoque en plus les versions antérieures actives ; repli insertion directe P1.1 si la RPC est absente ; en cas de réseau coupé, l'accord local reste valide avec `serverSynced=false` et est resynchronisé au démarrage, au retour au premier plan et avant le push de synchro). Le moteur de synchronisation vérifie le consentement local **et** l'état serveur avant chaque cycle ; un retrait fait sur un autre appareil (`consents.revoked_at`) est détecté, la preuve locale passe à `revoked` et la session est déconnectée sans aucun push/pull.
  - **Refus** : « Refuser et rester en local » supprime le compte côté serveur (`delete_own_account` via `cloud.deleteOwnAccount` + `service.clearLocalSession`) puis reste en mode local sans envoyer de données de séance ; si la suppression échoue ou hors ligne, l'écran reste sur la porte de consentement et affiche un message honnête (aucune donnée de séance envoyée, compte non supprimé).
  - **Retrait** : Compte → Confidentialité → « Retirer mon consentement » (confirmation) enregistre localement le retrait et appelle `soma_revoke_consent` **sans version** (toutes les versions actives du type, migration 0007 côté serveur ; le retrait local reste enregistré si le serveur échoue ou hors ligne et est resynchronisé plus tard), puis déconnecte le compte et suspend la synchronisation jusqu'à un nouvel accord. Le message distingue retrait confirmé, 0 version active côté serveur (`updated = 0`) et confirmation serveur en attente. La preuve locale `revoked` reste affichée dans Compte et incluse dans l'export local. La suppression du compte reste disponible séparément dans la Zone de danger.
  - **Politique dans l'app** : section « Confidentialité et données » dans Compte (version, date, statut/version acceptée ou dernier consentement local, résumé des sous-traitants, lien politique, export, retrait) et route `/privacy` (contenu essentiel hors ligne : bases légales, âge 15 ans, durées par table, sous-traitants, transferts, droits, cookies, **mentions légales intégrées** accessibles même sans `EXPO_PUBLIC_SITE_URL` via une feuille). Avec `EXPO_PUBLIC_SITE_URL`, les liens ouvrent les pages publiées via `Linking.openURL`.
  - **Export** : « Exporter mes données » prépare un JSON versionné (`format: "soma.export"`, `formatVersion: 1`, en-tête `exportedAt`, `privacyPolicy`, `account`, `consent`, `cloud`), avec l'état local `AppState` v3 à la racine pour rester réimportable par `Importer mes données` (`parsePwaExport`, P0.10). `account.signedIn` reflète la vraie session ; le cloud n'est inclus que si connecté **et** consentement valide, sinon `cloud.status = "no_consent"` avec message dédié ; hors ligne ou erreur serveur, `cloud.status = "unavailable"` et export local seul. La preuve locale de consentement (y compris `revoked` après retrait/déconnexion) est toujours incluse et affichée. L'aperçu affiche les compteurs, le fichier `soma-export-AAAA-MM-JJ.json` est écrit dans le cache, partagé via `expo-sharing` puis **supprimé dans tous les cas** (succès/échec) ; les orphelins `soma-export-*.json` sont purgés au démarrage. Bouton « Copier le JSON » (`expo-clipboard` ~58.0.4, compatible Expo Go) annoncé au lecteur d'écran, champ JSON conservé en secours si le partage est indisponible/échoue. Dépendances Expo : `expo-sharing` ~58.0.25 et `expo-clipboard` ~58.0.4 (refaire `npx expo prebuild --no-install` pour un dev build).
  - **Effacer mes données** (Progrès → Réglages) : effacement **réellement local** via `SyncEngine.runLocalOnlyReset` (capture de sync suspendue, outbox vidée, snapshot/bases re-basés, `lastPulledAt` remis à null) : aucune tombstone ni requête serveur ; l'historique, les programmes personnalisés et la séance en cours sont effacés, le thème, le son et la preuve locale de consentement sont conservés ; les données du compte ne sont pas supprimées et reviennent au prochain pull complet. Le dialogue le précise explicitement.
  - **Pages légales publiées** : `privacy.html` et `mentions-legales.html` à la racine du dépôt (servies par Vercel à côté de la PWA, liens dans le pied de page de `index.html`). Les placeholders `[À COMPLÉTER : …]` (éditeur, e-mail de contact) sont à renseigner par l'utilisateur. Les migrations Supabase 0001 à 0008 sont appliquées.
- **Compte optionnel (P1.2)** : connexion par code e-mail Supabase (OTP) depuis Progrès → Réglages → Compte ; la session vit dans `expo-secure-store` (hors AsyncStorage) et ne modifie jamais les données locales. Le plugin `expo-secure-store` est déclaré dans `app.json` : après mise à jour, refaire `npx expo prebuild --no-install` puis réinstaller le dev build (Expo Go inclut le module). Côté Supabase, le modèle d'e-mail doit contenir `{{ .Token }}` et les limites Auth doivent être réglées : voir `../supabase/README.md`, section « Configuration Auth P1.2 ».
- **Liaison local → compte et suppression (P1.3)** : une fois connecté, l'écran Compte affiche les compteurs locaux (séances terminées, programmes personnalisés), le statut de liaison (clé AsyncStorage dédiée `soma.account.link.v1`, suivi par utilisateur, l'état métier `fullbody.v1` n'est pas modifié) et un bouton « Importer mes données dans mon compte » après confirmation ; succès et erreurs s'affichent dans la carte concernée (données locales ou zone de danger) et sont annoncés au lecteur d'écran. L'import est ponctuel et idempotent (réglages, programmes/séances/exercices, historique via `client_key` normalisé/dédupliqué ; la séance active reste locale) et ne supprime jamais les données locales. En cas de succès, la RPC `delete_own_account()` supprime le compte côté serveur puis l'app purge la session locale et l'état de l'appareil (zone de danger, confirmation irréversible). Les migrations SQL P1.3 (`20261226000001` et correctif `20261226000002`) sont appliquées et documentées dans `../supabase/README.md`, section « P1.3 ».
- Icônes et splash : `assets/icon.png` (1024×1024 opaque, sans coins arrondis), `assets/android-icon-foreground.png` (symbole sur fond transparent, calque adaptatif sur `#1B1B19`), `assets/splash-icon.png` (tuile arrondie sur fond transparent).

## Son, haptique, écran allumé

- **Expo Go** : `expo-audio`, `expo-haptics` et `expo-keep-awake` sont inclus dans Expo Go (SDK 58) : carillons, haptique et écran allumé y fonctionnent sans dev build. Le statut « Nécessite un dev build » n'apparaît que si le module natif est absent ou inaccessible (`isAvailableAsync()` rejette, par ex. build sans module) ; un appareil qui ne le prend pas en charge (`isAvailableAsync()` renvoie `false`) affiche « Indisponible sur cet appareil », et un refus d'activation « Refusé · touche l'écran pour réessayer ».
- **Carillons** : deux WAV locaux synthétisés en interne (sinusoïdes, enveloppe exponentielle, 44,1 kHz mono 16 bits, aucune source tierce) — `assets/sounds/rest-chime.wav` (659,25 Hz puis 880 Hz, 0,71 s) pour la fin de repos et `assets/sounds/celebration-chime.wav` (523,25 / 659,25 / 783,99 / 1046,5 Hz, 0,93 s) pour la fin de séance. Volume appliqué ≈ 0,35 pour retrouver le gain de la PWA (~0,085 de crête). La session audio est configurée en `playsInSilentMode: true` et `interruptionMode: 'mixWithOthers'`, et la lecture attend que ce mode soit appliqué (premier carillon audible même en mode silencieux iOS).
- **Haptique** : `expo-haptics` — impact léger pour une série, une navigation ou un ajustement ; notification de succès pour les moments forts (fin de repos, objectif de gainage, fin de séance), en remplacement de `navigator.vibrate`.
- **Écran allumé** : `expo-keep-awake` s'appuie sur `UIApplication.isIdleTimerDisabled` (iOS) et `FLAG_KEEP_SCREEN_ON` (Android). Le maintien est actif tant que l'app est ouverte et au premier plan, relâché en arrière-plan puis redemandé au retour ou au toucher ; le verrouillage manuel de l'appareil et le mode faible consommation restent prioritaires. Le maintien global (`useScreenAwake`) et la demande ponctuelle du lecteur sont combinés par compteur : démonter le lecteur ne coupe pas le maintien global.

## Rappels de séance (P3.1 / P3.2)

- **Modèle** : `AppState.reminders` (ajout rétrocompatible au schéma d'état v3, les états existants sans ce champ sont chargés avec les valeurs par défaut) : `{ enabled, days, time, timezone, programId, sessionId }`. `days` = jours ISO **0 = lundi … 6 = dimanche**, `time` au format `HH:MM`, `timezone` IANA ou `null` (suit le fuseau de l'appareil, détecté via `Intl.DateTimeFormat().resolvedOptions().timeZone`), `programId`/`sessionId` facultatifs (`null` = séance suivante suggérée : A/B alternés selon l'historique pour le Full body maison, séance suivante cyclique d'un programme personnalisé). Défaut neutre : rappels désactivés, aucun jour, 18:00, fuseau appareil.
- **Interface** : section « Rappels de séance » dans Progrès → Réglages : interrupteur, 7 boutons de jours (44 pt, sélection multiple accessible), réglage de l'heure par pas (± 1 h / ± 5 min, pas de composant natif), fuseau automatique (appareil) ou fixé (bascule), choix facultatif du programme et de la séance, résumé texte (« Rappels : lundi, mercredi, vendredi à 18:30 »). Validation : heure valide, fuseau IANA valide, au moins un jour pour activer (sinon message et refus d'activer, y compris si on retire le dernier jour actif), cible existante.
- **Permission** : demandée **uniquement au moment d'activer les rappels**, après un encart/dialogue d'explication (« Soma t'enverra une notification locale… aucune donnée n'est envoyée »). Si la permission est déjà accordée, l'activation est directe. En cas de refus : l'état reste désactivé, message clair + bouton « Ouvrir les réglages » (`Linking.openSettings`) ; aucun rappel n'est planifié. - **Android 13** : permission `POST_NOTIFICATIONS` déclarée dans `app.json` (et dans le manifeste de la librairie `expo-notifications`) + canal dédié `soma-reminders` (« Rappels de séance », description, importance `DEFAULT`) créé via `setNotificationChannelAsync` avant planification et référencé dans chaque déclencheur Android. Sur iOS, autorisation alertes + son (pas de badge).
- **Planification locale (aucun push distant)** : `expo-notifications` (`~58.1.12`, installé via `npx expo install expo-notifications`) planifie les **8 prochaines semaines** d'occurrences (jusqu'à `8 × jours` notifications, plafonné à 56 < limite iOS de 64) sous forme de déclencheurs datés (`SchedulableTriggerInputTypes.DATE`), calculés en heure murale dans le fuseau résolu (`Europe/Paris` par défaut selon l'appareil) : l'heure locale reste constante à travers l'heure d'été, une heure locale inexistante le jour de l'avancement DST est ignorée, le passage de minuit et les changements de semaine sont gérés. Contenu français : titre « C'est l'heure de ta séance A » (ou nom de séance personnalisée), corps avec programme, nombre d'exercices et durée estimée ; `data` porte `{ kind: 'soma-reminder', programId, sessionId, url: 'soma://player?programId=…&session=…' }`. Les identifiants sont persistés dans AsyncStorage sous `soma.reminders.v1` (avec signature, fuseau et date), et toute replanification **annule d'abord** les anciens identifiants (stockés + orphelins `soma-reminder-*` trouvés via `getAllScheduledNotificationsAsync`) avant de replanifier ; en cas d'échec de planification, les notifications déjà créées sont annulées et l'état planifié est vidé.
- **Déclencheurs de replanification** : démarrage de l'app (redémarrage), changement des réglages/rappels (jours, heure, fuseau, cible), changement de programmes/historique modifiant la séance proposée, réglages rappels tirés d'une synchronisation distante (`user_settings`), retour au premier plan (`AppState` actif : fuseau changé, heure d'été, fenêtre glissante des 8 semaines). Un tap sur une notification sélectionne la séance proposée (sans démarrer de séance active, verrouillé si une séance est déjà en cours) puis ouvre l'onglet Séances via `addNotificationResponseReceivedListener` (et la dernière réponse au démarrage à froid).
- **Synchronisation** : `user_settings` porte `timezone` (présente depuis 0001) + `reminders_enabled`, `reminder_days`, `reminder_time`, `reminder_program_id`, `reminder_session_id` (migration `supabase/migrations/20261226000008_p3_reminders.sql`, **appliquée**). Les réglages rappels entrent dans l'empreinte `settings` du moteur P1.4 (push/pull/adoption) ; les anciens clients sans ces champs restent compatibles (colonnes par défaut côté serveur). Si un serveur ne porte pas encore 0008, le client expose `remindersSupported: false` : les rappels locaux sont conservés, restent planifiés, sont exclus de l'empreinte/snapshot comparé et ne sont jamais marqués comme synchronisés (seuls thème/son/fuseau se synchronisent). Une ligne `user_settings` par défaut (révision 1) n'écrase pas des rappels locaux non désactivés au premier alignement ; un rappel désactivé distant plus récent (révision > 1) s'applique. **Contraintes SQL (0008)** : bornes techniques uniquement (jours ⊆ {0…6} et ≤ 7 entrées, activé ⇒ ≥ 1 jour, format `HH:MM`, identifiants 1–64 après trim, session ⇒ programme) ; les jours dédupliqués/triés, la séance A/B du programme préréglé, la validité IANA réelle du fuseau (`timezone` borné en longueur seulement côté SQL) et l'existence du programme/séance personnalisée sont validés côté mobile (Zod / domaine).
- **Permission et sync** : si des rappels activés arrivent par synchronisation/import sur un appareil sans permission système (ou si la planification échoue), le dernier résultat de replanification est mémorisé et un encart explicatif s'affiche dans Réglages avec « Autoriser » / « Ouvrir les réglages » (ou « Réessayer ») ; l'échec n'est pas avalé silencieusement. Un refus définitif (`canAskAgain === false`) n'ouvre pas de dialogue ni de prompt système et renvoie directement vers les réglages. Au retour au premier plan (`AppState active`), la permission est relue et le message de refus est effacé si elle est accordée.
- **Expo Go et limites** : en SDK 58, **Expo Go prend en charge les notifications locales** (iOS et Android) ; aucune notification push distante n'est utilisée (pas de token, requête réseau ou service tiers). Le plugin `expo-notifications` (`app.json`) et les options natives (canal par défaut, couleur, permissions manifeste Android, receiver de redémarrage `RECEIVE_BOOT_COMPLETED`) ne s'appliquent qu'après `npx expo prebuild --no-install` et un **dev build** ; un dev build est recommandé pour une fiabilité maximale après redémarrage/arrêt forcé sur Android. La fenêtre de planification est de 8 semaines : si l'app n'est pas rouverte pendant 8 semaines, les rappels s'arrêtent jusqu'au prochain lancement (replanification automatique). Sur Android, aucune permission d'alarme exacte (`SCHEDULE_EXACT_ALARM`) n'est demandée : la livraison utilise le mode `bestEffort` et peut être légèrement différée par la gestion de batterie/OEM. P3.3 (ajout au calendrier système via `expo-calendar`) n'est pas encore implémenté ; les helpers purs `nextReminderOccurrences` / `zonedDateTimeToEpochMs` / `resolveReminderTimezone` de `src/reminders/occurrences.ts` sont réutilisables pour ce lot.

## Dev build sur appareil (iOS)

Les dossiers `ios/` et `android/` sont générés par prebuild (ignorés par git) : ne jamais les modifier à la main. Après toute modification de `app.json` / `app.config.ts` / plugin / asset natif :

```bash
cd mobile
npx expo prebuild --no-install
```

Installation sur ton iPhone personnel (à lancer par toi, jamais par un agent ; aucun build n'est fait par les agents) :

```bash
cd mobile
npx expo run:ios --device
```

- Brancher l'iPhone, sélectionner l'appareil, puis son équipe de signature (un compte Apple personnel gratuit suffit : validité 7 jours, pas de compte Apple Developer payant nécessaire).
- Relancer ensuite le dev server avec `npx expo start --dev-client` puis ouvrir l'app Soma sur le téléphone.
- Android (optionnel) : `npx expo run:android --device`.
- Alternative EAS (optionnelle, si EAS CLI est connecté et l'appareil enregistré) : `eas build --profile development --platform ios` puis installer l'IPA. Aucun profil de distribution App Store n'est configuré.

Plan et lots : `../docs/PLAN-ISSUES.md`, `../docs/SUB-ISSUES.md`.
