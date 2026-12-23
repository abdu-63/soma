# Soma — carnet d’entraînement

Application web de musculation simple, en français et pensée pour le téléphone : deux séances alternées **A / B**, 20 exercices illustrés (10 par séance) ciblant les différents faisceaux musculaires, suivi des séries, chrono de repos et statistiques hebdomadaires. Aucune dépendance, aucun build, aucune donnée envoyée sur Internet.

## Lancer l’application

- **Le plus simple** : ouvrir `index.html` dans un navigateur récent (Safari, Chrome, Firefox, Edge). Tout fonctionne aussi en ouvrant le fichier directement, sans serveur.
- **Ou avec un petit serveur local** :

  ```bash
  python3 -m http.server 8080
  ```

  puis ouvrir <http://localhost:8080>.

- **Sur iPhone / Android** : « Partager → Sur l’écran d’accueil » (le manifeste et les icônes sont inclus). L’application s’ouvre alors en plein écran.

## Déployer sur Vercel

Le projet est un site statique sans build : Vercel le sert tel quel, avec HTTPS (nécessaire au service worker) et les en-têtes définis dans `vercel.json`.

- **Depuis le tableau de bord** : pousser le dossier dans un dépôt Git, puis *Add New → Project* → importer le dépôt. Framework Preset : **Other**, Build Command : vide, Output Directory : laisser par défaut (racine).
- **Avec la CLI** : depuis ce dossier,

  ```bash
  npx vercel        # aperçu
  npx vercel --prod # production
  ```

`vercel.json` configure le cache (service worker et manifeste revalidés, `assets/` et `icons/` mis en cache) et les en-têtes de sécurité ; `.vercelignore` exclut `.claude/`, `brand/` et les fichiers Markdown du déploiement.

## PWA et hors-ligne

- `sw.js` précache la coquille de l’application (HTML, CSS, JS, manifeste, icônes et les 20 illustrations) et la sert hors ligne ; les navigations passent par le réseau d’abord, avec repli sur le cache.
- Le service worker est enregistré par `app.js` au chargement de la page. Il ne s’active qu’en HTTPS ou sur `localhost` (ouvrir `index.html` en `file://` reste possible, sans hors-ligne).
- **Mettre à jour l’application** : après modification de `index.html`, `styles.css`, `app.js` ou d’une illustration, incrémenter `CACHE_NAME` dans `sw.js` (et les paramètres `?v=` correspondants dans `index.html` et `PRECACHE_FILES`).

## Ce que fait l’application

- **Séances A et B** : les 10 exercices de chaque séance (~45 min) avec leur illustration, les muscles et faisceaux ciblés, les séries/répétitions et le conseil d’exécution. La séance suivante est proposée automatiquement en alternant A → B → A.
- **Ciblage des faisceaux** : chaque grand muscle est travaillé par plusieurs angles — abdos hauts (crunch), abdos bas (relevés de jambes), obliques (crunch latéral, rotation russe), transverse (gainage), pectoraux supérieur/moyen/inférieur (pompes déclinées, pompes, dips), deltoïdes antérieur/latéral/postérieur, triceps long/latéral, biceps/brachial, ischio-jambiers, fessiers, lombaires et mollets.
- **Lecteur de séance** : validation série par série, correction possible en touchant un rond, passage d’un exercice à l’autre, mise en pause et reprise. Tout est conservé : un rechargement de page reprend la séance exactement où elle en était.
- **Chrono de gainage** : sur l’exercice de gainage (40 s), un chronomètre intégré au lecteur permet de lancer, mettre en pause, reprendre ou réinitialiser la tenue ; l’anneau se remplit jusqu’à l’objectif et un carillon avec vibration signale les 40 s atteintes. Le temps en cours est conservé même si l’on met la séance en pause.
- **Chrono de repos** : 90 s sur les exercices polyarticulaires, 60 s sur les autres (réglable de −15 s / +15 s). Un léger carillon signale la fin, avec vibration quand l’appareil la prend en charge. On peut aussi passer le repos en glissant la feuille vers le bas.
- **Écran allumé** : tant que l’application est ouverte et visible, l’écran ne se met plus en veille automatiquement (Screen Wake Lock, réactivé au retour au premier plan et au toucher, requis par iOS). Sur iPhone installé sur l’écran d’accueil, iOS 18.4 minimum est nécessaire. Le verrouillage manuel et le mode faible consommation du téléphone restent prioritaires.
- **Fin de séance** : récapitulatif (durée, séries validées, exercices terminés), enregistrement dans l’historique et proposition de la séance suivante. Passer tous les exercices sans valider de série abandonne proprement la séance.
- **Progrès** : objectif de 3 séances par semaine, jours de la semaine, statistiques globales, historique des 8 dernières séances et repères de progression du programme.
- **Réglages** : apparence Auto / Clair / Sombre, son de fin de repos, effacement des données avec confirmation.
- **100 % local** : les données tiennent dans `localStorage` (clé `fullbody.v1`, conservée de l’ancien nom pour ne pas perdre les données). Aucun compte, aucun appel réseau.

