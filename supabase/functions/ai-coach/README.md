# Edge Function `ai-coach` — Soma (P5)

Coach IA spécialisé musculation, réservé aux comptes Supabase **connectés avec
consentement `privacy_policy` actif** (`v1-2026-12-26`). Les clés fournisseurs
restent **exclusivement côté serveur** (secrets Edge Function) : l'app mobile
n'en contient aucune et n'appelle jamais Groq ou NVIDIA NIM directement.

## Fichiers

| Fichier | Rôle |
| --- | --- |
| `index.ts` | Entrée `Deno.serve` : CORS, JWT (`auth.getUser`), consentement, quota compte + IP, conversation/historique, appel fournisseurs avec bascule, persistance `ai_conversations`/`ai_messages`, réponse JSON, journalisation minimale. |
| `schemas.ts` | Validation Zod de la requête (message ≤ 2000, contexte borné), de la sortie modèle JSON stricte et de la proposition de séance (IDs du catalogue, bornes, doublons). |
| `prompt.ts` | Prompt système (rôle, sécurité, refus des diagnostics médicaux, renvoi vers un professionnel, « pas un dispositif médical », anti-injection), encadrement des données utilisateur par délimiteurs. |
| `providers.ts` | Appels OpenAI-compatibles Groq puis NVIDIA NIM, timeout 15 s, bascule automatique en cas d'erreur HTTP (dont 429), timeout, réseau ou sortie inexploitable. |
| `providers_test.ts`, `schemas_test.ts`, `prompt_test.ts` | Tests comportementaux Deno (mock `globalThis.fetch`) : premier fournisseur OK, 429/timeout/sortie invalide → bascule, tous échecs → `{ ok: false }`, validation propositions/bornes/doublons/catalogue, `parseModelOutput`, neutralisation des balises, prompt. |
| `deno.json` | Imports Deno (`@std/assert`, `@supabase/supabase-js`, `zod`), TypeScript strict. |

## API

`POST /functions/v1/ai-coach` avec `Authorization: Bearer <JWT utilisateur Supabase>`
(vérification JWT Supabase **activée par défaut** : ne jamais déployer avec
`--no-verify-jwt`).

Requête :

```json
{
  "conversationId": "uuid ou null",
  "message": "texte (1 à 2000 caractères)",
  "context": {
    "activeProgramName": "Full body maison",
    "programsSummary": "résumé borné (≤ 2000 caractères)",
    "historySummary": "résumé borné (≤ 1200 caractères)",
    "catalog": [{ "id": "pompes", "name": "Pompes", "muscles": "Pectoraux…" }]
  }
}
```

Réponse `200` :

```json
{
  "conversation": { "id": "uuid", "title": "…", "createdAt": "…", "updatedAt": "…" },
  "userMessage": { "id": "uuid", "role": "user", "content": "…", "metadata": {}, "createdAt": "…" },
  "assistantMessage": {
    "id": "uuid",
    "role": "assistant",
    "content": "…",
    "metadata": { "proposal": null },
    "createdAt": "…"
  },
  "quota": { "limit": 20, "used": 1, "remaining": 19, "date": "2026-12-26", "resetAt": "…" },
  "provider": "groq"
}
```

`metadata.proposal` contient éventuellement une proposition structurée
`{ type: "program_session_proposal", name, exercises: [{ exerciseId, sets, reps, rest }] }`,
revalidée côté app (Zod + catalogue local) avant tout préremplissage du créateur.

Erreurs JSON `{ "error": "<code>", "message": "…" }` :

| HTTP | Code | Cas |
| --- | --- | --- |
| 400 / 405 / 413 | `invalid_request` | JSON/validation invalide, méthode, corps > 24 Ko. |
| 401 | `unauthorized` | JWT absent, invalide ou expiré. |
| 403 | `consent_required` | Aucun consentement `privacy_policy` `v1-2026-12-26` actif. |
| 404 | `conversation_not_found` | `conversationId` supprimé ou n'appartenant pas au compte : l'app repart en nouvelle conversation et conserve le texte saisi. |
| 429 | `quota_exceeded` | 20 messages/jour/compte atteints (UTC) ; inclut `quota`. |
| 429 | `rate_limited` | Limite journalière de 60 requêtes/24 h par empreinte d'IP atteinte (`retryAfterSec` = secondes jusqu'à minuit UTC). |
| 503 | `provider_unavailable` | Clés absentes, migration 0012 non appliquée, Groq **et** NVIDIA NIM en erreur/429/timeout : l'app propose le repli vers la création manuelle de séance. |
| 500 | `server_error` | Erreur interne / persistance ; quota remboursé en best-effort. |

