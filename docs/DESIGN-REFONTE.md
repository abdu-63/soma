# Refonte visuelle mobile — direction « sombre monochrome »

Date : 25 décembre 2026 · Référence : captures `screenshots-inspiration/` (YouCan, Workouts) · Issues liées : #8 (inspiration) et #2 (bibliothèque / séances personnalisées, déjà livrée en P2.1–P2.4, aucun changement fonctionnel ici).

## Direction

- **App cible** : application mobile Expo (`mobile/`) uniquement. La PWA racine n'est pas touchée.
- **Style** : sombre monochrome, inspiré de `app-screenshots/01.png` et `05.webp` : fond noir, cartes gris très sombre à gros rayons, titres blancs très gras, CTA primaire en pilule **blanche** à texte noir, anneaux et pastilles blancs, aucune couleur d'accent (l'orange terracotta disparaît).
- **Thème par défaut** : `dark` (préférence initiale). Les trois options Auto / Clair / Sombre restent disponibles ; la palette claire devient un monochrome clair (noir/blanc/gris, accent noir).
- **Sémantique conservée** : `danger` reste un rouge sourd uniquement pour suppressions / erreurs (sécurité), `success` devient un gris/blanc neutre.
- **Zéro changement fonctionnel** : mêmes textes, libellés, testIDs, flux, accessibilité (cibles ≥ 44 pt, rôles, annonces, mouvement réduit, contraste ≥ 4,5:1).

## Tokens cibles (dans `mobile/src/theme/tokens.ts`)

Palette sombre (indicative, à valider par le test de contraste) :

| Rôle | Valeur |
| --- | --- |
| `bg`, `bgTop` | `#000000` |
| `surface` | `#151517` |
| `surface2` | `#222225` |
| `glass` | `rgba(20, 20, 22, 0.82)` |
| `text` / `text2` / `text3` | `#FFFFFF` / `#B4B4BA` / `#98989F` (AA sur `surface`) |
| `line` / `lineStrong` | `rgba(255,255,255,0.10)` / `rgba(255,255,255,0.34)` (bordures ≥ 3:1, WCAG 1.4.11) |
| `accent` / `accentStrong` / `accentInk` | `#FFFFFF` |
| `accentFill` / `accentFillHover` | `#FFFFFF` / `#E6E6E8` |
| `accentContrast` | `#0A0A0B` (texte sur CTA blanc) |
| `accentSoft` | `#26262A` |
| `accentGlow` | `rgba(255,255,255,0.10)` |
| `success` / `successSoft` | `#FFFFFF` / `#26262A` |
| `danger` / `dangerSoft` | `#FF6B6B` / `#3A2224` |
| `segBg` / `segPill` | `#1D1D20` / `#FFFFFF` |
| `tabBg` / `tabBorder` / `tabPill` | `rgba(18,18,20,0.88)` / `rgba(255,255,255,0.10)` / `rgba(255,255,255,0.14)` |
| `heroA` / `heroB` | `#111113` / `#1D1D21` |
| `heroButton` / `heroButtonInk` | `#FFFFFF` / `#0A0A0B` |
| `switchOn` / `switchOff` | `#FFFFFF` / `#3A3A3F` |

Palette claire monochrome : fond `#FFFFFF`, surfaces `#F4F4F6` / `#E8E8EB`, texte `#0A0A0B`, accent noir `#111113`, `accentContrast` `#FFFFFF`, `accentSoft` `#E8E8EB`.

Formes et typographie :

- `radii.pill` (999) appliqué aux CTA (`Button` primaire, hero), boutons de filtre et pastilles.
- Cartes `Surface` : rayons 24–30, bordure `line`, pas d'ombre colorée.
- `pageTitle` 38–40 / 800, `heroTitle` 34–40 / 800, titres de section 22–24 / 800, `eyebrow` 11 / 700 majuscules `text3`.
- Anneaux (`ProgressRing`) : progression blanche, piste gris `#2C2C30`.

## Règles de rendu complémentaires (après revue)

- **Thème par défaut dès le boot** : `app/_layout.tsx` initialise la préférence à `dark` et le `BootScreen` utilise le thème sombre (pas de flash clair). `parseTheme` : thème absent → `dark`, thème invalide → `auto` (messages d'import PWA conservés).
- **Zones média (v1, remplacé en v2)** : les illustrations WebP opaques sur fond blanc ne doivent pas être posées directement sur le fond noir ; la v2 utilise un panneau clair `colors.media` encadré (voir « Grammaire visuelle commune »).
- **Mouvement réduit** : `ExerciseCard` utilise `accessibility.reduceMotion` (opacité) et non plus `theme.highContrast` ; `ConfirmDialog`/`PromptDialog`/`ExitConfirmDialog` coupent leur fondu.
- **CTA hero** : pastille « play » en `heroButtonInk` avec icône `heroButton` (visible sur le bouton blanc dans les deux thèmes).
- **Actions destructives** : même traitement `dangerSoft`/`danger`, rayons `radii.pill`, dans tout l'écran (Programme et Séances).
- **`ThemeSwitcher` contraste élevé** : bordure active en `lineStrong` (le pilier blanc sur `segBg` porte déjà le contraste).

## Refonte v2 — reproduction des maquettes (layout, 26/12/2026)

Constat : la v1 n'a changé que la palette. Les captures montrent une **structure** précise à reproduire (grilles 2 colonnes, gros chiffres, calendrier en points, bande de vignettes, CTA pilule, barre d'onglets icônes seules). Les libellés, testID, flux et accessibilité existants restent strictement identiques ; seuls les styles et la composition changent.

