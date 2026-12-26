# Plan d'implémentation des issues GitHub — Soma

Date : 25 décembre 2026 · Issues ouvertes : #1, #2, #3, #6, #7, #8, #9 (#4 et #5 fermées en `wontfix`) · Statut : prêt pour implémentation après accord

## 1. Décisions actées

- **Socle React Native + Expo immédiat (#1)** : Soma devient une application Expo (Expo Router, TypeScript strict, React 19), calée sur les versions et conventions de `../cinelyon-app` (Expo SDK 58, RN 0.88, Reanimated 4, TanStack Query, Jest + RNTL). Persistance locale en **AsyncStorage** derrière une interface remplaçable (compatible **Expo Go**, demandé par #1) ; MMKV ou SQLite seulement si besoin plus tard. Un **dev build** devient nécessaire dès que notifications ou keep-awake entrent en jeu (lot 0.8).
- **Usage personnel, pas d'App Store** : l'application n'est pas publiée sur l'App Store (issues #4 et #5 fermées en `wontfix`). Conséquences : pas de fiche App Store, pas de PrivacyInfo, pas de DSA, pas d'IAP, pas de Sign in with Apple obligatoire, pas de compte de démo. Distribution : Expo Go, puis dev build sur tes appareils. Les illustrations weighttraining.guide restent utilisables dans ce cadre (usage personnel) ; toute diffusion publique ultérieure imposerait de les remplacer.
- **Backend Supabase dès le départ** : projet Supabase (région UE) pour l'authentification, la synchronisation, le partage et le coach IA. Les clés serveur restent dans les Edge Functions ; l'app ne porte que l'URL et la clé anonyme via variables d'environnement. Les migrations sont préparées par les agents ; toute poussée vers le projet distant est faite par toi ou après accord explicite.
- **Compte non obligatoire (#6)** : l'app reste pleinement utilisable en mode local, sans compte (séances, historique, programmes, rappels). Le compte sert à synchroniser, partager et utiliser le coach IA ; **le coach IA est réservé aux comptes** (écran d'invitation à la connexion), ce qui rend les quotas par utilisateur applicables. Connexion par e-mail (code OTP), pas de Sign in with Apple.
- **Coach IA sur offres gratuites (#9)** : fournisseurs **Groq ou NVIDIA NIM** (offres gratuites), appelés uniquement depuis une Edge Function Supabase qui garde la clé côté serveur ; bascule vers le second fournisseur si le premier est saturé ou indisponible ; quotas par compte alignés sur les limites du gratuit ; aucune dépense, aucun abonnement, aucun IAP.
- **Partage (#7)** : un partage est un **lien vers un instantané** du programme ; le destinataire l'importe **en copie**. Révoquer un partage empêche les nouveaux imports et retire le lien ; les copies déjà importées restent utilisables.
- **PWA conservée pendant la migration** : `index.html`, `styles.css`, `app.js`, `sw.js` restent à la racine et déployés sur Vercel comme référence fonctionnelle et filet de sécurité. La nouvelle app vit dans `mobile/`. Le sort de la PWA est réglé au lot 0.11, après parité validée.
- **Portage parallélisé entre sous-agents** : les lots P0 sont découpés en unités disjointes (domaine, persistance, écrans, lecteur, réglages), plusieurs agents peuvent les porter en parallèle sans se marcher dessus ; `code-reviewer` et `verifier` contrôlent chaque lot avant intégration.
- **Aucun build par un agent** : prebuild et builds dev sont exécutés par toi. Les agents s'arrêtent au prebuild, aux gates et à la préparation des dossiers.

## 2. Principes directeurs

1. **Parité d'abord** : chaque fonction de `app.js` est portée et testée avant d'ajouter les nouveautés (checklist de parité au lot 0.9, portant sur les 20 fichiers d'illustration réellement référencés — `assets/squat-bulgare.webp` est orphelin et ne doit pas être embarqué).
2. **Offline-first** : le stockage local est la source de vérité ; le réseau est un enrichissement. Toute fonctionnalité en ligne doit se dégrader proprement hors ligne. La séance en cours reste locale (non synchronisée).
3. **Un seul modèle métier** : le `PROGRAM` codé en dur (`app.js` L15-128) devient un modèle typé et testable, réutilisé par le lecteur, l'éditeur de séances, les rappels, le partage et le coach IA.
4. **Français, mobile, accessible** : cibles tactiles 44 pt, thèmes clair/sombre, réduction des mouvements, transparence réduite et contraste élevé (équivalents natifs de `prefers-reduced-motion`, `prefers-reduced-transparency`, `prefers-contrast: more`), libellés explicites.
5. **Diff minimal sur l'existant** : la PWA n'est modifiée que pour des correctifs bloquants et l'export des données (lot 0.10).
6. **Zéro dépendance payante** : pas de service payant, pas d'IAP ; l'IA tient dans les offres gratuites (quotas par compte, bascule entre fournisseurs).
7. **Skills à utiliser** : `react-native-patterns`, `animate-expo`, `apple-design`, `antislop*`, `design-studio`, `ui-ux-pro-max`, `supabase-remote-rollout` ; pour l'app, s'aligner sur les conventions de `cinelyon-app` (Expo SDK 58, RN 0.88, TS strict, tests) sans copier son domaine.

## 3. Vue d'ensemble

| Phase | Issue(s) | Contenu | Dépend de | Parallélisable avec |
| --- | --- | --- | --- | --- |
| P0 | #1 | Socle Expo, parité, reprise des données PWA, clôture | — | P6 (#8) |
| P1 | #6 | Supabase, comptes optionnels, sync | P0 | P2 (sans attendre Supabase), P6 |
| P2 | #2 | Bibliothèque d'exercices, séances personnalisées | P0 ; 2.2b après P1.4a | P1 |
| P3 | #3 | Rappels hebdomadaires, calendrier | P0, P2 (P2.2a), P1 (P1.4a) | P4 / P5 |
| P4 | #7 | Partage de programme entre amis | P1, P2 | P5 |
| P5 | #9 | Coach IA spécialisé muscu (Groq / NVIDIA NIM) | P1, P2 | P4 |
| P6 | #8 | Benchmark design et direction artistique | — | P0 (alimente P2.3, pas P0.2) |

**Ordre recommandé** : P6 en parallèle du début de P0 → P0 (lots 0.1 à 0.10 en parallèle quand ils sont disjoints) → P1 et P2 en parallèle → P3 → P4 et P5 en parallèle → clôture 0.11 après P0.9/P0.10 (peut attendre la fin si tu préfères garder la PWA en ligne pendant toute la migration).

## 4. Phases détaillées

### P0 — Socle React Native + Expo et parité (#1)

| Lot | Objectif | Livrables | Critères d'acceptation |
| --- | --- | --- | --- |
| 0.1 | Projet Expo | `mobile/` avec Expo Router, TS strict, ESLint/Prettier, Jest + RNTL, `app.json`/`app.config.ts`, `eas.json`, `AGENTS.md` mobile, `.vercelignore` complété avec `mobile/` | `cd mobile && npm run typecheck && npm run lint && npm run format:check && npm test` verts ; configuration Expo valide ; Expo Go ouvre l'app |
| 0.2 | Design system | Tokens (couleurs, typo, espacements, rayons, ombres) repris de `styles.css`, thème clair/sombre/auto, shell Expo Router (onglets Séances / Progrès), safe areas, verre dépoli, réduction des mouvements/transparence, contraste élevé | Rendu conforme aux captures PWA, comparaison visuelle documentée ; équivalents natifs d'accessibilité câblés |
| 0.3 | Domaine métier | `PROGRAM` typé, 20 exercices (données, images, ciblage), types `Exercise`, `Session`, `ActiveWorkout`, `WorkoutLog`, `State` + schéma Zod versionné, migrations depuis l'ancien format `fullbody.v1` ; orphelin `squat-bulgare.webp` écarté | Tests unitaires de chargement/validation/migration ; les 20 exercices sont identiques au README |
| 0.4 | Persistance locale | Dépôt AsyncStorage derrière une interface, sauvegarde à chaque mutation, reprise après kill | Test : état restauré à l'identique après relance ; stockage indisponible géré sans plantage ; remplacement du dépôt possible |
| 0.5 | Écrans de parité | Séances (hero, sélecteur segmenté draggable avec ressort, liste, fiche exercice en feuille), Progrès (semaine, stats, historique 8 séances, repères), Réglages (thème, son, effacement avec confirmation) | États vide/plein, accessibilité (rôles, labels, focus, cibles 44 pt, contraste), thèmes clair/sombre |
| 0.6 | Lecteur, repos, gainage | Validation série par série, correction, pause/reprise, exercices passés, repos 60/90 s ±15 s, glissement de fermeture, carillon + vibration, chrono de gainage 40 s, fin de séance et abandon | Parcours complet identique au README ; minuterie exacte en arrière-plan/relance ; tests de la machine à états |
| 0.7 | Écran allumé, son, haptique | `expo-keep-awake` en remplacement de Screen Wake Lock, `expo-audio` pour le carillon, `expo-haptics` | Comportement décrit dans les réglages ; notes iOS/Android documentées ; dégradation Expo Go documentée |
| 0.8 | Prebuild et dev build | Identifiants (`fr…`), icônes, splash, `expo prebuild` ; dev build installé sur ton appareil par toi ; `TARGETED_DEVICE_FAMILY=1` si iPhone uniquement | App installable sur simulateur et appareil personnel ; aucune modification manuelle de `ios/`/`android/` ; aucun profil App Store |
| 0.9 | Qualité, e2e et CI | Tests unitaires/RNTL, parcours e2e avec **Maestro** sur simulateur (après 0.8), CI GitHub Actions (typecheck, lint, format, tests), checklist de parité, README mobile | CI verte ; parcours critiques couverts ; checklist de parité 100 % (20 illustrations référencées) |
| 0.10 | Reprise des données PWA | Bouton « Exporter mes données » dans la PWA (JSON `fullbody.v1`), écran d'import dans l'app (fichier ou collage), validation | Test sur un export réel : historique, réglages et séance en cours retrouvés dans l'app ; export invalide rejeté proprement |
| 0.11 | Clôture | README racine mis à jour (PWA legacy, lancement de l'app mobile), sort de la PWA : maintien en ligne ou déplacement dans `legacy-web/` exclu du déploiement, `vercel.json` adapté si besoin | README cohérent ; aucune route cassée ; décision d'archivage tracée |

### P1 — Supabase, comptes optionnels et synchronisation (#6)

| Lot | Objectif | Livrables | Critères d'acceptation |
| --- | --- | --- | --- |
| 1.1 | Schéma Supabase | Migrations SQL versionnées : `profiles`, `user_settings`, `programs`, `program_sessions`, `program_exercises`, `workout_logs`, `consents` ; colonnes `updated_at` (posée par trigger serveur), `deleted_at`, `revision` ; RLS par utilisateur. P4 (`shares`, `share_imports`) et P5 (`ai_conversations`, `ai_messages`) portent leurs propres migrations | `supabase db reset` local rejoue toutes les migrations ; politiques RLS testées pour `anon`, `authenticated` et `service_role` (accès croisé refusé) |
| 1.2 | Authentification | Mode local par défaut ; e-mail par code (code OTP) via Supabase Auth, session dans `expo-secure-store`, écran Compte ; limitation des envois OTP par IP et par compte ; pas de Sign in with Apple | Parcours connexion/déconnexion testé ; aucun secret dans AsyncStorage brut ; l'app reste utilisable refusée ou hors ligne |
| 1.3 | Liaison local → compte et suppression | Fusion des données locales vers le compte, encart de migration, suppression de compte in-app effaçant profil, données, partages et conversations IA (RGPD) | Migration sans perte ; suppression irréversible confirmée ; tests |
| 1.4a | Synchronisation | Push/pull offline-first, file d'attente locale, reprise sur erreur réseau, indicateur d'état ; la séance en cours reste locale | Tests avec réseau coupé et deux appareils ; aucune perte de données locales |
| 1.4b | Conflits et suppressions | Résolution par entité avec `revision` et horodatage serveur, tombstones `deleted_at`, purge | Tests : édition concurrente sur deux appareils, suppression puis resynchronisation (pas de résurrection) |
| 1.5 | Consentement, export et pages légales | Écran de consentement, export des données, politique de confidentialité **rédigée et publiée en HTML** sur Vercel (`.vercelignore` exclut `*.md`), mise à jour du README racine (mention « PWA legacy » et données envoyées) | Base légale, âge de consentement (15 ans en France), durées de conservation par table, liste des sous-traitants (Supabase, Vercel, Expo/EAS, fournisseur IA, GitHub) et transferts UE documentés ; cohérent avec les données réellement stockées ; URLs accessibles |

### P2 — Bibliothèque d'exercices et programmes personnalisés (#2)

| Lot | Objectif | Livrables | Critères d'acceptation |
| --- | --- | --- | --- |
| 2.1 | Catalogue d'exercices | Modèle exercice enrichi (muscles/faisceaux, matériel, niveau, défauts séries/reps/repos, illustration, conseil), catalogue local livré avec l'app (les 20 actuels + ajouts), recherche/filtres | Catalogue identique pour P2, P3, P4 et P5 ; tests de validation ; image manquante gérée |
| 2.2a | Programmes locaux | Programmes prédéfinis (dont « Full body maison » A/B actuel) + programmes utilisateur (créer, dupliquer, renommer, supprimer, réordonner), **sans dépendance à Supabase** | Le programme A/B historique est joué sans régression ; fonctionne hors ligne et sans compte |
| 2.2b | Synchronisation des programmes | Branchement des programmes sur le moteur de P1.4 (push/pull quand un compte est lié) | Un programme créé hors ligne remonte au compte après liaison ; test deux appareils |
| 2.3 | Créateur de séance | Écran de création/édition : sélection d'exercices, séries, répétitions (dont durée en secondes), repos, nom de séance ; validation des cas limites | Créer une séance de 0 à 15 exercices ; doublons et exercices supprimés du catalogue gérés |
| 2.4 | Lecteur générique | Le lecteur, les statistiques et l'historique fonctionnent pour tout programme/séance, pas seulement A/B | Tests sur programme personnalisé ; reprise en cours de séance |

### P3 — Rappels de séance et calendrier (#3)

| Lot | Objectif | Livrables | Critères d'acceptation |
| --- | --- | --- | --- |
| 3.1 | Réglages des rappels | Choix des jours de la semaine, heure, jours par programme, fuseau horaire ; réglage synchronisé via P1.4 | Interface accessible, état par défaut neutre (aucun rappel sans consentement) ; dépend de 2.2a et 1.4a |
| 3.2 | Notifications locales | `expo-notifications` : planification hebdomadaire, écran d'explication avant permission, permission refusée gérée, permission Android 13 et canal dédié, replanification au changement de fuseau/heure d'été/redémarrage, deep link vers la séance proposée | Test sur appareil : rappel reçu au bon jour/heure ; aucune notification si désactivé |
| 3.3 | Calendrier | Ajout des séances planifiées au calendrier système via `expo-calendar` : accès écriture seule iOS 17 (`NSCalendarsWriteOnlyAccessUsageDescription`), stockage des identifiants d'événements créés, suppression limitée à ces événements, événements récurrents | Événements créés/supprimés sans doublon ni suppression d'événements tiers |

### P4 — Partage d'un programme entre amis (#7)

| Lot | Objectif | Livrables | Critères d'acceptation |
| --- | --- | --- | --- |
| 4.1a | Schéma de partage | Migration `shares` (`token_hash`, `expires_at`, `revoked_at`, `payload` instantané, `owner_id`) et `share_imports` ; RPC de création/révocation/résolution avec RLS | Jeton stocké haché, non devinable ; un lien expiré ou révoqué est refusé ; RLS testée |
| 4.1b | Lien universel et feuille de partage | Liens universels (domaines associés iOS, App Links Android), repli code court, partage via la feuille système, copie du lien | Lien ouvre l'aperçu dans l'app ; aucune donnée personnelle dans le lien |
| 4.2 | Import en copie | Écran d'aperçu (séances, exercices, auteur), import en copie dans « Mes programmes », lien déjà importé ou invalide géré, hors ligne géré | Import sans écraser les programmes existants ; copie utilisable même si le partage est révoqué ensuite |
| 4.3 | Gestion et révocation | Liste des partages émis, révocation ; **la révocation empêche les nouveaux imports et retire le lien, les copies déjà importées restent** | Révocation immédiate pour les nouveaux imports ; comportement documenté dans l'UI |

### P5 — Coach IA spécialisé musculation (#9)

| Lot | Objectif | Livrables | Critères d'acceptation |
| --- | --- | --- | --- |
| 5.1 | Edge Function IA | Fonction Supabase `ai-coach` appelant **Groq ou NVIDIA NIM** (offres gratuites) : clé fournisseur côté serveur, bascule automatique vers le second fournisseur si le premier échoue ou sature, prompt système (rôle, sécurité, refus des diagnostics médicaux, renvoi vers un professionnel), réservée aux comptes ; quotas par compte alignés sur les limites gratuites (ex. 20 messages/jour, contexte plafonné, taille de réponse plafonnée), limitation de débit par IP et par compte, CAPTCHA (Turnstile/hCaptcha) pour freiner les comptes jetables OTP, protection contre l'injection (délimiteurs, sortie Zod stricte), conditions d'utilisation des fournisseurs revues (réutilisation des données, option de non-entraînement si disponible) | Aucune clé dans l'app ; aucun appel direct aux fournisseurs depuis l'app ; bascule testée quand un fournisseur renvoie une erreur ou un 429 ; dépassement de quota explicite ; réponses avec avertissement de santé ; tests d'injection |
| 5.2a | Écran chat | Chat dédié, états de chargement/erreur/hors ligne (fonction désactivée sans compte avec invitation à se connecter), avertissement santé | L'app reste utilisable si l'IA échoue ; aucun écran blanc |
| 5.2b | Contexte et historique | Contexte transmis : programme actif, historique résumé, catalogue d'exercices ; historique des conversations lié au compte (`ai_conversations`, `ai_messages`), supprimable | Réponse contextualisée ; aucune fuite de données entre utilisateurs ; suppression couverte par 1.3 |
| 5.3 | Séance générée depuis le chat | Le coach propose une séance en JSON structuré validé par Zod : **uniquement des identifiants du catalogue** (aucun exercice inventé) ; l'import ouvre le créateur pour validation, jamais de publication automatique | Proposition invalide rejetée proprement ; l'utilisateur valide avant sauvegarde |
| 5.4 | Limites, disponibilité et conformité | Suivi de consommation des quotas gratuits, message clair quand tous les fournisseurs sont épuisés (l'app renvoie vers la création manuelle de séance), pas de paywall ni d'IAP, transparence IA (UE AI Act, « pas un dispositif médical ») dans l'UI et la politique de confidentialité, fournisseurs nommés dans la politique, données IA supprimées avec le compte | Mentions relues ; aucun coût engagé sans accord ; suppression efface `ai_*` ; comportement documenté quand le quota gratuit est atteint |

### P6 — Inspiration design (#8)

| Lot | Objectif | Livrables | Critères d'acceptation |
| --- | --- | --- | --- |
| 6.1 | Benchmark et direction | Recherche Pinterest / Mobbin / App Store / Reddit sur les apps de musculation (parcours séance, bibliothèque, recap, onboarding), synthèse dans `docs/DESIGN-BENCHMARK.md` ; **liens et notes datées uniquement, aucune capture tierce versionnée** ; alimente P2.3 et une refonte éventuelle après parité, sans conditionner P0.2 | Document livré avec sources, 5 à 10 pistes retenues, impact concret sur les écrans |

## 5. Gates et protocole de qualité

- **À chaque lot mobile** : `cd mobile && npm run typecheck && npm run lint && npm run format:check && npm test` avant de considérer le lot terminé ; e2e Maestro sur simulateur après le lot 0.8.
- **À chaque lot Supabase** : migrations appliquées sur une instance locale, `supabase db reset`, tests RLS ; préparation avec `supabase-remote-rollout` si l'historique diverge, **poussée vers le projet distant par toi ou après accord explicite**.
- **À chaque lot** : `code-reviewer` puis `verifier` avec les critères d'acceptation du lot ; reprise du lot si un gate échoue.
- **Aucune PR fusionnée sans** : critères cochés, gate vert, aucun secret ajouté au dépôt, `.env.example` à jour.
- **Builds** : jamais par un agent (prebuild seulement). Installation sur appareil, signature et dépôts de secrets : toujours toi. Aucun profil de distribution App Store.
- **Parallélisation** : un `general` par lot disjoint (ex. 0.3 domaine, 0.4 persistance, 0.2 design system peuvent avancer ensemble après 0.1) ; pas deux agents sur les mêmes fichiers ; lots dépendants en séquentiel.

## 6. Risques et points de vigilance

| Risque | Impact | Mitigation |
| --- | --- | --- |
| **Usage personnel des illustrations** (weighttraining.guide, licence limitée) | Interdit toute diffusion publique de l'app ou des images | L'app reste personnelle (pas d'App Store, pas de partage public de l'app) ; si l'usage change, remplacer les images avant diffusion |
| **Offres gratuites IA** (Groq / NVIDIA NIM : quotas, limites de débit, disponibilité, changement de conditions) | Coach indisponible ou bridé | Deux fournisseurs avec bascule automatique, quotas par compte, message clair quand épuisé, repli sur la création manuelle de séance, Edge Function pour changer de fournisseur sans mise à jour de l'app |
| **Données envoyées aux fournisseurs IA** (RGPD / AI Act) | Non-conformité si données personnelles dans les prompts | Contexte minimal (programme + historique résumé), fournisseurs nommés dans la politique, durées de conservation, avertissement « pas un dispositif médical », suppression avec le compte |
| Volume du portage (2 351 lignes de `app.js`, animations et accessibilité fines) | Retard P0 | Découpage en lots disjoints portés par plusieurs sous-agents ; PWA conservée comme référence ; checklist de parité du lot 0.9 |
| Recul de performance des animations (ressorts custom, feuilles, segmenté) | Expérience dégradée | Reanimated 4 + Gesture Handler ; tests sur appareil ; réduction des mouvements |
| WebP animés en React Native | Illustrations animées cassées | Vérifier `expo-image` dès 0.3, sinon convertir en MP4/Lottie sans changer les données |
| **Expo Go vs modules natifs** (#1 demande Expo Go) | Blocage si on impose un dev build trop tôt | AsyncStorage au départ, Expo Go supporté pour la parité ; dev build au lot 0.8 ; le noter sur #1 |
| **Migration des données PWA** (localStorage inaccessible à l'app native) | Perte de l'historique existant | Lot 0.10 : export JSON depuis la PWA + import dans l'app, testé sur un export réel |
| Conformité RGPD (comptes, partage, IA) | Sanction / perte de confiance | Checklist en 1.5 et 5.4 : base légale, âge 15 ans, durées, sous-traitants, transferts, suppression complète |
| Sécurité Supabase (RLS, clés, partage) | Fuite de données | RLS testée (`anon`, `authenticated`, `service_role`), clé de service uniquement en Edge Function, jetons hachés non devinables, `expo-secure-store` |
| Synchronisation bancale (horloges clientes, suppressions ressuscitées) | Perte de données | `updated_at` serveur par trigger, `deleted_at` tombstones, `revision`, tests deux appareils ; séance en cours locale |
| **Pas de compte Apple Developer / pas de distribution centralisée** | Installation manuelle sur chaque appareil | Expo Go pour tester, dev build pour un usage quotidien ; documenter l'installation dans le README mobile |
| Temps de traitement des sous-agents sur les gros lots | Lots incohérents ou à refaire | Lots fins (P0.1 à P0.10, P1.4a/b, P2.2a/b, P4.1a/b, P5.2a/b), briefs autonomes, revue systématique |

## 7. Suite proposée

1. Ton accord sur ce plan et sur `docs/SUB-ISSUES.md`.
2. Création des sous-issues sur GitHub (je peux rédiger les commandes `gh issue create` si tu le souhaites) et d'un jalon par phase.
3. Lancer P6 (#8) et P0 (#1) en parallèle, avec plusieurs sous-agents sur les lots disjoints de P0, puis P1 et P2.
4. Rien n'est implémenté tant que tu n'as pas donné le go.
