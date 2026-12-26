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
    purpose: 'Fournisseur du coach IA (à venir, lot P5, uniquement avec un compte)',
    location: 'États-Unis',
    status: 'planned',
  },
  {
    name: 'NVIDIA NIM',
    purpose: 'Second fournisseur du coach IA (à venir, lot P5, bascule automatique)',
    location: 'États-Unis',
    status: 'planned',
  },
];

export const SUBPROCESSORS_SUMMARY =
  'Supabase (comptes et synchronisation, région UE), Vercel (pages web), Expo/EAS (distribution de développement), GitHub (CI). Fournisseurs IA Groq et NVIDIA NIM : uniquement lorsque le coach IA (lot P5) sera actif.';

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