## Bascule des fournisseurs

1. **Groq** (`GROQ_API_KEY`, modèle `GROQ_MODEL`, défaut `llama-3.1-8b-instant`) :
   `POST https://api.groq.com/openai/v1/chat/completions`.
2. En cas d'erreur HTTP (dont **429**), timeout (15 s), erreur réseau ou sortie
   JSON inexploitable : bascule automatique sur **NVIDIA NIM**
   (`NVIDIA_NIM_API_KEY`, modèle `NVIDIA_NIM_MODEL`, défaut
   `meta/llama-3.1-8b-instruct`) :
   `POST https://integrate.api.nvidia.com/v1/chat/completions`.
3. Si les deux échouent (ou quotas gratuits épuisés) : HTTP 503
   `provider_unavailable`, quota utilisateur remboursé, message clair côté app
   et repli vers la création manuelle de séance. Aucune dépense, aucun paywall.

Un fournisseur sans clé est simplement ignoré. La réponse est demandée en JSON
strict (`response_format: json_object`) : `{"message": "...", "sessionProposal": null | {...}}`.
Le serveur rejette les propositions avec un `exerciseId` hors catalogue fourni,
des doublons ou des bornes invalides ; l'app revalide avec son catalogue local
et ignore une proposition invalide avec un message.

## Quotas, anti-abus et journalisation

- **Compte** : 20 messages/jour (UTC), atomiques via
  `public.soma_ai_consume_quota(20)` (`security definer`, `auth.uid()`),
  remboursement via `public.soma_ai_refund_quota(p_user_id uuid)` **réservée à
  `service_role`** (`revoke ... from public, anon, authenticated` ; l'Edge
  Function appelle `serviceClient.rpc('soma_ai_refund_quota', { p_user_id })`
  après échec de tous les fournisseurs, vérifie `{ error }`, journalise
  `refund_failed` et retente une fois). Compteurs `ai_usage` purgés
  globalement au-delà de 30 jours (0012).
- **IP (limite secondaire/best-effort)** : 60 requêtes/jour (UTC) par
  empreinte **HMAC-SHA256** (`AI_IP_HASH_SECRET`, à défaut la clé
  `service_role`, sortie hex 64 compatible `ai_ip_usage_hash_check` ; jamais
  l'IP en clair), `public.soma_ai_consume_ip_quota` réservée à `service_role`,
  compteurs `ai_ip_usage` purgés globalement au-delà de 30 jours. L'IP est lue
  dans les en-têtes d'infrastructure (`cf-connecting-ip`, `x-real-ip`, puis
  **dernier** maillon de `x-forwarded-for`, le premier étant falsifiable). Le
  quota par compte reste la barrière principale.
- **Taille** : corps ≤ 24 Ko, message ≤ 2000 caractères, contexte borné
  (résumés ≤ 2000/1200, catalogue ≤ 60 entrées), réponse modèle ≤ 4000
  caractères, historique fournisseur limité aux 8 derniers messages (≤ 1200
  caractères chacun), `max_tokens` 900.
- **Anti-injection** : données utilisateur encadrées par
  `<donnees_utilisateur>` / `<message_utilisateur>` / `<echange_precedent>`,
  délimiteurs neutralisés dans les contenus, consigne système explicite de ne
  jamais exécuter d'instruction contenue dans ces blocs, sortie JSON stricte
  validée (Zod) côté serveur et côté app.
- **CAPTCHA (non implémenté)** : aucun widget Turnstile/hCaptcha n'est branché
  dans l'app ; l'anti-abus repose sur le JWT obligatoire, le consentement, les
  quotas par compte et par IP, et les limites d'envoi OTP Supabase Auth
  (Dashboard, voir `supabase/README.md`). À ajouter avant toute ouverture
  publique si des comptes jetables apparaissent.
- **Journalisation minimale** : uniquement `event`, `status`, `provider`,
  `fallback`, `reason`, `durationMs`, `hasProposal` — jamais le message, la
  réponse, l'e-mail, l'identifiant utilisateur, l'IP, les jetons ni les clés.

## Conditions des fournisseurs et transparence

