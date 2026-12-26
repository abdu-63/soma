# Benchmark design — applications de musculation (lot P6.1, issue #44)

Consultation : 25 décembre 2026 · Parcours étudiés : séance du jour, bibliothèque d'exercices, création/édition de séance, historique/récap, onboarding.
But : éclairer **P2.3 (créateur de séance)** et une éventuelle refonte après parité. Ce document ne conditionne pas le design system P0.2. Aucune capture, image ou contenu protégé tiers n'est versionné : uniquement des liens, des notes et des schémas textuels.

## Méthode et limites

- Sources publiques consultées le 25/12/2026 : sites et centres d'aide Hevy, Strong, Fitbod ; fiches App Store US ; pages publiques Mobbin, ScreensDesign, Appllama ; critiques Medium, IXD@Pratt, TechRadar ; discussions r/Hevy via miroir Redlib ; W3C/WAI et rappels de la HIG Apple.
- Accès directs bloqués ou incomplets : Pinterest (réponse vide), Reddit (JSON et old.reddit en 403), pages Apple HIG (coquille JS sans contenu), UXSnaps (429), captures Mobbin/ScreensDesign majoritairement derrière compte. Contournements : extraits de recherche et miroir Redlib pour Reddit ; sources secondaires citant la HIG pour les cibles tactiles.
- Chiffres : seuls ceux affichés par les pages citées sont repris ; les données marketing des éditeurs et les mesures tierces non datées (Shotik, ScreensDesign) ne sont pas vérifiées indépendamment. Aucun test utilisateur Soma n'a été mené pour ce lot.

## Pistes retenues