## Design

Le design suit les principes du brief Apple Design :

- **Réponse et fluidité** : retour au toucher dès l’appui, contrôle segmenté que l’on peut faire glisser au doigt (le pill suit le doigt avec bande élastique aux extrémités, puis un ressort à projection de vélocité choisit la séance).
- **Ressorts interruptibles** : les feuilles modales, le pill segmenté et l’indicateur d’onglet sont animés par un vrai ressort (masse-ressort-amorti) et peuvent être interrompus ou repris à tout moment. Les feuilles se ferment en les tirant par leur poignée, avec continuité de vitesse.
- **Matières** : barre d’onglets en verre dépoli qui laisse défiler le contenu dessous, carte « prochaine séance » sombre à halo chaud, tuiles d’illustration sur papier clair.
- **Typographie** : police système (SF Pro sur Apple), titres à interlettrage négatif, texte courant à interlignage confortable, chiffres tabulaires pour le chrono et les compteurs, hiérarchie par poids + taille + encre.
- **Accessibilité** : contrôles tactiles à 44 px minimum (la poignée de glissement des feuilles est une bande pleine largeur), contrastes des textes et boutons ≥ 4,5:1 dans les deux thèmes, libellés ARIA, piège de focus dans les feuilles, fermeture par Échap, focus rendu à l’élément d’origine, `aria-live` pour les messages, respect de `prefers-reduced-motion`, `prefers-reduced-transparency` et `prefers-contrast: more`. Les animations sont remplacées par des changements instantanés ou de simples fondus quand les mouvements sont réduits.
- **Thème** : clair / sombre automatique d’après le système, ou forçable dans Réglages. Les illustrations restent sur un fond papier clair pour rester lisibles dans les deux thèmes.

## Illustrations

Les 20 fichiers utilisés sont dans `assets/` au format **WebP 700 × 700** : 9 animations (12 images : pause 1 s sur chaque pose, fondu de 600 ms, boucle de 3 s) et 11 images fixes (le gainage, le rowing haltère un bras, le squat et les 8 nouveaux exercices de ciblage).

| Exercice | Fichier | Séance |
| --- | --- | --- |
| Pompes | `assets/pompes.webp` | A |
| Tractions (pronation) | `assets/tractions-pronation.webp` | A |
| Dips entre deux chaises | `assets/dips.webp` | A |
| Curl biceps haltère | `assets/curl.webp` | A |
| Squat | `assets/squat.webp` | A |
| Gainage | `assets/gainage.webp` | A |
| Pompes déclinées | `assets/pompes-declinees.webp` | A |
| Crunch latéral au sol | `assets/crunch-lateral.webp` | A |
| Superman | `assets/superman.webp` | A |
| Élévations mollets unilatérales | `assets/elevations-mollets.webp` | A |
| Pompes diamant ou archer | `assets/pompes-diamant.webp` | B |
| Rowing haltère un bras | `assets/rowing-haltere.webp` | B |
| Élévations latérales haltère | `assets/elevations-laterales.webp` | B |
| Extension triceps haltère | `assets/triceps.webp` | B |
| Crunch au sol | `assets/crunch.webp` | B |
| Relevés de jambes | `assets/releves-jambes.webp` | B |
| Rotation russe au sol | `assets/rotation-russe.webp` | B |
| Oiseau haltère un bras | `assets/oiseau-haltere.webp` | B |
| Soulevé de terre roumain haltère | `assets/souleve-terre-roumain.webp` | B |
| Curl marteau haltère | `assets/curl-marteau.webp` | B |

