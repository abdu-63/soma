# Découpage en sous-issues GitHub — Soma

Date : 25 décembre 2026 · À ouvrir après validation de `docs/PLAN-ISSUES.md` · Aucune sous-issue n'est créée pour l'instant.

Convention : libellé `enhancement` par défaut (`documentation` pour les docs, `accessibility` pour l'a11y), titre `[<lot>] …` avec l'identifiant de lot du plan (`P0.1`, `P1.4a`, …), parent = issue d'origine. Une sous-issue par lot ; le parent reste ouvert jusqu'à ce que toutes ses sous-issues soient fermées. Issues #4 et #5 fermées en `wontfix` (pas de publication App Store).

## P0 — Socle Expo et parité (parent #1)

| Lot | Titre proposé | Dépend de | Critères d'acceptation (résumé) |
| --- | --- | --- | --- |
| P0.1 | `[P0.1] Initialiser l'app Expo dans mobile/` | — | `mobile/` avec Expo Router, TS strict, ESLint/Prettier, Jest + RNTL, `eas.json`, `AGENTS.md` mobile ; `mobile/` ajouté à `.vercelignore` ; gates verts ; Expo Go ouvre l'app |
| P0.2 | `[P0.2] Design system, thèmes et shell de navigation` (label `accessibility`) | P0.1 | Tokens de `styles.css` portés ; thème auto/clair/sombre ; onglets Séances/Progrès ; safe areas ; réduction des mouvements/transparence et contraste élevé (équivalents natifs) |
| P0.3 | `[P0.3] Modèle métier typé et migration des données` | P0.1 | 20 exercices identiques au README ; types + Zod versionnés ; migration testée de `fullbody.v1` ; orphelin `squat-bulgare.webp` écarté |
| P0.4 | `[P0.4] Persistance locale offline-first (AsyncStorage)` | P0.3 | Reprise après kill ; stockage indisponible géré ; dépôt derrière une interface remplaçable ; compatible Expo Go |
| P0.5 | `[P0.5] Écrans Séances, fiche exercice et Progrès` (label `accessibility`) | P0.2, P0.4 | Parité avec la PWA sur les états vide/plein, thèmes clair/sombre, accessibilité (rôles, labels, focus, cibles 44 pt) ; Réglages inclus |
| P0.6 | `[P0.6] Lecteur de séance, repos et chrono de gainage` | P0.3, P0.5 | Séries, correction, pause/reprise, repos 60/90 ±15 s, glissement, carillon, vibration, gainage 40 s, fin de séance ; tests de la machine à états ; reprise après kill |
| P0.7 | `[P0.7] Écran allumé, son et haptique` | P0.6 | `expo-keep-awake`, `expo-audio`, `expo-haptics` ; réglages de son fonctionnels ; dégradation Expo Go documentée |
| P0.8 | `[P0.8] Prebuild iOS/Android et dev build` | P0.1, P0.7 | Identifiants, icônes, splash ; `expo prebuild` sans retouche manuelle ; `TARGETED_DEVICE_FAMILY=1` si iPhone uniquement ; dev build installé sur appareil personnel par l'utilisateur ; aucun profil App Store |
| P0.9 | `[P0.9] Tests e2e Maestro, CI et checklist de parité` | P0.5, P0.6, P0.8 | CI GitHub Actions verte (typecheck, lint, format, tests) ; parcours critiques couverts par Maestro sur simulateur ; checklist de parité 100 % (20 illustrations référencées) |
| P0.10 | `[P0.10] Reprise des données de la PWA vers l'app` (parent #1, #6) | P0.3 | Bouton d'export JSON dans la PWA ; import dans l'app (fichier ou collage) ; test sur export réel `fullbody.v1` : historique, réglages et séance en cours retrouvés ; export invalide rejeté |
| P0.11 | `[P0.11] Clôture : README racine et sort de la PWA` | P0.9, P0.10 | README racine à jour (PWA legacy, lancement de l'app mobile) ; PWA maintenue en ligne ou déplacée dans `legacy-web/` exclu du déploiement ; `vercel.json` adapté ; aucune route cassée |

## P1 — Supabase, comptes et synchronisation (parent #6)

| Lot | Titre proposé | Dépend de | Critères d'acceptation (résumé) |
| --- | --- | --- | --- |
| P1.1 | `[P1.1] Schéma Supabase, migrations et RLS` | P0.4 | `profiles`, `user_settings`, `programs`, `program_sessions`, `program_exercises`, `workout_logs`, `consents` ; `updated_at` par trigger, `deleted_at`, `revision` ; `supabase db reset` rejoue les migrations ; RLS testée (`anon`, `authenticated`, `service_role`) ; P4/P5 portent leurs migrations |
| P1.2 | `[P1.2] Authentification optionnelle par code e-mail (OTP)` | P1.1 | Mode local par défaut ; session dans `expo-secure-store` ; limitation des envois OTP par IP et compte ; l'app reste utilisable sans compte ou hors ligne ; pas de Sign in with Apple |
| P1.3 | `[P1.3] Liaison local → compte et suppression de compte` | P1.2, P0.10 | Fusion sans perte ; suppression in-app effaçant compte, données, partages et conversations IA (RGPD) |
| P1.4a | `[P1.4a] Synchronisation offline-first (push/pull, file locale)` | P1.3 | Reprise sur erreur réseau ; indicateur d'état ; tests réseau coupé et deux appareils ; la séance en cours reste locale |
| P1.4b | `[P1.4b] Conflits, tombstone et révisions` | P1.4a | Édition concurrente sur deux appareils résolue par `revision` + horodatage serveur ; suppression non ressuscitée ; tests |
| P1.5 | `[P1.5] Consentement, export et pages légales (HTML)` | P1.3, P1.4b | Écran de consentement, export ; politique rédigée **et publiée en HTML** sur Vercel ; base légale, âge 15 ans, durées de conservation, sous-traitants et transferts UE documentés ; README racine mis à jour |

## P2 — Bibliothèque d'exercices et séances personnalisées (parent #2)

| Lot | Titre proposé | Dépend de | Critères d'acceptation (résumé) |
| --- | --- | --- | --- |
| P2.1 | `[P2.1] Catalogue d'exercices et recherche` | P0.3 | Catalogue livré avec l'app (20 + ajouts), filtres muscles/matériel, image manquante gérée, validation Zod |
| P2.2a | `[P2.2a] Programmes locaux (prédéfinis, CRUD, réordonnancement)` | P2.1 | A/B historique sans régression ; créer/dupliquer/renommer/supprimer/réordonner ; fonctionne hors ligne et sans compte |
| P2.2b | `[P2.2b] Synchronisation des programmes via P1.4` | P2.2a, P1.4a | Un programme créé hors ligne remonte au compte après liaison ; test deux appareils |
| P2.3 | `[P2.3] Créateur et éditeur de séance` | P2.2a | Sélection d'exercices, séries, reps (durée en secondes), repos, nom ; cas limites (0 à 15 exercices, doublons, exercice retiré du catalogue) |
| P2.4 | `[P2.4] Lecteur, historique et stats génériques` | P2.3 | Tout programme/séance jouable et repris ; tests sur programme personnalisé |

## P3 — Rappels et calendrier (parent #3)

| Lot | Titre proposé | Dépend de | Critères d'acceptation (résumé) |
| --- | --- | --- | --- |
| P3.1 | `[P3.1] Réglages des jours et de l'heure de rappel` | P2.2a, P1.4a | Jours de la semaine, heure, jours par programme, fuseau ; réglage synchronisé ; aucun rappel par défaut |
| P3.2 | `[P3.2] Notifications locales hebdomadaires` | P3.1 | Rappel reçu au bon jour/heure ; écran d'explication ; permission refusée gérée ; Android 13 + canal ; replanification fuseau/DST/redémarrage ; deep link vers la séance |
| P3.3 | `[P3.3] Ajout au calendrier système` | P3.1 | iOS 17 accès écriture seule (`NSCalendarsWriteOnlyAccessUsageDescription`) ; identifiants d'événements stockés ; suppression limitée aux événements créés ; récurrence sans doublon |

## P4 — Partage de programme (parent #7)

| Lot | Titre proposé | Dépend de | Critères d'acceptation (résumé) |
| --- | --- | --- | --- |
| P4.1a | `[P4.1a] Schéma de partage (shares, share_imports, RPC, RLS)` | P1.1 | Migration `shares` (`token_hash`, `expires_at`, `revoked_at`, `payload`, `owner_id`) et `share_imports` ; jeton haché non devinable ; lien expiré/révoqué refusé ; RLS testée |
| P4.1b | `[P4.1b] Liens universels, code court et feuille de partage` | P4.1a, P2.2a | Domaines associés iOS + App Links Android ; repli code court ; partage système et copie ; aucune donnée personnelle dans le lien |
| P4.2 | `[P4.2] Écran d'import et aperçu du programme` | P4.1b | Aperçu puis import en copie ; lien invalide ou déjà importé géré ; hors ligne géré ; copie conservée même après révocation |
| P4.3 | `[P4.3] Gestion et révocation des partages` | P4.1b | Liste des partages émis, révocation ; la révocation empêche les nouveaux imports et retire le lien ; comportement expliqué dans l'UI |

## P5 — Coach IA musculation (parent #9)

| Lot | Titre proposé | Dépend de | Critères d'acceptation (résumé) |
| --- | --- | --- | --- |
| P5.1 | `[P5.1] Edge Function ai-coach (Groq / NVIDIA NIM, quotas, garde-fous)` | P1.2 | Clé côté serveur uniquement, aucun appel direct depuis l'app ; bascule automatique Groq ↔ NVIDIA NIM testée (erreur, 429) ; prompt système avec avertissement santé et refus des diagnostics ; réservé aux comptes ; quotas par compte (ex. 20 msg/jour, contexte et réponse plafonnés) ; rate-limit IP + compte ; CAPTCHA ; sortie Zod stricte ; anti-injection ; conditions des fournisseurs revues (non-entraînement si disponible) |
| P5.2a | `[P5.2a] Écran chat` | P5.1 | Chat dédié ; états chargement/erreur/hors ligne ; sans compte : invitation à se connecter ; avertissement santé ; l'app reste utilisable si l'IA échoue |
| P5.2b | `[P5.2b] Contexte programme et historique des conversations` | P5.2a | Contexte : programme actif, historique résumé, catalogue ; `ai_conversations`/`ai_messages` liés au compte ; supprimables ; aucune fuite entre utilisateurs |
| P5.3 | `[P5.3] Générer une séance depuis le chat` | P5.2b, P2.3 | JSON validé par Zod, identifiants du catalogue uniquement ; ouvre le créateur pour validation ; jamais de publication automatique |
| P5.4 | `[P5.4] Limites, disponibilité et conformité` | P5.1, P1.5 | Suivi des quotas gratuits ; message clair et repli vers la création manuelle quand tous les fournisseurs sont épuisés ; pas de paywall ni d'IAP ; transparence AI Act et « pas un dispositif médical » dans l'UI et la politique ; fournisseurs nommés dans la politique ; suppression efface `ai_*` |

## P6 — Inspiration design (parent #8)

| Lot | Titre proposé | Dépend de | Critères d'acceptation (résumé) |
| --- | --- | --- | --- |
| P6.1 | `[P6.1] Benchmark design et direction artistique` (label `documentation`) | — | `docs/DESIGN-BENCHMARK.md` : sources (liens + notes datées, aucune capture tierce versionnée), 5 à 10 pistes retenues, impact sur P2.3 et la refonte post-parité ; ne conditionne pas P0.2 |

## Libellés et jalons suggérés

- Libellés existants : `enhancement` (défaut), `documentation` (P6.1), `accessibility` (P0.2, P0.5), `wontfix` (utilisé sur #4 et #5 fermées).
- Jalons proposés : `P0 — Socle Expo`, `P1 — Comptes & sync`, `P2 — Bibliothèque`, `P3 — Rappels`, `P4 — Partage`, `P5 — Coach IA`, `P6 — Design`.
- Total : 35 sous-issues (11 + 6 + 5 + 3 + 4 + 5 + 1). Aucune sous-issue App Store.