### 1. Séance du jour : un seul appel à l'action, le plan prend l'écran
- **Idée** : accueil centré sur « démarrer » (bouton central chez Strong, « quick start » + cartes de routines chez Hevy) ; chez Fitbod, « Start workout » fait prendre tout l'écran au plan, onglets masqués, chrono visible.
- **Sources** : [Avante, Strong (2018)](https://enterprise.avante.io/blog/2018/10/the-strong-exersice-tracker-app), [ScreensDesign, Hevy](https://screensdesign.com/apps/hevy-workout-tracker-gym-log), [Medium, critique Fitbod (2020)](https://medium.com/product-x-management/app-critique-fitbod-b78db0b8e61e).
- **À reprendre** : le hero « prochaine séance » et la carte sombre existants de Soma + un bouton primaire « Commencer la séance » en zone de pouce ; action secondaire discrète « Modifier la séance » (P2.3) puis, plus tard, « Séance vide ».
- **À ne pas copier** : flux social en accueil, routines limitées sur l'offre gratuite, disparition complète de la navigation (retour/Échap perdus).

### 2. Créer une séance = un éditeur dédié, avec nom et validation
- **Idée** : la routine est un modèle réutilisable, distinct d'une séance ponctuelle ; éditeur avec titre, cartes d'exercices, « Enregistrer » en haut et titre obligatoire signalé explicitement (Hevy : « Your routine needs a title »).
- **Sources** : [ScreensDesign, Hevy](https://screensdesign.com/apps/hevy-workout-tracker-gym-log), [Hevy, centre d'aide routines](https://help.hevyapp.com/hc/en-us/articles/34953606698903-Build-a-Workout-Program-Create-Organize-Routines), [Saving a Workout](https://www.hevyapp.com/features/workout-log).
- **À reprendre** : pour P2.3, un écran « Nouvelle séance / Modifier la séance » (feuille plein écran) ; nom pré-rempli (« Séance C ») modifiable ; erreur de nom vide affichée dans le champ, annoncée aux lecteurs d'écran, focus placé dessus ; confirmation avant de quitter avec des modifications non enregistrées.
- **À ne pas copier** : dossiers de programmes, duplication de séance (hors P2.3), paywall sur le nombre de routines.

### 3. Ajouter des exercices par lots depuis une bibliothèque filtrée
- **Idée** : la bibliothèque s'ouvre depuis la séance (« + Ajouter un exercice ») ; recherche + filtres muscle/matériel ; sélection multiple avec barre collante « Ajouter N exercices » (Hevy : « Add 3 exercises ») ; Fitbod enchaîne un flux d'ajout en 6 écrans ; Strong propose liste alphabétique, recherche et ajout en un tap.
- **Sources** : [ScreensDesign, Hevy](https://screensdesign.com/apps/hevy-workout-tracker-gym-log), [Hevy, Exercise Programming Options](https://www.hevyapp.com/features/exercise-programming-options), [Mobbin, ajout d'exercice Fitbod](https://mobbin.com/explore/flows/1280bdf1-a0fd-4725-aa0d-3ce71977dd7e), [Avante, Strong](https://enterprise.avante.io/blog/2018/10/the-strong-exersice-tracker-app).
- **À reprendre** : feuille « Ajouter des exercices » : recherche collante **insensible aux accents** (« elevation » trouve « Élévations »), puces de filtre muscle/matériel, lignes avec vignette, muscles et matériel, cases de sélection, barre « Ajouter N exercices » (44 pt), exercices déjà dans la séance marqués « Ajouté » et non sélectionnables, résultat vide avec « Effacer les filtres ». Pour 20–40 exercices : ordre alphabétique ou par groupe musculaire, pas de « populaires » inventés.
- **À ne pas copier** : filtres empilés en modales successives, catalogue de 400 à 1 000+ exercices comme argument, création d'exercice personnalisé (le catalogue Soma est curé).

### 4. Carte d'exercice : séries, répétitions ou durée, repos — réglables un par un
- **Idée** : chaque exercice porte séries, répétitions (ou plage), durée pour les exercices chronométrés (colonne « TIME » chez Hevy) et repos par exercice ; +/− pour ajouter ou retirer une série ; valeurs de la séance précédente pré-remplies.
- **Sources** : [Hevy, Exercise Programming Options](https://www.hevyapp.com/features/exercise-programming-options), [App Store, Strong](https://apps.apple.com/us/app/strong-workout-tracker-gym-log/id464254577), [Avante, Strong](https://enterprise.avante.io/blog/2018/10/the-strong-exersice-tracker-app).
- **À reprendre** : carte dépliable par exercice avec lignes de séries (numéro, « 12 reps » ou « 40 s », repos 60/90 s ±15 s, bouton supprimer visible) ; valeurs par défaut issues du catalogue P2.1 ; suppression par bouton explicite (44 pt) avec « Annuler » plutôt que par glissement seul ; résumé « N exercices · N séries ».
- **À ne pas copier** : types de séries (échauffement, échec, drop), RPE, poids par série, supersets — hors périmètre Soma ; le swipe caché comme seule suppression ; sous-menu à trois points unique pour des actions fréquentes.

### 5. Réordonner : le glisser-déposer, toujours avec une alternative
- **Idée** : Hevy propose un mode « Réordonner » (poignées, supprimer, « Terminé ») et un menu trois points (réordonner, remplacer, retirer) ; sur r/Hevy, des utilisateurs demandent de réordonner séries ou jours sans contournement.
- **Sources** : [ScreensDesign, Hevy](https://screensdesign.com/apps/hevy-workout-tracker-gym-log), [Hevy, Exercise Programming Options](https://www.hevyapp.com/features/exercise-programming-options), [r/Hevy via Redlib, « What is Hevy missing? » (nov. 2025)](https://redlib.privacyredirect.com/r/Hevy/comments/1ont759), [W3C, SC 2.5.7 Dragging Movements](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html).
- **À reprendre** : boutons « Monter / Descendre » explicites (44 pt, libellé « Monter Exercice 2 : Pompes ») + glissement optionnel avec haptique et annonce ; action « Remplacer » ouvrant la bibliothèque ; « Retirer » avec annulation.
- **À ne pas copier** : la poignée de glissement comme seule méthode (WCAG 2.5.7 exige une alternative à pointeur unique).

### 6. Récap de fin : peu de chiffres, une action suivante claire
- **Idée** : Hevy enchaîne « Terminé » → écran d'enregistrement (nom, durée modifiable, séries/volume, date, note) → récap (records, régularité 7 jours, vue d'ensemble, schéma musculaire, comparaison ludique du volume) avec partage ; Fitbod range les récompenses dans l'onglet Log ; Strava montre trophées et graphiques mais on lui reproche l'absence d'étape suivante évidente.
- **Sources** : [Hevy, Saving a Workout](https://www.hevyapp.com/features/workout-log), [ScreensDesign, Hevy](https://screensdesign.com/apps/hevy-workout-tracker-gym-log), [TechRadar, Fitbod](https://www.techradar.com/health-fitness/fitbod-app-review), [IXD@Pratt, Strava (sept. 2025)](https://ixd.prattsi.org/2025/09/design-critique-strava-ios-app-2), [UXSnaps, Apple Fitness](https://www.uxsnaps.com/workout-activity-summary).
- **À reprendre** : en P2.3, « Partir d'une séance existante » (copie) avant « Enregistrer comme routine » ; pour le récap post-parité, garder les trois chiffres actuels (durée, séries validées, exercices terminés), ajouter au plus un repère (régularité 7 jours ou comparaison à la séance précédente) et un bouton suivant unique (« Retour aux séances ») ; nom et durée modifiables après coup dans l'historique.
- **À ne pas copier** : records de charge, 1RM et comparaison « tu as soulevé X kg » (Soma ne suit pas la charge), partage social, photos, streaks, visibilité publique, carrousel de cartes à partager.

### 7. Onboarding : montrer la valeur d'abord, poser les questions plus tard
- **Idée** : Strong laisse passer (« Not Now ») et mène directement à « Start Workout » ; Hevy enchaîne écrans de valeur, création de compte, unités, notifications, Health et paywall avant la première séance ; Fitbod pose un questionnaire (niveau, objectif, matériel, fréquence) avant de générer la séance — logique quand l'app génère le plan, superflu quand deux séances sont prêtes.
- **Sources** : [Avante, Strong](https://enterprise.avante.io/blog/2018/10/the-strong-exersice-tracker-app), [ScreensDesign, Hevy](https://screensdesign.com/apps/hevy-workout-tracker-gym-log), [ScreensDesign, Fitbod](https://screensdesign.com/explore/apps/fitbod/onboarding), [Shotik, Fitbod](https://shotik.app/teardowns/fitbod), [Botsi, Fitbod](https://www.botsi.com/resources/flows/apps/fitbod), [Medium, onboarding Hevy (janv. 2024)](https://himanshuprodesign.medium.com/new-user-onboarding-ux-hevys-activity-tracker-teardown-7b796b912636).
- **À reprendre** : démarrage local immédiat sans compte ni questionnaire. Les préférences (matériel, niveau) sont contextuelles : proposées au moment du filtre dans la bibliothèque, modifiables à tout moment. Compte proposé seulement pour synchroniser, partager ou utiliser le coach ; explication des notifications au moment utile (P3.2).
- **À ne pas copier** : quiz de 10+ écrans avant toute valeur, mur d'inscription, paywall avant le premier entraînement. Réserve : Shotik compte 6 questions en 15 étapes (~133 s) et Botsi jusqu'à 11 écrans de questions ; ces mesures divergent et ne sont pas vérifiées — ne retenir que l'ordre du flux.

### 8. Bibliothèque et fiche exercice : une référence courte, pas un catalogue
- **Idée** : Hevy regroupe « récents / personnalisés / tous », deux filtres et une recherche, avec une fiche exercice à onglets (résumé des records, historique, « How to » illustré et étapes numérotées) ; Fitbod cherche par groupe musculaire, équipement ou mot-clé ; sur r/Hevy, des demandes récurrentes portent sur des notes personnelles persistantes par exercice (réglages de machine) sans devoir éditer ses routines à la salle.
- **Sources** : [Hevy, Exercise Library](https://www.hevyapp.com/features/exercise-library), [App Store, Fitbod](https://apps.apple.com/us/app/fitbod-gym-fitness-planner/id1041517543), [ScreensDesign, Hevy](https://screensdesign.com/apps/hevy-workout-tracker-gym-log), [Redlib, r/Hevy « notes permanentes » (juin 2026)](https://redlib.catsarch.com/r/Hevy/search?q=feature+request&restrict_sr=on&sort=top&t=year).
- **À reprendre** : liste alphabétique avec en-tête « Récents » si le suivi le permet, puces de filtre ; fiche exercice en feuille : illustration, muscles/faisceaux, matériel, conseil, puis « Ajouter à la séance » quand on vient de P2.3 et « Utilisée dans ces séances » depuis la bibliothèque.
- **À ne pas copier** : graphiques de charge/1RM, création d'exercices personnalisés, statistiques avancées par exercice ; et pour P2.3, pas de notes personnelles tant que le suivi de charge n'existe pas.

## Impact sur P2.3 (créateur de séance)

### Structure d'écran

```text
Modifier la séance — feuille plein écran (une colonne, safe areas)
├─ Barre haute : Annuler · « Nouvelle séance » / « Modifier la séance »
├─ Champ nom (pré-rempli « Séance C », modifiable) + résumé « 4 exercices · 12 séries »
├─ Liste ordonnée des exercices (carte : vignette, nom, muscles, « 3 × 12 · repos 60 s »)
│    ├─ appui sur la carte → déplie les réglages : séries, reps ou durée, repos
│    ├─ Monter / Descendre (44 pt) + glisser optionnel avec annonce
│    └─ bouton « Retirer » (44 pt) → retrait immédiat + « Annuler »
├─ « + Ajouter un exercice » (désactivé à 15 exercices, avec explication)
└─ Barre basse : « Enregistrer la séance » (message si 0 exercice)
```

Feuille « Ajouter des exercices » : recherche (focus auto, clavier ouvert) · filtres muscle/matériel en puces · liste avec cases · barre collante « Ajouter N exercices » · fermeture par Échap ou poignée, focus rendu à « Ajouter un exercice ».

### Interactions
- Ajout en lot : les exercices s'ajoutent à la fin, dans l'ordre de sélection ; un exercice déjà présent est marqué « Ajouté » (doublon impossible depuis la feuille).
- Exercice retiré du catalogue plus tard : la ligne reste visible avec la mention « Exercice retiré du catalogue » et les actions Remplacer/Retirer ; il n'est pas relancé dans le lecteur.
- Bornes proposées (à valider en spec) : 1 à 15 exercices, 1 à 10 séries, 1 à 100 répétitions, 1 à 600 s pour une durée, 0 à 300 s de repos par pas de 15 s ; saisie clavier numérique + boutons − / + ; valeur hors borne refusée avec message, jamais corrigée en silence.
- Enregistrer : retour à l'écran Séances, la séance (ou le programme) apparaît à l'endroit attendu, focus et annonce « Séance enregistrée » ; quitter avec modifications non enregistrées ouvre « Enregistrer / Abandonner / Continuer l'édition ».

### Garde-fous d'accessibilité
- Cibles tactiles ≥ 44 × 44 pt (HIG Apple, 48 dp Android ; minimum WCAG 2.5.8 : 24 × 24 px) ; jamais de contrôle essentiel plus petit, même si l'icône l'est.
- Aucun geste obligatoire : réordonner, supprimer et fermer restent faisables au tap ou au clavier (WCAG 2.5.7).
- Contrastes ≥ 4,5:1 dans les deux thèmes ; l'état sélectionné ne repose pas sur la couleur seule (coche + libellé) ; textes lisibles en salle, éclairage vif ou sombre.
- Libellés explicites : « Ajouter Pompes à la séance », « Monter Exercice 2 : Pompes », « Repos de Pompes : 60 secondes » ; rôles checkbox/bouton et états annoncés.
- Focus piégé dans la feuille puis rendu à l'élément d'origine, fermeture par Échap, messages via `aria-live` / `accessibilityLiveRegion`, titres hiérarchisés.
- Texte agrandi (Dynamic Type) : lignes de séries empilées plutôt que tableau à quatre colonnes ; pas de troncature des noms longs ; mouvement réduit = pas de ressort ni d'animation de glissement.

## Impact sur une refonte post-parité

- **Accueil** : garder un hero unique « prochaine séance » et un CTA primaire ; secondaire discret ; aucun flux social.
- **Séance = modèle réutilisable** : dupliquer une séance, « enregistrer comme séance » depuis un historique, et si une séance a été modifiée en cours de route demander « mettre à jour la séance d'origine ou garder l'original » (pratique Hevy).
- **Récap et historique** : trois chiffres + un repère de tendance (régularité, comparaison à la séance précédente), nom et durée modifiables, un seul bouton suivant ; récompenses sobres, sans streaks ni classements.
- **Bibliothèque et fiches** : onglets « Comment faire » puis « Mes perfs » quand le suivi de charge existera ; notes personnelles par exercice (demande récurrente r/Hevy) épinglées dans la fiche et rappelées pendant la séance.
- **Onboarding** : pas de questionnaire par défaut ; préférences contextuelles, compte et permissions demandés au moment de la valeur.
- **Direction visuelle** : conserver le langage Soma (ressorts interruptibles, verre dépoli, terracotta/nuit chaude) et reprendre des idées d'interaction, pas des copies d'écran.

## Sources (consultées le 25 décembre 2026)

1. Hevy — Exercise Library — https://www.hevyapp.com/features/exercise-library
2. Hevy — Exercise Programming Options — https://www.hevyapp.com/features/exercise-programming-options
3. Hevy — Saving a Workout — https://www.hevyapp.com/features/workout-log
4. Hevy Help Centre — Build a Workout Program: Create & Organize Routines — https://help.hevyapp.com/hc/en-us/articles/34953606698903-Build-a-Workout-Program-Create-Organize-Routines
5. App Store (US) — Hevy — https://apps.apple.com/us/app/hevy-gym-log-workout-tracker/id1458862350
6. App Store (US) — Strong — https://apps.apple.com/us/app/strong-workout-tracker-gym-log/id464254577
7. App Store (US) — Fitbod — https://apps.apple.com/us/app/fitbod-gym-fitness-planner/id1041517543
8. Avante — App Design: The Strong App (publié le 5 oct. 2018) — https://enterprise.avante.io/blog/2018/10/the-strong-exersice-tracker-app
9. Mobbin — Fitbod, « Adding an exercise » (flux, 6 écrans) — https://mobbin.com/explore/flows/1280bdf1-a0fd-4725-aa0d-3ce71977dd7e
10. Mobbin — Fitbod, écran « Workout Plan » — https://mobbin.com/explore/screens/4454fc48-3ff3-4bf7-be2a-ab88191fa67c
11. ScreensDesign — Hevy, onboarding et écrans de l'app — https://screensdesign.com/apps/hevy-workout-tracker-gym-log
12. ScreensDesign — Fitbod, onboarding — https://screensdesign.com/explore/apps/fitbod/onboarding
13. Shotik — Fitbod onboarding teardown (date non affichée) — https://shotik.app/teardowns/fitbod
14. Botsi — Fitbod onboarding flow (fin de page derrière inscription) — https://www.botsi.com/resources/flows/apps/fitbod
15. Medium, HSProdesign — Case Study: Hevy's New User Onboarding UX (14 janv. 2024) — https://himanshuprodesign.medium.com/new-user-onboarding-ux-hevys-activity-tracker-teardown-7b796b912636
16. Medium, Halim Madi — App Critique | Fitbod (9 juil. 2020) — https://medium.com/product-x-management/app-critique-fitbod-b78db0b8e61e
17. TechRadar — Fitbod app review (date non relevée) — https://www.techradar.com/health-fitness/fitbod-app-review
18. Redlib (miroir r/Hevy) — « What is Hevy missing? If anything? » (4 nov. 2025 ; thread en 403, lu via extrait de recherche) — https://redlib.privacyredirect.com/r/Hevy/comments/1ont759
19. Redlib (miroir r/Hevy) — recherches « feature request » (thread « Please add permanent exercise notes », 14 juin 2026 ; « Hevy Community Update #1 », juin 2026) — https://redlib.catsarch.com/r/Hevy/search?q=feature+request&restrict_sr=on&sort=top&t=year
20. Redlib (miroir r/Hevy) — « Ability to mark an exercise as skipped and filter routines? » (19 mai 2026), via recherche — https://redlib.catsarch.com/r/hevy/search?q=missed+day+skip+routine+schedule&restrict_sr=on&sort=relevance&t=all
21. IXD@Pratt — Design Critique: Strava (iOS App) (9 sept. 2025) — https://ixd.prattsi.org/2025/09/design-critique-strava-ios-app-2
22. UXSnaps — 5 UX Lessons from Apple Fitness App Summary Screen (429 en direct, lu via extrait de recherche) — https://www.uxsnaps.com/workout-activity-summary
23. W3C WAI — Understanding SC 2.5.8 Target Size (Minimum) — https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html
24. W3C WAI — Understanding SC 2.5.7 Dragging Movements — https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html
25. MobileBoost — Apple HIG minimum tap target: 44x44 pt (18 oct. 2025 ; cite HIG Buttons/Accessibility et WCAG 2.2) — https://www.mobileboost.io/post/how-to-verify-mobile-ui-against-apple-guidelines-and-accessibility-standards