- `pompes.webp` est le GIF fourni (animé, au format WebP d’origine), conservé tel quel.
- `pompes-pike.webp` utilise l’image de référence fournie pour la première pose et la seconde pose nettoyée de la même planche.
- Les autres animations sont adaptées des planches du site **weighttraining.guide** : recadrage d’une pose par planche, suppression des légendes et des repères, assemblage des deux poses sur un fond blanc 700 × 700, fondu identique à celui des pompes.
- `releves-jambes.webp` a été reconstruit avec les deux poses réalignées sur le même banc ; `rowing-haltere.webp`, `elevations-laterales.webp` et `crunch.webp` proviennent des planches one-arm row, lateral raise et crunch du même site.
- Les 9 illustrations fixes hors gainage et rowing (squat et les 8 nouveaux exercices de ciblage) sont recadrées d’une seule pose des planches **bodyweight squat**, **decline push-up**, **lying side hip raise**, **superman**, **standing dumbbell one-leg calf raise**, **weighted Russian twist**, **one-arm dumbbell bent-over lateral raise**, **dumbbell straight-leg deadlift** et **dumbbell hammer curl**, détourées et centrées sur fond blanc 700 × 700.
- **Droits** : les illustrations originales appartiennent à leurs auteurs / à weighttraining.guide. Elles conviennent ici à un usage personnel. Pour une diffusion publique de l’application, vérifie la licence des planches ou remplace les fichiers de `assets/` par des visuels dont tu détiens les droits (il suffit de conserver les mêmes noms de fichiers).

## Structure

```
.
├── index.html              # structure de l’application et icônes SVG
├── styles.css              # design system, thèmes, feuilles, animations
├── app.js                  # programme, état local, lecteur, repos, progrès
├── sw.js                   # service worker (précache et hors-ligne)
├── assets/                 # 20 illustrations (10 animées + 10 fixes)
├── icons/                  # icônes PWA et icône Apple
├── favicon.svg / favicon.ico
├── manifest.webmanifest
├── vercel.json             # en-têtes et déploiement Vercel
├── .vercelignore
├── brand/                  # masters de l’icône, concepts et guide (non déployé)
├── .claude/skills/logo-design/  # skill de design d’icône installé (non déployé)
└── README.md
```

## Icône

L’icône est un **B** dont les deux bols sont deux plaques de fonte percées (séances A / B), en terracotta clair `#FF8259` sur tuile sombre à halo chaud — variante **Nuit chaude** retenue parmi huit propositions (`brand/variantes.png`). Elle a été conçue avec le skill [`logo-design`](https://github.com/kaankiziltug/logo-design-skill), installé dans `.claude/skills/logo-design/` ; les masters, les planches de concepts et variantes, ainsi que le guide d’utilisation sont dans `brand/` (`brand/GUIDELINES.md`).

## Notes techniques

- Aucun framework, aucun bundler : HTML, CSS et JavaScript natifs. `app.js` est un IIFE en mode strict ; `localStorage` est encapsulé dans des `try/catch` (si le stockage est indisponible, l’application continue de fonctionner en mémoire).
- Les nouveaux exercices étant ajoutés en fin de séance, une séance déjà commencée avant la mise à jour est conservée et complétée avec les exercices manquants.
- Les animations sont des WebP animés, pris en charge nativement par Safari 14+, Chrome, Firefox et Edge.
- Vérifié avec Playwright sur Chromium : mobile 390 × 844 et 320 px, téléphone en paysage (667 × 375 et 844 × 390), desktop 800 × 600, thèmes clair/sombre, mouvement réduit, hors-ligne via le service worker, ouverture directe en `file://`. Les contrôles couvrent le parcours complet (glissement du sélecteur, fiche, chrono et fin naturelle du repos, pause/reprise, rechargement, fin de séance, effacement, clavier, focus, contrastes, cibles tactiles, persistance). Les scripts de test ne sont pas inclus dans le dépôt.
