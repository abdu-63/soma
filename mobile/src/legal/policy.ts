/**
 * Référentiel légal P1.5 : version de la politique de confidentialité, URLs des
 * pages publiées (configurables par `EXPO_PUBLIC_SITE_URL`) et sous-traitants.
 */

export const PRIVACY_POLICY_TYPE = 'privacy_policy';
export const PRIVACY_POLICY_VERSION = 'v1-2026-12-26';
export const PRIVACY_POLICY_DATE_LABEL = '26/12/2026';
export const PRIVACY_POLICY_LABEL = `v1 (${PRIVACY_POLICY_DATE_LABEL})`;
export const MINIMUM_CONSENT_AGE = 15;

export const LEGAL_PAGE_PATHS = {
  privacy: 'privacy.html',
  mentions: 'mentions-legales.html',
} as const;

export type LegalPageKey = keyof typeof LEGAL_PAGE_PATHS;

const SITE_URL_PATTERN = /^https?:\/\/[^\s/]+(?:[/?#]\S*)?$/i;

export interface SubprocessorInfo {
  name: string;
  purpose: string;
  location: string;
  status: 'active' | 'planned';
}

/** Sous-traitants et hébergeurs réellement impliqués (ou prévus en P5). */
export const SUBPROCESSORS: readonly SubprocessorInfo[] = [
  {
    name: 'Supabase',
    purpose: 'Authentification par code e-mail et synchronisation (base PostgreSQL)',
    location: 'Union européenne (région UE du projet Soma)',
    status: 'active',
  },
  {
    name: 'Vercel',
    purpose: 'Hébergement des pages web (PWA historique et pages légales)',
    location: 'États-Unis / Union européenne (transferts encadrés)',
    status: 'active',
  },
  {
    name: 'Expo / EAS',
    purpose: 'Distribution de développement de l’app mobile (Expo Go / dev build)',
    location: 'États-Unis (transferts encadrés)',
    status: 'active',
  },
  {
    name: 'GitHub',
    purpose: 'Intégration continue mobile (aucune donnée personnelle de l’app)',
    location: 'États-Unis',
    status: 'active',
  },
  {
    name: 'Groq',
    purpose:
      'Coach IA (compte connecté avec consentement valide, appels uniquement depuis l’Edge Function Supabase, bascule vers NVIDIA NIM si indisponible)',
    location: 'États-Unis (transferts encadrés)',
    status: 'active',
  },
  {
    name: 'NVIDIA NIM',
    purpose: 'Second fournisseur du coach IA (bascule automatique si Groq échoue ou sature)',
    location: 'États-Unis (transferts encadrés)',
    status: 'active',
  },
];

export const SUBPROCESSORS_SUMMARY =
  'Supabase (comptes, synchronisation et Edge Function du coach IA, région UE), Vercel (pages web), Expo/EAS (distribution de développement), GitHub (CI), fournisseurs du coach IA Groq et NVIDIA NIM (uniquement sur demande avec un compte connecté et consenti, bascule automatique).';

/**
 * Formulations juridiques partagées entre l'app et les tests de cohérence des
 * pages HTML publiées (évite les divergences de vocabulaire).
 */
export const LEGAL_COPY = {
  otpPurpose:
    'L’authentification par code e-mail (OTP) est traitée avant le consentement de synchronisation : l’adresse e-mail est transmise à Supabase Auth pour envoyer et vérifier le code, et un compte technique est créé (base contractuelle).',
  consentPurpose:
    'Le consentement porte sur la synchronisation des données de séance (réglages, programmes personnalisés, historique, preuve de consentement) et non sur l’envoi du code de connexion.',
  refusalDeletesAccount:
    'En cas de refus du consentement, le compte côté serveur est supprimé si la connexion le permet ; sinon un message honnête indique que le compte n’a pas pu être supprimé et qu’aucune donnée de séance n’a été envoyée.',
  localClear:
    '« Effacer mes données » efface uniquement cet appareil : historique, programmes personnalisés et séance en cours ; le thème, le son et la preuve locale de consentement sont conservés. Les données du compte ne sont pas supprimées et peuvent revenir à la prochaine synchronisation.',
  tombstonesRetention:
    'Suppressions logiques (tombstones) : conservées jusqu’à leur purge physique, au plus tôt 30 jours après la suppression, lors de la prochaine synchronisation d’un appareil connecté.',
  historyData:
    'Historique des séances terminées : dates, durée, nombre de séries et d’exercices réalisés.',
  aiTransparency:
    'Tu dialogues avec une IA (assistant conversationnel automatisé, transparence UE AI Act), pas avec un humain. Ses réponses sont informatives, ne constituent pas un avis médical et Soma n’est pas un dispositif médical : en cas de douleur, blessure ou pathologie, consulte un professionnel de santé.',
  aiData:
    'Données envoyées au coach IA (compte connecté avec consentement actif) : ton message, un contexte borné (programme actif et noms des autres programmes, historique résumé — nombre de séances, séries, dernières séances — et catalogue d’exercices avec identifiants, noms et muscles) ainsi que les derniers échanges de la conversation. Aucune adresse e-mail, aucun identifiant de compte et aucune clé fournisseur ne sont transmis au fournisseur IA.',
  aiProviders:
    'Fournisseurs IA : Groq en priorité, puis NVIDIA NIM en bascule automatique si Groq est indisponible ou saturé (HTTP 429, erreur ou délai dépassé). Les appels passent uniquement par une Edge Function Supabase qui garde les clés côté serveur ; aucun appel direct n’est fait depuis l’app. Aucun paywall ni achat intégré : les offres gratuites peuvent être saturées et le coach propose alors la création manuelle de séance.',
  aiRetention:
    'Conversations IA (`ai_conversations`, `ai_messages`) : conservées tant que tu ne les supprimes pas (suppression d’une conversation ou de tout l’historique dans le coach) ou que ton compte existe, puis supprimées avec le compte (RPC `delete_own_account`) ; elles sont incluses dans l’export JSON du compte (Compte → Confidentialité → Exporter mes données). Compteurs de quota (`ai_usage` par compte, `ai_ip_usage` par empreinte HMAC d’IP, non liée au compte) : purgés globalement au-delà de 30 jours glissants à chaque appel des RPC de quota ; `ai_usage` est aussi supprimé avec le compte et `ai_ip_usage` disparaît par cette purge à 30 jours.',
  aiNotTraining:
    'Soma n’entraîne pas de modèle propre et n’envoie aucun identifiant de compte ; les conditions d’utilisation et durées de rétention de Groq et NVIDIA NIM s’appliquent et doivent être revérifiées avant la mise en service (offres gratuites susceptibles d’évoluer).',
} as const;

/**
 * URL publique configurée par `EXPO_PUBLIC_SITE_URL`. Vide, absente ou invalide
 * → `null` : l'app affiche alors la politique intégrée à la place du lien.
 */
export function getConfiguredSiteUrl(rawValue?: string | null): string | null {
  const source = rawValue === undefined ? process.env.EXPO_PUBLIC_SITE_URL : rawValue;
  const candidate = (source ?? '').trim();
  if (candidate.length === 0) return null;
  if (!SITE_URL_PATTERN.test(candidate)) return null;
  try {
    const url = new URL(candidate);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return candidate.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

export function buildLegalPageUrl(page: LegalPageKey, siteUrl?: string | null): string | null {
  const base = getConfiguredSiteUrl(siteUrl);
  if (!base) return null;
  return `${base}/${LEGAL_PAGE_PATHS[page]}`;
}

export function getPrivacyPolicyUrl(siteUrl?: string | null): string | null {
  return buildLegalPageUrl('privacy', siteUrl);
}

export function getMentionsLegalesUrl(siteUrl?: string | null): string | null {
  return buildLegalPageUrl('mentions', siteUrl);
}

export function formatLegalDate(timestampMs: number): string {
  const date = new Date(timestampMs);
  if (Number.isNaN(date.getTime())) return '—';
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${day}/${month}/${date.getFullYear()}`;
}

/** Libellé court affiché dans les écrans (version + date de la politique). */
export function privacyPolicyLabel(): string {
  return `Politique de confidentialité · ${PRIVACY_POLICY_LABEL}`;
}
