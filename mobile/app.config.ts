import type { ConfigContext } from 'expo/config';

const SITE_HOST_PATTERN =
  /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i;

/**
 * Domaine des liens universels (iOS `associatedDomains`) et App Links Android,
 * dérivé uniquement de `EXPO_PUBLIC_SITE_URL` (https). Aucun domaine inventé :
 * sans variable (ou hors https), la configuration reste strictement identique
 * à `app.json` (seul le scheme `soma://` fonctionne).
 */
function shareSiteHost(): string | null {
  const raw = process.env.EXPO_PUBLIC_SITE_URL?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:') return null;
    const host = url.hostname.toLowerCase();
    return SITE_HOST_PATTERN.test(host) ? host : null;
  } catch {
    return null;
  }
}

// Toute la configuration statique vit dans app.json (nom, slug, plateformes, scheme,
// identifiants, infoPlist). Ce fichier n'ajoute que les valeurs calculées (domaines
// associés et App Links dérivés de EXPO_PUBLIC_SITE_URL), sans dupliquer de clé.
export default ({ config }: ConfigContext) => {
  const host = shareSiteHost();
  if (!host) return config;

  const ios = config.ios ?? {};
  const android = config.android ?? {};
  const domain = `applinks:${host}`;
  const associatedDomains = ios.associatedDomains ?? [];
  const nextDomains = associatedDomains.includes(domain)
    ? associatedDomains
    : [...associatedDomains, domain];

  const existingFilters = android.intentFilters ?? [];
  const hasShareFilter = existingFilters.some((filter) => {
    const entries = Array.isArray(filter.data) ? filter.data : filter.data ? [filter.data] : [];
    return entries.some((entry) => entry.host === host);
  });
  const shareFilter = {
    action: 'VIEW',
    autoVerify: true,
    data: [
      { scheme: 'https', host, pathPrefix: '/share.html' },
      { scheme: 'https', host, pathPrefix: '/share' },
    ],
    category: ['BROWSABLE', 'DEFAULT'],
  };
  const intentFilters = hasShareFilter ? existingFilters : [...existingFilters, shareFilter];

  return {
    ...config,
    ios: {
      ...ios,
      associatedDomains: nextDomains,
    },
    android: {
      ...android,
      intentFilters,
    },
  };
};
