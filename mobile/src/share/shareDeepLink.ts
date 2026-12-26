import { Linking } from 'react-native';

import { parseShareUrl } from './shareLinks';

export interface ShareLinkListenerDeps {
  getInitialURL?: () => Promise<string | null>;
  addEventListener?: (type: 'url', handler: (event: { url: string }) => void) => { remove(): void };
  now?: () => number;
}

export interface ShareLinkListener {
  dispose(): void;
}

const DEDUPE_WINDOW_MS = 1500;

/**
 * Écoute les liens de partage entrants (cold start via `getInitialURL` et app
 * déjà ouverte via l'événement `url`) : `soma://share/<token>`, liens universels
 * `https://<site>/share.html?t=<token>` et `/share/<token>`. Déduplique un même
 * lien reçu deux fois au lancement (initial + event).
 */
export function startShareLinkListener(
  onToken: (token: string) => void,
  deps: ShareLinkListenerDeps = {}
): ShareLinkListener {
  let disposed = false;
  let lastUrl: string | null = null;
  let lastAt = 0;
  const now = deps.now ?? Date.now;

  const handle = (url: string | null | undefined): void => {
    if (disposed || typeof url !== 'string' || url.length === 0) return;
    const token = parseShareUrl(url);
    if (!token) return;
    const timestamp = now();
    if (lastUrl === url && timestamp - lastAt < DEDUPE_WINDOW_MS) return;
    lastUrl = url;
    lastAt = timestamp;
    onToken(token);
  };

  let subscription: { remove(): void } | null = null;
  try {
    const addEventListener =
      deps.addEventListener ??
      ((type: 'url', handler: (event: { url: string }) => void) =>
        Linking.addEventListener(type, handler));
    subscription = addEventListener('url', (event) => handle(event.url));
  } catch {
    subscription = null;
  }

  try {
    const getInitialURL = deps.getInitialURL ?? (() => Linking.getInitialURL());
    void Promise.resolve(getInitialURL())
      .then((url) => handle(url))
      .catch(() => undefined);
  } catch {
    // Linking indisponible : aucun lien initial à traiter.
  }

  return {
    dispose(): void {
      disposed = true;
      try {
        subscription?.remove();
      } catch {
        // Déjà retiré.
      }
      subscription = null;
    },
  };
}