### Grammaire visuelle commune
- Barre haute : titre `pageTitle` ~40/800 à gauche, boutons ronds 46 (fond `surface`, bordure `line`, icône `text`) à droite.
- Sections : titres 22/800 blancs ; lien secondaire gris `text2` à droite.
- Cartes : fond `surface`, rayon 24–28, bordure `line`, padding 16–20. Grille 2 colonnes : gap 12.
- Gros chiffres : 36–48/800, `fontVariant: ['tabular-nums']`, unité en 15–16 `text2`.
- Boutons primaires : pilule blanche pleine largeur, hauteur ~54, texte sombre 700.
- Images d'exercices (WebP opaques sur fond blanc) : **panneau clair `colors.media`** (comme les cartes de `05.webp`) en haut de carte ou dans la carte média, coins arrondis ; le texte est dans la partie sombre.
- Barre d'onglets : barre pleine largeur collée au bas, fond noir/flouté, bordure haute `line`, icônes 24 seules (actif blanc plein, inactif gris), sans libellé visible (garder `tabBarAccessibilityLabel`, rôles, `tabbar-blur`, comportements transparence/contraste).

### Écran Séances (← `01.jpg`, `05.webp`)
- En-tête : « Séances » + bouton rond icône `albums-outline` (`accessibilityLabel="Programmes"`, `testID="open-programs-button"`).
- Rangée de 2 cartes :
  - carte séance : anneau 56 avec la lettre de séance (A/B) + eyebrow (`Prochaine séance`/`Séance en cours`/`Séance au choix`, texte exact) + titre (`hero-title`) + méta (`hero-meta`) ; l'anneau peut porter les 3/3 de la semaine ou un anneau neutre.
  - carte stat : gros chiffre `1/3` + libellé « Séances cette semaine », `accessibilityLabel="1 séance sur 3 cette semaine"`.
- Carte pleine largeur « Activité » : grille de points (adaptée en 7 colonnes L→D × 4 lignes, transposée de `soma/01.jpg` qui empile les semaines en lignes), points blancs = jours avec séance (`weekStats`/`history`), aujourd'hui cerclé, lettres de jours en `text3`. Puis carte stat large « Séries cette semaine » (gros chiffre + « 7 derniers jours ») si la donnée est calculable depuis `history`.
- Bannière programme personnalisé conservée.
- CTA pilule blanche `start-workout-button` + mention « La séance reste en cours même si tu fermes l’app. » conservée.
- `SegmentedControl` A/B conservé (`seg-A`, `seg-B`) en style pilule/chips sombre.
- Titre de séance + `list-count` (texte exact) puis **grille 2 colonnes** de `ExerciseCard` (← `05.webp`) : panneau image clair `media` (ratio ~1:1) avec badge numéro discret, titre blanc 2 lignes, ligne muscles gris avec petite icône, chip séries × reps, points d'état, repos ; testID `exercise-card-*` et libellés/états actuels conservés.
- Tous les textes testés par `Home.test.tsx` restent présents et inchangés.

### Cartes programme / détail (← `03.png`, `09.png`)
- `ProgramsScreen` : titre « Programmes », bouton créer en bouton rond icône `+`, cartes programme sombres (titre, badge, résumé, méta, actions icônes en pied) ; état vide et dialogues inchangés.
- `ProgramDetailScreen` : titre + `program-summary`, fine barre de progression (séance sélectionnée / total), section « Séances » en cartes empilées : eyebrow « SÉANCE N » + gros numéro (28–36/800) à gauche, titre + méta « N exercices · ~X min » avec icônes, pastille coche blanche si sélectionnée (état + `selected-badge-*` conservés), actions de la séance organisées autour d'une pilule blanche primaire ; boutons réordonner / dupliquer / supprimer (`move-*`, `edit-session-*`, `start-*`, `select-session-*`, `delete-session-*`, `DangerButton`) conservés avec les mêmes testID, libellés, états désactivés et dialogues.

