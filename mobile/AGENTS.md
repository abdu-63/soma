# Instructions pour les Agents IA — Soma Mobile

**Soma** : application mobile personnelle de musculation (programmes prédéfinis Push / Pull maison à 4 séances et PPL salle à 6 séances, programmes personnalisés, suivi de séances). Pas de publication App Store : distribution via Expo Go puis dev build sur appareils personnels.

## Stack

- Expo SDK 58 (`expo ~58.1.4`), React Native `0.88.2`, React `19.3.0`, Expo Router `~58.1.1`, TypeScript strict.
- Reanimated `4.7.1` + `react-native-gesture-handler`, AsyncStorage (`@react-native-async-storage/async-storage`) — **pas de MMKV** (compatibilité Expo Go).
- Jest + `@testing-library/react-native`, ESLint + Prettier.
- Aligné sur les versions de `../cinelyon-app` mais sans son domaine.

## Commandes

```bash
npm run typecheck    # tsc --noEmit
npm run lint         # eslint .
npm run format:check # prettier --check . (npm run format pour corriger)
npm test             # jest --maxWorkers=2
npm start            # Expo (Expo Go)
```

- `npm run ios` / `npm run android` compilent un dev build local (`expo run:ios` / `expo run:android`, destinés à l'utilisateur) ; pour Expo Go, utiliser `npx expo start --go`.

## Règles

1. **Dossiers natifs** : ne jamais modifier `ios/` ou `android/` à la main. Passer par `app.json` / `app.config.ts`, puis `npx expo prebuild --no-install` (autorisé aux agents ; jamais de build, d'archive ni d'installation par un agent).
2. **`app.json` vs `app.config.ts`** : valeur statique → `app.json` ; valeur calculée ou mod natif → `app.config.ts`. Ne jamais dupliquer une clé dans les deux fichiers.
3. **Secrets** : aucun secret dans le dépôt. L'app ne porte que `EXPO_PUBLIC_SUPABASE_URL` et `EXPO_PUBLIC_SUPABASE_ANON_KEY` (voir `.env.example`, `.env` ignoré). Les clés serveur restent dans les Edge Functions.
4. **Aucun build par un agent** : pas de `eas build/submit`, pas de `xcodebuild`, pas d'archive, pas de profil App Store dans `eas.json`. L'agent s'arrête au prebuild et aux gates.
5. **AsyncStorage et non MMKV** : persistance locale derrière une interface remplaçable, compatible Expo Go.
6. **Expo Go d'abord** : toute fonctionnalité doit fonctionner dans Expo Go sauf mention explicite. En particulier `expo-audio`, `expo-haptics` et `expo-keep-awake` fonctionnent dans Expo Go (SDK 58) ; le statut « Nécessite un dev build » ne s'affiche que si un module natif requis est absent/inaccessible (par ex. notifications push ou build sans module).
7. **Fin de tâche** : sans `npm run typecheck` + `npm run lint` + `npm run format:check` + `npm test` verts, la tâche n'est pas terminée.

## Qualité

- CI GitHub Actions : `.github/workflows/mobile-ci.yml` (Node 22, `npm ci`, typecheck, lint, format:check, tests ; sans secret ni déploiement).
- Tests e2e Maestro : `mobile/.maestro/flows/` (dev build iOS, `appId: fr.soma.app`) ; commandes et prérequis dans `README.md`. Les agents ne lancent ni build ni installation ; ne pas installer Maestro sans accord.
- Parité PWA : checklist dans `PARITY.md` (43 illustrations RepDB Push / Pull + 64 PPL salle + 12 ajouts + 20 historiques, écarts connus).

## Documentation

- Plan et décisions : `../docs/PLAN-ISSUES.md`
- Découpage des lots : `../docs/SUB-ISSUES.md`
- Lancement, CI, Maestro : `README.md`
- Parité PWA → mobile : `PARITY.md`
