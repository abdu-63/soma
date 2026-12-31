# Soma — carnet d’entraînement

Soma est une application personnelle de musculation en français avec **deux programmes prédéfinis** : **Push / Pull maison** en quatre séances (**Push A**, **Pull A**, **Push B**, **Pull B**, 24 exercices) et **PPL salle** en six séances (**Push A**, **Pull A**, **Legs A** pour la variante 3 jours, puis **Push B**, **Pull B**, **Legs B** pour la variante 6 jours, 39 lignes d’exercices sur matériel de salle complet). Les exercices à la maison sont illustrés par les anciennes illustrations anatomiques animées de weighttraining.guide quand elles existent, et par des images **RepDB** (paires `start`/`peak` alternées quand elles existent) pour les autres et les exercices de salle, avec suivi des séries, chrono de repos et statistiques hebdomadaires. Le projet vit dans une **application mobile Expo / React Native** (`mobile/`) et dans la **PWA** à la racine du dépôt, déployée sur Vercel ; les deux proposent les mêmes programmes. L’application n’est pas publiée sur l’App Store et reste à usage personnel. L’ancien programme Full body A/B est archivé dans [`archive/ancien-programme/`](archive/ancien-programme/README.md).

- [Lancement](#lancement)
- [Application mobile](#application-mobile)
- [PWA historique](#pwa-historique)
- [Données personnelles et usage](#données-personnelles-et-usage)
- [Structure du dépôt](#structure-du-dépôt)
- [Documentation](#documentation)

## Lancement

### Application mobile (recommandé)

Prérequis : Node.js 22 et npm. Pour un dev build iOS : macOS avec Xcode ; pour Android : Android Studio et un émulateur.

- **Expo Go** (test rapide, sans build) :

  ```bash
  cd mobile
  npm ci
  npx expo start --go
  ```

  Scanner le QR code avec Expo Go. Optionnel : copier `mobile/.env.example` vers `mobile/.env` pour renseigner les clés publiques Supabase (`EXPO_PUBLIC_*`) ; aucune n’est nécessaire aujourd’hui.

- **Dev build sur appareil iOS** (l’écran allumé et les sons nécessitent un dev build) :

  ```bash
  cd mobile
  npx expo run:ios --device
  ```

  Détails (signature, Expo Go vs dev build, Android, prebuild) dans [`mobile/README.md`](mobile/README.md).

### PWA historique

- **Le plus simple** : ouvrir `index.html` dans un navigateur récent (Safari, Chrome, Firefox, Edge). Tout fonctionne aussi en ouvrant le fichier directement, sans serveur.
- **Ou avec un petit serveur local** :

  ```bash
  python3 -m http.server 8080
  ```

  puis ouvrir <http://localhost:8080>.

- **Sur iPhone / Android** : « Partager → Sur l’écran d’accueil » (le manifeste et les icônes sont inclus). L’application s’ouvre alors en plein écran.

### Déploiement Vercel actuel

Le déploiement Vercel sert la **PWA historique** et les **pages légales HTML** : c’est un site statique sans build, avec HTTPS (nécessaire au service worker) et les en-têtes définis dans `vercel.json`. Le dossier `mobile/` est exclu du déploiement par `.vercelignore`, ainsi que les fichiers `*.md` (les pages légales sont donc rédigées en HTML à la racine).

- **Pages légales publiées** : `privacy.html` (politique de confidentialité, version `v1` du 26/12/2026) et `mentions-legales.html`, accessibles à côté de la PWA (par ex. `https://<domaine-vercel>/privacy.html` et `https://<domaine-vercel>/mentions-legales.html`) et reliées entre elles ainsi qu’au retour vers l’app (`index.html`). Le pied de page des réglages de la PWA pointe vers ces deux pages. Les mentions `[À COMPLÉTER : éditeur / e-mail de contact]` restent à renseigner par l’utilisateur avant diffusion.

- **Depuis le tableau de bord** : pousser le dossier dans un dépôt Git, puis *Add New → Project* → importer le dépôt. Framework Preset : **Other**, Build Command : vide, Output Directory : laisser par défaut (racine).
- **Avec la CLI** : depuis ce dossier,

  ```bash
  npx vercel        # aperçu
  npx vercel --prod # production
  ```

`vercel.json` configure le cache (service worker et manifeste revalidés, `assets/` et `icons/` mis en cache) et les en-têtes de sécurité ; `.vercelignore` exclut `.claude/`, `brand/`, `mobile/`, `repdb-free/`, `screenshots-inspiration/` et les fichiers Markdown du déploiement.

## Application mobile

L’application mobile reprend le programme et les parcours de la PWA dans une app native Expo, avec `mobile/` comme racine.

- **Stack** : Expo SDK 58, React Native 0.88, React 19, Expo Router, TypeScript strict, AsyncStorage (persistance locale derrière une interface remplaçable), Reanimated 4 et Gesture Handler. Tests Jest + React Native Testing Library ; ESLint et Prettier.
- **Coach IA (P5)** : code livré (écran `/coach`, Edge Function `supabase/functions/ai-coach/**`, migration `20261226000011_p5_ai_coach.sql` **appliquée**, correctifs `20261226000012_p5_fixes.sql` **préparés non appliqués**, fonction **non déployée**) sur offres gratuites **Groq** puis bascule **NVIDIA NIM**, appelées uniquement depuis l'Edge Function Supabase qui garde les clés côté serveur ; compte connecté + consentement requis, quotas 20 messages/jour/compte, limitation IP secondaire (empreinte HMAC), contexte borné, proposition de séance validée Zod (catalogue uniquement) ouverte dans le créateur sans sauvegarde automatique, transparence UE AI Act et « pas un dispositif médical ». Reste au coordinateur : appliquer 0012, exécuter le gate Deno, poser les secrets et déployer `ai-coach` (voir `supabase/README.md` et `mobile/README.md`).
- **État actuel** : lots **P0** livrés (socle Expo, design system et thèmes, domaine et migration `fullbody.v1`, persistance AsyncStorage, écrans Séances et Progrès avec réglages dans Progrès, lecteur, repos et chrono de gainage, écran allumé / son / haptique, import des données PWA, tests et CI, flows Maestro), **P2.1 à P2.4** livrés (catalogue de 87 exercices avec recherche et filtres, programmes locaux prédéfinis et personnels, éditeur de séance, lecteur / historique / statistiques génériques pour tous les programmes, schéma de données v3), **P6.1** livré (benchmark design), **P1 complet** (P1.1 à P1.5 : schéma Supabase et RLS, comptes OTP optionnels, liaison local → compte et suppression, synchronisation offline-first avec conflits/tombstones, **P1.5** consentement/export/pages légales HTML livré), **P2.2b** livré (synchronisation des programmes personnalisés via le moteur P1.4), **P3 complet** (**P3.1 à P3.3 livrés** : réglages des rappels jours/heure/fuseau/programme synchronisés via `user_settings`, notifications locales `expo-notifications` avec explication avant permission, canal Android dédié, replanification fuseau/heure d'été, deep link vers la séance proposée, gestion des rappels sans permission ; **P3.3** ajout au calendrier système `expo-calendar` : accès écriture seule iOS 17+, calendrier dédié « Soma » sur Android, identifiants persistés dans `soma.reminders.calendar.v1`, suppression limitée aux événements créés sans doublon, récupération manuelle « J'ai supprimé les séances dans Calendrier » sur iOS 17+ écriture seule où `expo-calendar` ne permet pas la suppression automatique — dev build requis, `expo-calendar` n'étant pas dans Expo Go SDK 58, où l'option est désactivée avec le libellé « Nécessite un dev build (expo-calendar indisponible dans Expo Go). ») et **P4 livré côté mobile** (**P4.1b, P4.2, P4.3** : partage d'un instantané de programme via lien `share.html`/scheme `soma://share/<jeton>` + code court, écoute des deep links, page web `share.html` et fichiers `.well-known` AASA/App Links, aperçu et import en copie dans « Mes programmes » avec gestion déjà importé/invalide/hors ligne/limite 20, liste des partages émis et révocation confirmée — les copies déjà importées restent utilisables ; **P4.1a** : migration `0009_p4_shares.sql` **appliquée** (`shares`/`share_imports`/RPC `soma_*`/RLS) et correctifs de revue `0010_p4_fixes.sql` **préparés non appliqués** — grants `shares` en lecture seule, plafond 50 partages actifs, consentement version courante, révocation des liens au retrait du consentement, purge `soma_purge_shares`, documentés dans `supabase/README.md`). L'app Expo couvre le parcours : séances Push / Pull maison (4 séances) et PPL salle (6 séances, variantes 3 et 6 jours), lecteur, repos, chronos de tenue, audio / haptique / écran allumé, import PWA, programmes personnalisés, création de séance, suivi des progrès, rappels locaux et calendrier, compte optionnel, synchronisation, consentement/confidentialité et export, partage/import de programmes, et **P5 coach IA livré côté code** (écran `/coach`, historique/quota, proposition de séance vers le créateur, Edge Function `ai-coach` Groq → NVIDIA NIM, migration `0011_p5_ai_coach.sql` **appliquée**, correctifs `0012_p5_fixes.sql` **préparés non appliqués**, fonction **non déployée**, clés serveur à poser). Restent à venir : un éventuel lot design **P6.2+** ; les migrations Supabase **0001 à 0008 sont appliquées et vérifiées** (dont la migration P3 `0008` des colonnes de rappels sur `user_settings` ; P3.3 calendrier reste 100 % local et n'ajoute aucune migration), **0009 (P4)** et **0011 (P5)** sont appliquées, les correctifs **0010 (P4)** et **0012 (P5)** sont préparés, non appliqués.
- **CI mobile** : `.github/workflows/mobile-ci.yml` se déclenche sur `push` et `pull_request` touchant `mobile/**` ou le workflow ; Node 22, `npm ci`, `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test`. Aucun secret, aucune publication, aucun déploiement. Les flows Maestro (`mobile/.maestro/flows/`) sont prévus pour un lancement manuel sur simulateur iOS avec un dev build (non exécutés dans cet environnement), pas dans la CI.
- **Pour aller plus loin** : [`mobile/README.md`](mobile/README.md) (lancement, dev build, Maestro, configuration), [`mobile/PARITY.md`](mobile/PARITY.md) (checklist de parité PWA → mobile), [`docs/PLAN-ISSUES.md`](docs/PLAN-ISSUES.md) et [`docs/SUB-ISSUES.md`](docs/SUB-ISSUES.md) (phases et lots).

## PWA historique

La PWA conserve son fonctionnement d’origine : aucune dépendance, aucun build, aucun framework. Elle est servie telle quelle depuis la racine du dépôt.

### PWA et hors-ligne

- `sw.js` précache la coquille de l’application (HTML, CSS, JS, manifeste, icônes et les 98 illustrations des programmes) et la sert hors ligne ; les navigations passent par le réseau d’abord, avec repli sur le cache.
- Le service worker est enregistré par `app.js` au chargement de la page. Il ne s’active qu’en HTTPS ou sur `localhost` (ouvrir `index.html` en `file://` reste possible, sans hors-ligne).
- **Mettre à jour l’application** : après modification de `index.html`, `styles.css`, `app.js` ou d’une illustration, incrémenter `CACHE_NAME` dans `sw.js` (et les paramètres `?v=` correspondants dans `index.html` et `PRECACHE_FILES`).

### Programme Push / Pull (4 séances)

- **Push A (lundi)** : Pecs, triceps, abdos bas — 7 exercices, 22 séries.
- **Pull A (mardi)** : Force aux tractions — 7 exercices, 23 séries.
- **Push B (jeudi)** : Haut des pecs, épaules, obliques — 7 exercices, 22 séries.
- **Pull B (vendredi)** : Volume dos et bras — 6 exercices, 19 séries.
- **Règles** : 4 séances par semaine, 5 min d’échauffement avant chacune, repos de 60 à 90 s (2 à 3 min sur les tractions), garder 1 à 2 reps en réserve. Tractions : quand 6 × 1 est facile, passer à 6 × 2 puis 5 × 3 ; tester le maximum toutes les 2 semaines, au début de Pull A.
- **Matériel** : un haltère de 6 kg, deux chaises, un escalier pour les tractions.

### Programme PPL salle (6 séances : 3 jours ou 6 jours)

Programme classique de salle avec matériel complet (barre, haltères, machines, poulies), construit sur des principes de coaching reconnus : polyarticulaires lourds en début de séance, isolation ensuite, 1 à 2 reps en réserve, 5 à 10 min d’échauffement, repos 60–90 s sur l’isolation et 2 à 3 min sur squat, soulevé de terre et développé couché. Aucun programme de coach n’étant enregistré dans le dépôt, il s’agit d’un PPL équilibré original (pas la copie d’un programme payant).

- **Variante 3 jours** : Push A → Pull A → Legs A (une fois par semaine, cycle par défaut).
- **Variante 6 jours** : enchaîne les six séances Push A → Pull A → Legs A → Push B → Pull B → Legs B → Push A.
- **Push A** : Développé couché à la barre (4 × 6-10), développé incliné aux haltères (3 × 8-12), développé épaules haltères (3 × 8-12), élévations latérales (3 × 12-15), écarté à la poulie (3 × 12-15), extension triceps à la poulie (3 × 10-15) — 6 exercices, 19 séries.
- **Pull A** : Tirage vertical à la poulie (4 × 8-12), rowing à la machine (4 × 8-10), tirage horizontal à la poulie (3 × 10-12), face pull (3 × 12-15), curl barre EZ (3 × 8-12), curl marteau (3 × 10-15), relevés de genoux suspendu (3 × 8-12) — 7 exercices, 23 séries.
- **Legs A** : Squat à la barre (4 × 6-10), presse à cuisses (3 × 10-12), soulevé de terre roumain (3 × 8-12), leg curl allongé (3 × 10-15), mollets debout à la machine (4 × 12-15), crunch assis à la machine (3 × 12-15) — 6 exercices, 20 séries.
- **Push B** : Développé incliné à la barre (4 × 6-10), développé couché aux haltères (3 × 8-12), développé épaules à la machine (3 × 10-12), élévations latérales à la poulie (3 × 12-15), écarté à la poulie (3 × 10-12), développé couché prise serrée (3 × 8-12) — 6 exercices, 19 séries.
- **Pull B** : Tirage vertical prise serrée (3 × 8-12), rowing haltère un bras (3 × 8-12 par bras), rowing haltères sur banc incliné (3 × 10-12), pull-over à la poulie bras tendus (3 × 12-15), oiseau à la machine (3 × 12-15), curl incliné aux haltères (3 × 10-12), curl à la poulie (3 × 10-15) — 7 exercices, 21 séries.
- **Legs B** : Hyperextension inversée à la machine (4 × 10-12), hack squat (3 × 10-12), abduction à la machine (3 × 15-20), leg extension (3 × 12-15), leg curl assis (3 × 10-15), mollets assis à la machine (4 × 15-20), crunch assis à la machine (3 × 15-20) — 7 exercices, 23 séries.

### Ce que fait la PWA

- **Deux programmes prédéfinis** : un sélecteur au-dessus de la carte héro permet de passer de **Push / Pull maison** (4 séances, cycle Push A → Pull A → Push B → Pull B) à **PPL salle** (6 séances, Push A → Pull A → Legs A → Push B → Pull B → Legs B). Chaque programme garde sa propre séance sélectionnée et sa progression ; le sélecteur est verrouillé pendant une séance active.
- **Séances génériques** : chaque séance affiche ses exercices (~35 à 50 min) avec leur illustration, les muscles ciblés, les séries/répétitions et le conseil d’exécution. La séance suivante est proposée automatiquement dans le cycle du programme courant.
- **Illustrations animées** : quand RepDB fournit deux poses (`start` et `peak`), la PWA les alterne en boucle pour animer le mouvement (image fixe `main` sinon, emplacement vide si aucune image n’est disponible ; animation désactivée en mouvement réduit).
- **Lecteur de séance** : validation série par série, correction possible en touchant un rond, passage d’un exercice à l’autre, mise en pause et reprise. Tout est conservé : un rechargement de page reprend la séance exactement où elle en était.
- **Chronos de tenue** : sur les exercices en secondes (suspension à la barre, hollow hold, gainage latéral), un chronomètre intégré au lecteur permet de lancer, mettre en pause, reprendre ou réinitialiser la tenue ; l’anneau se remplit jusqu’à l’objectif et un carillon avec vibration signale l’objectif atteint. Le temps en cours est conservé même si l’on met la séance en pause.
- **Chrono de repos** : 90 s sur les exercices polyarticulaires, 60 s sur les autres, 150 s sur les tractions (réglable de −15 s / +15 s). Un léger carillon signale la fin, avec vibration quand l’appareil la prend en charge. On peut aussi passer le repos en glissant la feuille vers le bas.
- **Écran allumé** : tant que l’application est ouverte et visible, l’écran ne se met plus en veille automatiquement (Screen Wake Lock, réactivé au retour au premier plan et au toucher, requis par iOS). Sur iPhone installé sur l’écran d’accueil, iOS 18.4 minimum est nécessaire. Le verrouillage manuel et le mode faible consommation du téléphone restent prioritaires.
- **Fin de séance** : récapitulatif (durée, séries validées, exercices terminés), enregistrement dans l’historique et proposition de la séance suivante. Passer tous les exercices sans valider de série abandonne proprement la séance.
- **Progrès** : objectif de 4 séances par semaine, jours de la semaine, statistiques globales, historique des 8 dernières séances et repères de progression adaptés au programme courant (Push / Pull ou PPL salle).
- **Réglages** : apparence Auto / Clair / Sombre, son de fin de repos, export des données (fichier JSON à importer dans l’app mobile) et effacement des données avec confirmation. Le pied de page « À propos » affiche l’attribution **Exercise data by RepDB (repdb.co)**.
- **100 % local** : les données tiennent dans `localStorage` (clé `fullbody.v1`, conservée de l’ancien nom pour ne pas perdre les données). Aucun compte, aucun appel réseau ; le seul transfert est l’export JSON déclenché par l’utilisateur.

> L’ancien programme Full body A/B (2 séances, 10 exercices chacune, illustrations weighttraining.guide) est conservé dans `archive/ancien-programme/` (archive non déployée) et ses exercices restent disponibles dans le catalogue mobile pour les programmes personnalisés existants.

### Design de la PWA

Le design suit les principes du brief Apple Design :

- **Réponse et fluidité** : retour au toucher dès l’appui, contrôle segmenté que l’on peut faire glisser au doigt (le pill suit le doigt avec bande élastique aux extrémités, puis un ressort à projection de vélocité choisit la séance).
- **Ressorts interruptibles** : les feuilles modales, le pill segmenté et l’indicateur d’onglet sont animés par un vrai ressort (masse-ressort-amorti) et peuvent être interrompus ou repris à tout moment. Les feuilles se ferment en les tirant par leur poignée, avec continuité de vitesse.
- **Matières** : barre d’onglets en verre dépoli qui laisse défiler le contenu dessous, carte « prochaine séance » sombre à halo chaud, tuiles d’illustration sur papier clair.
- **Typographie** : police système (SF Pro sur Apple), titres à interlettrage négatif, texte courant à interlignage confortable, chiffres tabulaires pour le chrono et les compteurs, hiérarchie par poids + taille + encre.
- **Accessibilité** : contrôles tactiles à 44 px minimum (la poignée de glissement des feuilles est une bande pleine largeur), contrastes des textes et boutons ≥ 4,5:1 dans les deux thèmes, libellés ARIA, piège de focus dans les feuilles, fermeture par Échap, focus rendu à l’élément d’origine, `aria-live` pour les messages, respect de `prefers-reduced-motion`, `prefers-reduced-transparency` et `prefers-contrast: more`. Les animations sont remplacées par des changements instantanés ou de simples fondus quand les mouvements sont réduits.
- **Thème** : clair / sombre automatique d’après le système, ou forçable dans Réglages. Les illustrations restent sur un fond papier clair pour rester lisibles dans les deux thèmes.

### Illustrations de la PWA et du catalogue mobile

Le programme Push / Pull utilise **24 exercices distincts** (27 lignes de séance, certains exercices revenant sur deux séances avec des séries/reps/conseils adaptés). Le programme **PPL salle** utilise **34 exercices distincts** (39 lignes de séance) : 28 exercices de salle `GYM_EXERCISES` (barre, haltères, machines, poulies, paires `start`/`peak` RepDB), **4 exercices machine** (`MACHINE_EXERCISES` : rowing à la machine, crunch assis à la machine, hyperextension inversée à la machine, abduction à la machine) illustrés par des planches anatomiques **weighttraining.guide** et des exercices du catalogue réutilisés (dont `developpe-epaules-halteres` à image fixe). Pour le programme maison, les anciennes illustrations anatomiques **weighttraining.guide** (WebP 700 × 700, usage personnel) sont réutilisées quand elles existent ; les autres exercices et le programme PPL salle utilisent le dataset **RepDB** Free Tier (`repdb-free/images/flat/`, WebP 512 × 512). Les fichiers sont embarqués localement dans `assets/` (PWA) et `mobile/assets/exercises/` (mobile) : **98 fichiers** dans `assets/` PWA ; côté mobile **113 fichiers** (dont 11 images fixes des ajouts du catalogue, 4 illustrations weighttraining.guide des exercices machine et les 20 fichiers historiques conservés pour les programmes personnalisés existants).

- **Attribution obligatoire** : « Exercise data by [RepDB](https://repdb.co) » — visible dans l’écran **À propos** (Progrès → Réglages → À propos sur mobile, pied de page « À propos » de la PWA), l’écran Séances, les mentions légales et ce README. Les illustrations historiques adaptées de [weighttraining.guide](https://weighttraining.guide/) sont créditées sur la PWA.
- **Animation** : les anciennes illustrations weighttraining.guide sont animées nativement (WebP animé) ; quand `imgPeak` existe, l’interface alterne `img` (pose de départ) et `imgPeak` (pose haute) en fondu ; en mouvement réduit, seule la pose de départ est affichée. Aucune image n’est donnée en entrée à une IA générative.
- **Source et redistribution** : `repdb-free/` (dataset source) n’est **pas versionné** ni déployé (ignoré par `.gitignore` et `.vercelignore`) ; seules les images nécessaires sont copiées. Voir `repdb-free/LICENSE.md` (archive locale).

| Séance | # | Exercice | Fichier(s) | Type |
| --- | --- | --- | --- | --- |
| Push A (lundi) | 1 | Pompes | `pompes.webp` | Ancienne animée |
| Push A | 2 | Pompes inclinées | `pompes-inclinees.webp` | Fixe RepDB |
| Push A | 3 | Dips entre chaises | `dips.webp` | Ancienne animée |
| Push A | 4 | Pompes diamant | `pompes-diamant.webp` | Ancienne animée |
| Push A | 5 | Élévations latérales | `elevations-laterales.webp` | Ancienne animée |
| Push A | 6 | Relevés de jambes | `releves-jambes.webp` | Ancienne animée |
| Push A | 7 | Crunch au sol | `crunch.webp` | Ancienne animée |
| Pull A (mardi) | 1 | Suspension à la barre | `dead-hang-main.webp` | Fixe RepDB |
| Pull A | 2 | Tractions scapulaires | `scapular-pull-ups-start.webp` + `scapular-pull-ups-peak.webp` | Alternée RepDB |
| Pull A | 3 | Tractions | `tractions-pronation.webp` | Ancienne animée |
| Pull A | 4 | Tractions négatives | `negative-pull-ups-start.webp` + `negative-pull-ups-peak.webp` | Alternée RepDB |
| Pull A | 5 | Rowing haltère un bras | `rowing-haltere.webp` | Ancienne animée |
| Pull A | 6 | Curl haltère | `curl.webp` | Ancienne animée |
| Pull A | 7 | Hollow hold | `hollow-body-hold-main.webp` | Fixe RepDB |
| Push B (jeudi) | 1 | Pompes inclinées | `pompes-inclinees.webp` | Fixe RepDB |
| Push B | 2 | Pike push-ups | `pike-push-ups-start.webp` + `pike-push-ups-peak.webp` | Alternée RepDB |
| Push B | 3 | Pompes archer | `archer-push-ups-start.webp` + `archer-push-ups-peak.webp` | Alternée RepDB |
| Push B | 4 | Extension triceps au-dessus de la tête | `triceps.webp` | Ancienne animée |
| Push B | 5 | Élévations latérales | `elevations-laterales.webp` | Ancienne animée |
| Push B | 6 | Rotation russe | `rotation-russe.webp` | Ancienne animée |
| Push B | 7 | Gainage latéral | `side-plank-main.webp` | Fixe RepDB |
| Pull B (vendredi) | 1 | Tractions (pronation) | `tractions-pronation.webp` | Ancienne animée |
| Pull B | 2 | Rowing haltère un bras | `rowing-haltere.webp` | Ancienne animée |
| Pull B | 3 | Oiseau haltère | `oiseau-haltere.webp` | Ancienne animée |
| Pull B | 4 | Superman | `superman.webp` | Ancienne animée |
| Pull B | 5 | Curl marteau | `curl-marteau.webp` | Ancienne animée |
| Pull B | 6 | Relevés de genoux suspendu | `hanging-knee-raise-start.webp` + `hanging-knee-raise-peak.webp` | Alternée RepDB |

Le catalogue mobile contient en plus les **11 exercices ajoutés** (`CATALOG_ADDITIONS` : `dips-banc`, `rowing-elastique`, `tirage-haltere`, `squat-gobelet`, `fentes`, `pont-fessier`, `hip-thrust`, `planche-laterale`, `mountain-climbers`, `burpees`, `developpe-epaules-halteres`), chacun avec une image fixe RepDB, les **32 exercices de salle** (`GYM_EXERCISES`, équipements `barbell`, `dumbbell`, `machine`, `cable`), chacun avec une paire `start`/`peak`, les **4 exercices machine** (`MACHINE_EXERCISES`, illustrations weighttraining.guide), et les **20 exercices de l’ancien programme** conservés pour la compatibilité des programmes personnalisés. `CATALOG` compte 87 exercices, tous illustrés ; `EXERCISE_IMAGE_FILES` mappe les 113 fichiers WebP présents dans `mobile/assets/exercises/`.

**Archivage de l’ancien programme** : les 20 illustrations historiques (weighttraining.guide, usage personnel) restent dans `archive/ancien-programme/assets-pwa/` et dans `mobile/assets/exercises/` ; celles utilisées par le programme maison sont aussi copiées dans `assets/`. Les images RepDB devenues inutiles sont archivées dans `archive/ancien-programme/repdb-programme-push-pull/`. Le dossier `archive/` est exclu du déploiement Vercel.

### Structure de la PWA

```
.
├── index.html              # structure de l’application et icônes SVG
├── styles.css              # design system, thèmes, feuilles, animations
├── app.js                  # programme, état local, lecteur, repos, progrès, export
├── sw.js                   # service worker (précache et hors-ligne)
├── assets/                 # 98 illustrations (18 weighttraining.guide + 14 RepDB Push / Pull + 66 RepDB salle)
├── archive/ancien-programme/ # ancien Full body A/B + ses 20 illustrations weighttraining.guide (non déployé)
├── icons/                  # icônes PWA et icône Apple
├── favicon.svg / favicon.ico
├── manifest.webmanifest
├── vercel.json             # en-têtes et déploiement Vercel
├── .vercelignore
└── brand/                  # masters de l’icône, concepts et guide (non déployé)
```

### Icône

L’icône est un **B** dont les deux bols sont deux plaques de fonte percées (séances A / B), en terracotta clair `#FF8259` sur tuile sombre à halo chaud — variante **Nuit chaude** retenue parmi huit propositions (`brand/variantes.png`). Elle a été conçue avec le skill [`logo-design`](https://github.com/kaankiziltug/logo-design-skill), installé dans `.claude/skills/logo-design/` ; les masters, les planches de concepts et variantes, ainsi que le guide d’utilisation sont dans `brand/` (`brand/GUIDELINES.md`).

### Notes techniques de la PWA

- Aucun framework, aucun bundler : HTML, CSS et JavaScript natifs. `app.js` est un IIFE en mode strict ; `localStorage` est encapsulé dans des `try/catch` (si le stockage est indisponible, l’application continue de fonctionner en mémoire).
- Un ancien état PWA `fullbody.v1` ou v2 avec une séance active A/B sans snapshot est conservé comme séance active avec les exercices de l’ancien programme (`LEGACY_PROGRAM`) ; les autres états restent migrés sans perte. Les identifiants de séance PPL (`push-a`, `pull-a`, `legs-a`, `push-b`, `pull-b`, `legs-b`) sont globalement uniques : un export PWA contenant une sélection, une séance active ou un historique PPL est reconnu et importé dans le mobile sous « PPL salle ».
- Les illustrations animées utilisent la paire `start`/`peak` RepDB alternée en fondu par CSS (fondu de 2 s, poses tenues), avec `img` comme image fixe de repli et `prefers-reduced-motion` qui fige la pose de départ.
- **À propos** : le lien RepDB du pied de page ouvre <https://repdb.co> ; l’attribution est reprise dans la PWA, l’app mobile et les pages légales.
- Vérifié avec Playwright sur Chromium : mobile 390 × 844 et 320 px, téléphone en paysage (667 × 375 et 844 × 390), desktop 800 × 600, thèmes clair/sombre, mouvement réduit, hors-ligne via le service worker, ouverture directe en `file://`. Les contrôles couvrent le parcours complet (glissement du sélecteur, fiche, chrono et fin naturelle du repos, pause/reprise, rechargement, fin de séance, effacement, clavier, focus, contrastes, cibles tactiles, persistance). Les scripts de test ne sont pas inclus dans le dépôt.

## Données personnelles et usage

- **Usage personnel, pas de publication App Store** : Soma n’est pas distribué sur l’App Store (issues #4 et #5 fermées). L’app mobile s’installe via Expo Go ou un dev build sur appareils personnels.
- **Illustrations** : les illustrations et données d’exercices du programme et du catalogue proviennent de RepDB (licence Free Tier, usage dans l’application avec attribution visible obligatoire « Exercise data by RepDB (repdb.co) ») ; le dataset source `repdb-free/` n’est pas versionné ni redistribué et aucune image n’est modifiée par une IA générative. Les illustrations weighttraining.guide (usage strictement personnel) sont réutilisées par le programme maison et les 4 exercices machine du PPL salle ; les originaux restent archivés dans `archive/ancien-programme/` et les copies mobiles restent disponibles pour les programmes personnalisés existants.
- **PWA historique** : aucune donnée n’est envoyée à un service tiers ni à un compte. Les séances et réglages restent dans le `localStorage` de l’appareil ; le seul transfert possible est l’export JSON déclenché par l’utilisateur (pour l’app mobile). Le site étant hébergé sur Vercel, la simple consultation télécharge les fichiers statiques et les requêtes normales d’hébergement sont traitées par Vercel.
- **Application mobile** : sans compte, les données restent uniquement sur l’appareil (AsyncStorage) et l’app ne fait aucun appel réseau de données ; les seuls accès externes sont les liens facultatifs vers repdb.co (attribution) ouverts à la demande. La connexion par code e-mail (OTP) transmet l’e-mail à Supabase Auth et crée le compte technique **avant** l’étape de consentement (base contractuelle). Le consentement explicite affiché dans l’écran Compte (case non pré-cochée, version de politique `v1 (26/12/2026)`) porte sur la synchronisation des données de séance (réglages, programmes personnalisés, historique, preuve de consentement). En cas de refus, le compte est supprimé côté serveur si la connexion le permet, la session locale est effacée et aucune donnée de séance n’est envoyée ; hors ligne, un message honnête indique que le compte n’a pas pu être supprimé. Le consentement peut être retiré dans Compte → Confidentialité (retrait enregistré pour toutes les versions actives, déconnexion, synchronisation suspendue jusqu’à nouvel accord ; un retrait fait sur un autre appareil est détecté avant le prochain cycle de synchronisation). Les droits RGPD s’exercent dans l’app : **Exporter mes données** (JSON local avec preuve de consentement + cloud si connecté et consenti, fichier temporaire supprimé après partage, bouton « Copier le JSON »), **Supprimer mon compte** (Compte → Zone de danger, efface les données serveur et locales) et **Effacer mes données** (Progrès → Réglages : efface uniquement cet appareil — historique, programmes personnalisés, séance en cours — en conservant thème, son et preuve locale de consentement ; les données du compte ne sont pas supprimées et peuvent revenir à la prochaine synchronisation). Les pages `privacy.html` et `mentions-legales.html` (placeholders `[À COMPLÉTER : éditeur / e-mail]` à renseigner) détaillent bases légales, âge de 15 ans, durées de conservation par table (y compris `shares` et `share_imports` pour le partage P4), sous-traitants (Supabase, Vercel, Expo/EAS, GitHub ; fournisseurs du coach IA Groq et NVIDIA NIM, utilisés uniquement avec un compte connecté et consenti), transferts hors UE et absence de cookies/traceurs. **Partage de programme (P4)** : réservé aux comptes connectés **avec consentement P1.5 valide** (vérifié côté app et dans la RPC `soma_create_share`) ; un partage est un lien vers un instantané figé sans donnée personnelle (le jeton 128 bits n'est retourné qu'une fois et stocké haché SHA-256 côté serveur ; seul le hash est conservé). Le destinataire peut résoudre un lien sans compte (`soma_resolve_share` accessible à `anon`) et l'importer **en copie locale** dans « Mes programmes » ; révoquer un lien (ou retirer son consentement, correctif 0010) bloque les nouveaux imports et retire le lien, les copies déjà importées restant utilisables ; supprimer un programme révoque best-effort ses liens actifs ; les liens révoqués/expirés anciens sont purgés après 30 jours (correctif 0010) et les traces locales d'import (`soma.share.imports.v1`) sont effacées par « Effacer mes données ». La page statique `share.html` (Vercel) lit `?t=` ou `#t=`, affiche le code, tente d'ouvrir l'app via `soma://share/<jeton>` et sert de repli ; `.well-known/apple-app-site-association` et `.well-known/assetlinks.json` (empreinte Android placeholder à remplacer) activent les liens universels/App Links quand `EXPO_PUBLIC_SITE_URL` est défini en **https** (un site http retombe sur le scheme). **Coach IA (P5)** : compte connecté + consentement `privacy_policy` valide requis ; appels uniquement depuis l'Edge Function Supabase `ai-coach` (clés Groq / NVIDIA NIM côté serveur, jamais dans l'app), bascule automatique Groq → NVIDIA NIM, quota 20 messages/jour/compte (UTC) + limitation IP secondaire (60/24 h, empreinte HMAC-SHA256), contexte borné (programme/historique résumé/catalogue, sans e-mail ni identifiant), historique `ai_conversations`/`ai_messages` supprimable dans le coach (confirmation) et purgé avec le compte (`delete_own_account`), inclus dans l'export JSON du compte, quotas `ai_usage`/`ai_ip_usage` purgés globalement au plus après 30 jours (`ai_usage` aussi supprimé avec le compte, `ai_ip_usage` par empreinte HMAC non liée au compte). Transparence UE AI Act (« tu dialogues avec une IA ») et « Soma n'est pas un dispositif médical » dans l'écran et dans `privacy.html` ; aucune promesse médicale, aucun paywall/IAP, repli vers la création manuelle si les fournisseurs gratuits sont saturés. Proposition de séance validée Zod (catalogue uniquement) préremplissant le créateur sans sauvegarde automatique. La migration `20261226000011_p5_ai_coach.sql` est **appliquée**, les correctifs `20261226000012_p5_fixes.sql` sont **préparés non appliqués** et l'Edge Function est **non déployée** (clés fournisseurs à poser par le coordinateur). Côté Supabase, les migrations 0001 à 0008 et 0009 (P4) ainsi que 0011 (P5) sont **appliquées**, les correctifs `20261226000010_p4_fixes.sql` et `20261226000012_p5_fixes.sql` sont **préparés, non appliqués**. Les rappels restent **100 % locaux** : aucune donnée n'est envoyée à un service de notifications, et aucun push distant n'est utilisé (seuls les réglages de rappels, si un compte est connecté et consenti, sont synchronisés dans `user_settings`). L'ajout au calendrier système (P3.3) écrit uniquement les séances planifiées dans le calendrier de l'appareil (calendrier dédié « Soma » sur Android, calendrier par défaut en accès écriture seule sur iOS, sans clé d'accès complet) et ne transmet rien à un serveur ; sur iOS 17+ en écriture seule, la suppression automatique n'étant pas autorisée par `expo-calendar`, l'utilisateur supprime les séances dans Calendrier puis confirme « J'ai supprimé les séances dans Calendrier » pour réinitialiser le suivi.

## Structure du dépôt

```
.
├── index.html, styles.css, app.js, sw.js   # PWA historique à la racine
├── privacy.html, mentions-legales.html     # pages légales publiées (Vercel)
├── share.html                              # page de partage P4 (lien universel + repli code court)
├── .well-known/apple-app-site-association, .well-known/assetlinks.json  # liens universels/App Links
├── assets/, icons/, favicon.*, manifest.webmanifest
├── vercel.json                 # cache et en-têtes Vercel (PWA et pages légales)
├── .vercelignore               # exclut .claude/, brand/, mobile/, repdb-free/, screenshots-inspiration/, *.md
├── mobile/                     # application Expo / React Native
│   ├── app/                    # routes Expo Router (onglets Séances, Progrès, programmes, éditeur de séance, lecteur, compte, confidentialité)
│   ├── src/                    # domaine (catalogue 87 exercices, programmes prédéfinis Push / Pull et PPL salle, programmes personnels, schéma v3 + rappels), stockage AsyncStorage, écrans, lecteur générique, feedback, thème, UI, import PWA, legal/export, auth/cloud/sync, reminders (occurrences, plan, notifications locales, calendrier système)
│   ├── assets/                 # icônes, splash, sons, 113 illustrations (24 poids lourds weighttraining.guide + 14 RepDB Push / Pull + 64 RepDB PPL + 11 RepDB ajouts)
│   ├── __tests__/              # tests Jest + RNTL
│   ├── .maestro/               # flows e2e Maestro
│   ├── app.json / app.config.ts / eas.json
│   ├── README.md, PARITY.md, AGENTS.md
│   └── package.json, tsconfig.json, …
├── docs/                       # PLAN-ISSUES.md, SUB-ISSUES.md, DESIGN-BENCHMARK.md
├── .github/workflows/mobile-ci.yml  # CI mobile (typecheck, lint, format, tests)
├── brand/                      # masters de l’icône, concepts et guide
├── .claude/skills/logo-design/ # skill de design d’icône installé
└── README.md
```

`mobile/ios/`, `mobile/android/`, `mobile/node_modules/` et `mobile/.env` sont générés ou locaux et ignorés par Git ; les dossiers natifs ne se modifient jamais à la main (passer par `app.json` / `app.config.ts` et `npx expo prebuild`).

## Documentation

- [`mobile/README.md`](mobile/README.md) — lancement Expo Go, dev build, scripts, CI, Maestro, configuration.
- [`mobile/PARITY.md`](mobile/PARITY.md) — checklist de parité PWA → mobile et écarts connus.
- [`mobile/AGENTS.md`](mobile/AGENTS.md) — règles de travail sur l’app mobile.
- [`docs/PLAN-ISSUES.md`](docs/PLAN-ISSUES.md) — plan complet et décisions (phases P0 à P6).
- [`docs/SUB-ISSUES.md`](docs/SUB-ISSUES.md) — découpage en lots et critères d’acceptation.
- [`docs/DESIGN-BENCHMARK.md`](docs/DESIGN-BENCHMARK.md) — benchmark design de référence (livré, lot P6.1).
