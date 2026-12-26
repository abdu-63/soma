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
- **Écrans actuels** : onglets Séances et Progrès (Réglages dans Progrès), lecteur générique (`/player`) pour les séances prédéfinies A/B et les séances personnalisées, Programmes (`/programs`), détail d'un programme (`/program/[id]`) et éditeur de séance (`/session/[programId]/[sessionId]`). Les séances personnalisées sont jouables dès qu'elles contiennent au moins un exercice ; une séance vide est refusée avec explication.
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

- `app.json` : configuration statique Expo (identifiants `fr.soma.app`, iPhone uniquement `supportsTablet: false`, icône, icône adaptative Android, splash `expo-splash-screen` clair `#F3F2EE` / sombre `#111110`).
- `app.config.ts` : valeurs calculées / natives (sans dupliquer `app.json`).
- `eas.json` : profil `development` uniquement (aucun profil App Store).
- Variables : `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY` (voir `.env.example`). Sans ces variables, l'app reste 100 % locale et l'écran Compte affiche « Non configuré ».
- **Compte optionnel (P1.2)** : connexion par code e-mail Supabase (OTP) depuis Progrès → Réglages → Compte ; la session vit dans `expo-secure-store` (hors AsyncStorage) et ne modifie jamais les données locales. Le plugin `expo-secure-store` est déclaré dans `app.json` : après mise à jour, refaire `npx expo prebuild --no-install` puis réinstaller le dev build (Expo Go inclut le module). Côté Supabase, le modèle d'e-mail doit contenir `{{ .Token }}` et les limites Auth doivent être réglées : voir `../supabase/README.md`, section « Configuration Auth P1.2 ».
- **Liaison local → compte et suppression (P1.3)** : une fois connecté, l'écran Compte affiche les compteurs locaux (séances terminées, programmes personnalisés), le statut de liaison (clé AsyncStorage dédiée `soma.account.link.v1`, suivi par utilisateur, l'état métier `fullbody.v1` n'est pas modifié) et un bouton « Importer mes données dans mon compte » après confirmation ; succès et erreurs s'affichent dans la carte concernée (données locales ou zone de danger) et sont annoncés au lecteur d'écran. L'import est ponctuel et idempotent (réglages, programmes/séances/exercices, historique via `client_key` normalisé/dédupliqué ; la séance active reste locale) et ne supprime jamais les données locales. En cas de succès, la RPC `delete_own_account()` supprime le compte côté serveur puis l'app purge la session locale et l'état de l'appareil (zone de danger, confirmation irréversible). Les migrations SQL P1.3 (`20261226000001` appliquée puis correctif `20261226000002` à appliquer) sont documentées dans `../supabase/README.md`, section « P1.3 ».
- Icônes et splash : `assets/icon.png` (1024×1024 opaque, sans coins arrondis), `assets/android-icon-foreground.png` (symbole sur fond transparent, calque adaptatif sur `#1B1B19`), `assets/splash-icon.png` (tuile arrondie sur fond transparent).

## Son, haptique, écran allumé

- **Expo Go** : `expo-audio`, `expo-haptics` et `expo-keep-awake` sont inclus dans Expo Go (SDK 58) : carillons, haptique et écran allumé y fonctionnent sans dev build. Le statut « Nécessite un dev build » n'apparaît que si le module natif est absent ou inaccessible (`isAvailableAsync()` rejette, par ex. build sans module) ; un appareil qui ne le prend pas en charge (`isAvailableAsync()` renvoie `false`) affiche « Indisponible sur cet appareil », et un refus d'activation « Refusé · touche l'écran pour réessayer ».
- **Carillons** : deux WAV locaux synthétisés en interne (sinusoïdes, enveloppe exponentielle, 44,1 kHz mono 16 bits, aucune source tierce) — `assets/sounds/rest-chime.wav` (659,25 Hz puis 880 Hz, 0,71 s) pour la fin de repos et `assets/sounds/celebration-chime.wav` (523,25 / 659,25 / 783,99 / 1046,5 Hz, 0,93 s) pour la fin de séance. Volume appliqué ≈ 0,35 pour retrouver le gain de la PWA (~0,085 de crête). La session audio est configurée en `playsInSilentMode: true` et `interruptionMode: 'mixWithOthers'`, et la lecture attend que ce mode soit appliqué (premier carillon audible même en mode silencieux iOS).
- **Haptique** : `expo-haptics` — impact léger pour une série, une navigation ou un ajustement ; notification de succès pour les moments forts (fin de repos, objectif de gainage, fin de séance), en remplacement de `navigator.vibrate`.
- **Écran allumé** : `expo-keep-awake` s'appuie sur `UIApplication.isIdleTimerDisabled` (iOS) et `FLAG_KEEP_SCREEN_ON` (Android). Le maintien est actif tant que l'app est ouverte et au premier plan, relâché en arrière-plan puis redemandé au retour ou au toucher ; le verrouillage manuel de l'appareil et le mode faible consommation restent prioritaires. Le maintien global (`useScreenAwake`) et la demande ponctuelle du lecteur sont combinés par compteur : démonter le lecteur ne coupe pas le maintien global.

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