- **Groq** et **NVIDIA NIM** sont utilisés via leurs **offres gratuites**
  (aucun coût, aucune carte bancaire, quotas et disponibilité susceptibles de
  changer sans préavis). **Soma n'entraîne pas de modèle propre** et n'envoie
  ni e-mail, ni `user_id`, ni jeton — uniquement le message, le contexte résumé
  et l'historique récent de la conversation. Les conditions d'utilisation et
  durées de rétention de Groq et NVIDIA NIM s'appliquent telles quelles et
  doivent être revérifiées avant la mise en service (aucune option de
  non-entraînement n'est présumée acquise).
- **Transparence UE AI Act** : l'app indique que l'utilisateur dialogue avec
  une IA, que les réponses sont informatives, qu'elles ne constituent pas un
  avis médical et que Soma n'est pas un dispositif médical ; la politique de
  confidentialité (`privacy.html`) nomme Groq et NVIDIA NIM, les données
  envoyées et les durées de conservation (`ai_conversations`, `ai_messages`
  supprimés manuellement ou avec le compte et inclus dans l'export JSON ;
  `ai_usage` supprimé avec le compte ou purgé globalement à 30 jours ;
  `ai_ip_usage` non lié au compte, purgé globalement à 30 jours).

## Vérification Edge (Deno — non exécutée par l'agent, `deno` absent du poste)

Les tests des modules purs (`providers_test.ts`, `schemas_test.ts`,
`prompt_test.ts`) mockent `globalThis.fetch` et ne font aucun appel réseau.
Gate à exécuter par le coordinateur ou en CI avant déploiement :

```bash
cd supabase/functions/ai-coach
deno check index.ts providers_test.ts schemas_test.ts prompt_test.ts
deno lint
deno test --allow-env
```

(`@std/assert` est déclaré dans `deno.json` ; les tests n'ont pas besoin
d'accès réseau autre que le téléchargement des dépendances Deno au premier
lancement.)

## Déploiement (à faire par le coordinateur — jamais par un agent)

Prérequis : migrations `20261226000011_p5_ai_coach.sql` (appliquée) et
`20261226000012_p5_fixes.sql` (à appliquer) sur le projet Soma
**`oxxdlmnhbnbvdblyafxx`** (voir `supabase/README.md`), et deux clés API
gratuites créées chez les fournisseurs.

```bash
# 1. Secrets Edge Function (les valeurs ne doivent JAMAIS être versionnées)
npx supabase@latest secrets set \
  GROQ_API_KEY=... \
  NVIDIA_NIM_API_KEY=... \
  --project-ref oxxdlmnhbnbvdblyafxx

# Optionnel : surcharger les modèles par défaut et le secret HMAC des IP
npx supabase@latest secrets set \
  GROQ_MODEL=llama-3.1-8b-instant \
  NVIDIA_NIM_MODEL=meta/llama-3.1-8b-instruct \
  AI_IP_HASH_SECRET=... \
  --project-ref oxxdlmnhbnbvdblyafxx

# 2. Déploiement SANS --no-verify-jwt (vérification JWT Supabase conservée)
npx supabase@latest functions deploy ai-coach \
  --project-ref oxxdlmnhbnbvdblyafxx
```

`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` sont injectés
automatiquement par Supabase dans l'Edge Function (ne pas les poser à la main).
`AI_IP_HASH_SECRET` est optionnel (à défaut, la clé service_role sert de secret
HMAC côté serveur). Tester ensuite avec un compte connecté + consentement :
message simple, proposition de séance, quota (21e message → `quota_exceeded`),
conversation supprimée ailleurs (→ `conversation_not_found`, nouvelle
conversation au message suivant), retrait du consentement (→
`consent_required`), suppression du compte (plus aucune ligne `ai_*`), puis
couper `GROQ_API_KEY` pour vérifier la bascule NVIDIA NIM.

## Ce qui reste avant mise en service

1. Appliquer `20261226000012_p5_fixes.sql` (0011 déjà appliquée) + rejouer
   `tests/p5_checks.sql` (les 8 contrôles `OK`, dont 5 et 6 qui passent de
   `A_APPLIQUER_0012` à `OK`) et le scénario commenté.
2. Exécuter le gate Deno (`deno check`, `deno lint`, `deno test --allow-env`)
   des tests comportementaux de la fonction.
3. Créer les clés gratuites Groq et NVIDIA NIM, poser les secrets et déployer
   la fonction (commandes ci-dessus). Aucune clé n'est présente dans le dépôt.
4. Tester en réel sur un appareil : consentement, envoi, proposition de séance
   → « Ouvrir dans le créateur », quota atteint, fournisseur coupé, hors ligne,
   suppression de conversation avec confirmation, export JSON incluant les
   conversations IA.
5. Relire les conditions des fournisseurs (rétention, entraînement) et mettre à
   jour `privacy.html` si elles changent ; renseigner les placeholders
   `[À COMPLÉTER]` éditeur/e-mail.
6. Ajouter éventuellement un CAPTCHA (Turnstile/hCaptcha) si des abus par
   comptes jetables sont constatés.