### Lecteur, repos, fin (← `07.png`, `08.png`, `09.png`, `02.png`)
- `PlayerScreen` : barre haute avec `player-minimize` rond à gauche, titre/eyebrow centré, `player-progress` ; carte média grande (`media`, coins 28) ; **bande de vignettes** horizontale des exercices de la séance (mini-panneaux `media` 56–64, exercice courant encadré blanc 2 px, autres atténués, décorative `accessible={false}`) ; zone exercice : `player-heading`, muscles, chip « 4 × 8-15 », `sets-count` (texte exact), `SetDots` agrandis (≥ 44 pt), bouton pilule blanche `complete-set-button` ; `HoldTimerCard` en carte sombre à gros chrono + anneau blanc ; footer pilule blanche.
- `RestSheet` : feuille sombre plein bas, `rest-next` au centre, énorme chrono `rest-time` (~64/800 tabulaire), libellé « Repos », rangée de 3 boutons ronds/pilules `−15 s` / `Passer le repos` (`rest-skip`) / `+15 s` ; `rest-hint` et libellés conservés.
- `CompletionView` : anneau blanc + « Bien joué. », 3 tuiles stats à gros chiffres, pilule blanche ; textes/testID conservés.
- `ExerciseGrid` : cellules en cartes sombres à vignette `media`, badge d'état, libellés actuels conservés.

### Progrès (← `06.png` pour les cartes/anneaux, `05.png` pour la bande de jours)
- Bande de semaine : 7 pastilles de jours (lettre + numéro, jour validé = pastille blanche texte sombre, aujourd'hui = contour blanc, à venir = contour gris) au-dessus de la carte semaine ; textes `week-count`, « Cette semaine », message de semaine conservés.
- Carte principale avec anneau/gros chiffre, 3 tuiles stats à gros chiffres (`Séances : N`, `Séries : N`, `Temps : N min`), sections Historique / Repères de progression / Réglages en cartes sombres, icônes rondes neutres, lignes et libellés conservés.

### Lots v2 (fichiers disjoints)
- **Lot E** : `SeancesScreen.tsx`, `ExerciseCard.tsx`, `GlassTabBar.tsx`, `app/(tabs)/_layout.tsx`, `__tests__/Home.test.tsx`, `__tests__/screens.test.tsx`.
- **Lot F** : `ProgramsScreen.tsx`, `ProgramDetailScreen.tsx`, `__tests__/programs.test.tsx`.
- **Lot G** : `ProgresScreen.tsx`, `ImportDataSheet.tsx`, `player/PlayerScreen.tsx`, `RestSheet.tsx`, `HoldTimerCard.tsx`, `CompletionView.tsx`, `ExerciseGrid.tsx`, `__tests__/Progress.test.tsx`, `player.test.tsx`, `genericWorkoutScreens.test.tsx`, `transfer/ImportDataSheet.test.tsx`.

Règle commune : aucun changement de logique métier, de libellé, de testID, de rôle/label d'accessibilité, de cible < 44 pt, de dépendance ; couleurs uniquement via `theme.colors` (zéro hex/rgba en dur hors `tokens.ts`) ; gates verts (`typecheck`, `lint`, `format:check`, `test`).

## Lots (fichiers disjoints)

- **Lot A — socle** : `mobile/src/theme/**`, `mobile/src/ui/**`, `mobile/src/domain/state.ts` (défaut thème `dark`), `mobile/__tests__/tokens.test.ts`, `mobile/__tests__/screens.test.tsx`, tests de défaut d'état éventuels.
- **Lot B — Séances** : `mobile/src/screens/SeancesScreen.tsx`, `mobile/src/screens/ExerciseCard.tsx`, `mobile/__tests__/Home.test.tsx`.
- **Lot C — Programmes, éditeur, bibliothèque** : `ProgramsScreen.tsx`, `ProgramDetailScreen.tsx`, `SessionEditorScreen.tsx`, `ExercisePickerSheet.tsx`, `ExerciseDetailSheet.tsx`, `__tests__/programs.test.tsx`, `__tests__/sessionEditor.test.tsx`.
- **Lot D — Progrès & lecteur** : `ProgresScreen.tsx`, `ImportDataSheet.tsx`, `mobile/src/player/**`, `__tests__/Progress.test.tsx`, `__tests__/player.test.tsx`, `__tests__/genericWorkoutScreens.test.tsx`, `__tests__/transfer/ImportDataSheet.test.tsx`, `__tests__/feedback.test.tsx`.

Les lots B, C, D ne modifient jamais `theme/`, `ui/`, les textes/libellés/testIDs ni les couleurs en dur hors de leurs fichiers. Toute couleur doit venir de `theme.colors`. Les tests existants doivent rester verts (seules les attentes de couleur exacte sont ajustées, dans le lot concerné).

## Gates

Depuis `mobile/` : `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test`. Aucune modification de `ios/`, `android/`, `app.json`, `package.json` ni des dépendances. Aucun commit, push, build ou déploiement.
