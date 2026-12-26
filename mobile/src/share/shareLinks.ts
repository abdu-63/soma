import { getConfiguredSiteUrl } from '@/legal/policy';

import { normalizeShareToken } from './sharePayload';

export const SHARE_LINK_PATH = 'share.html';
export const SHARE_SCHEME_PREFIX = 'soma://share/';

/**
 * Construit le lien de partage :
 * - `https://<site>/share.html?t=<token>` si `EXPO_PUBLIC_SITE_URL` est une URL
 *   https valide (un site http est refusé : le jeton ne doit jamais transiter en
 *   clair sur HTTP) ;
 * - sinon repli scheme `soma://share/<token>` (l'app reste la seule cible).
 * Le jeton reste le seul secret ; aucune donnée personnelle dans l'URL.
 */
export function buildShareLink(token: string, siteUrl?: string | null): string | null {
  const normalized = normalizeShareToken(token);
  if (!normalized) return null;
  const base = getConfiguredSiteUrl(siteUrl);
  if (base && /^https:\/\//i.test(base)) {
    return `${base}/${SHARE_LINK_PATH}?t=${normalized}`;
  }
  return `${SHARE_SCHEME_PREFIX}${normalized}`;
}

/** Lien scheme personnalisé (deep link direct dans l'app). */
export function buildSchemeShareLink(token: string): string | null {
  const normalized = normalizeShareToken(token);
  return normalized ? `${SHARE_SCHEME_PREFIX}${normalized}` : null;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * Extrait le jeton d'une URL de partage :
 * - `soma://share/<token>` (et `soma:///share/<token>`) ;
 * - `https://<site>/share.html?t=<token>` ;
 * - `https://<site>/share/<token>` (chemin universel) ;
 * - `exp://…/--/share/<token>` (Expo Go).
 */
export function parseShareUrl(url: string | null | undefined): string | null {
  if (typeof url !== 'string') return null;
  const candidate = url.trim();
  if (candidate.length === 0) return null;

  const schemeMatch = /^soma:\/\/(?:share\/)?([^/?#\s]+)/i.exec(candidate);
  if (schemeMatch) {
    const token = normalizeShareToken(safeDecode(schemeMatch[1] ?? ''));
    if (token) return token;
  }
  const tripleSlashMatch = /^soma:\/\/\/share\/([^/?#\s]+)/i.exec(candidate);
  if (tripleSlashMatch) {
    const token = normalizeShareToken(safeDecode(tripleSlashMatch[1] ?? ''));
    if (token) return token;
  }

  const queryMatch = /[?&]t=([^&#\s]+)/i.exec(candidate);
  if (queryMatch && /^(https?:\/\/|exp:\/\/|soma:\/\/)/i.test(candidate)) {
    const token = normalizeShareToken(safeDecode(queryMatch[1] ?? ''));
    if (token) return token;
  }

  const pathMatch = /\/(?:--\/)?share\/([^/?#\s]+)/i.exec(candidate);
  if (pathMatch && /^(https?:\/\/|exp:\/\/|soma:\/)/i.test(candidate)) {
    const token = normalizeShareToken(safeDecode(pathMatch[1] ?? ''));
    if (token) return token;
  }

  return null;
}

function firstParam(value: string | string[] | null | undefined): string | null {
  if (Array.isArray(value)) return value.length > 0 ? (value[0] ?? null) : null;
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/**
 * Extrait le jeton des paramètres de route (`/share/<token>` ou `/share?t=…`) :
 * accepte un jeton brut, encodé, avec tirets ou une URL complète.
 */
export function resolveShareRouteToken(
  tokenParam?: string | string[] | null,
  tParam?: string | string[] | null
): string | null {
  const raw = firstParam(tokenParam) ?? firstParam(tParam);
  if (!raw) return null;
  return extractShareToken(raw);
}

/**
 * Extrait un jeton depuis une saisie libre : code (avec ou sans tirets/espaces,
 * majuscules acceptées), lien `soma://…`, lien `https://…/share.html?t=…`, ou
 * message complet collé contenant un lien ou un code.
 */
export function extractShareToken(input: string | null | undefined): string | null {
  if (typeof input !== 'string') return null;
  const candidate = input.trim();
  if (candidate.length === 0) return null;

  const direct = normalizeShareToken(candidate);
  if (direct) return direct;

  const fromUrl = parseShareUrl(candidate);
  if (fromUrl) return fromUrl;

  const queryMatch = /[?&]t=([^&#\s]+)/i.exec(candidate);
  if (queryMatch) {
    const token = normalizeShareToken(safeDecode(queryMatch[1] ?? ''));
    if (token) return token;
  }

  const grouped = /(?:^|[^0-9a-fA-F])((?:[0-9a-fA-F]{4}-){7}[0-9a-fA-F]{4})(?![0-9a-fA-F])/.exec(
    candidate
  );
  if (grouped) {
    const token = normalizeShareToken(grouped[1] ?? '');
    if (token) return token;
  }

  const contiguous = /(?:^|[^0-9a-fA-F])([0-9a-fA-F]{32})(?![0-9a-fA-F])/.exec(candidate);
  if (contiguous) {
    const token = normalizeShareToken(contiguous[1] ?? '');
    if (token) return token;
  }

  return null;
}
