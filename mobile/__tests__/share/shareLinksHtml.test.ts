import fs from 'node:fs';
import path from 'node:path';

import type { ConfigContext } from 'expo/config';
import { Linking } from 'react-native';

import appConfig from '../../app.config';
import {
  buildSchemeShareLink,
  buildShareLink,
  extractShareToken,
  formatShareCode,
  parseShareUrl,
  resolveShareRouteToken,
  startShareLinkListener,
} from '@/share';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
  },
}));

const ROOT = path.resolve(__dirname, '../../..');
const TOKEN = '0123456789abcdef0123456789abcdef';
const CODE = formatShareCode(TOKEN);

describe('liens de partage (P4.1b)', () => {
  it('construit le lien site si EXPO_PUBLIC_SITE_URL est fourni, sinon le scheme soma://', () => {
    expect(buildShareLink(TOKEN, 'https://soma.example.fr')).toBe(
      `https://soma.example.fr/share.html?t=${TOKEN}`
    );
    expect(buildShareLink(TOKEN, 'https://soma.example.fr/')).toBe(
      `https://soma.example.fr/share.html?t=${TOKEN}`
    );
    expect(buildShareLink(TOKEN, null)).toBe(`soma://share/${TOKEN}`);
    expect(buildShareLink(TOKEN, 'pas-une-url')).toBe(`soma://share/${TOKEN}`);
    expect(buildShareLink(TOKEN, 'http://soma.example.fr')).toBe(`soma://share/${TOKEN}`);
    expect(buildSchemeShareLink(TOKEN)).toBe(`soma://share/${TOKEN}`);
    expect(buildShareLink('invalide', 'https://soma.example.fr')).toBeNull();
    expect(buildSchemeShareLink('invalide')).toBeNull();
  });

  it('lit EXPO_PUBLIC_SITE_URL par défaut sans inventer de domaine', () => {
    const previous = process.env.EXPO_PUBLIC_SITE_URL;
    delete process.env.EXPO_PUBLIC_SITE_URL;
    try {
      expect(buildShareLink(TOKEN)).toBe(`soma://share/${TOKEN}`);
      process.env.EXPO_PUBLIC_SITE_URL = 'https://soma.example.org';
      expect(buildShareLink(TOKEN)).toBe(`https://soma.example.org/share.html?t=${TOKEN}`);
    } finally {
      if (previous === undefined) delete process.env.EXPO_PUBLIC_SITE_URL;
      else process.env.EXPO_PUBLIC_SITE_URL = previous;
    }
  });

  it('extrait le jeton des URLs scheme, universelles et Expo Go', () => {
    expect(parseShareUrl(`soma://share/${TOKEN}`)).toBe(TOKEN);
    expect(parseShareUrl(`soma:///share/${TOKEN}`)).toBe(TOKEN);
    expect(parseShareUrl(`soma://share/${TOKEN}?utm=1`)).toBe(TOKEN);
    expect(parseShareUrl(`https://soma.example.fr/share.html?t=${TOKEN}`)).toBe(TOKEN);
    expect(parseShareUrl(`https://soma.example.fr/share.html?x=1&t=${CODE.toUpperCase()}`)).toBe(
      TOKEN
    );
    expect(parseShareUrl(`https://soma.example.fr/share/${TOKEN}`)).toBe(TOKEN);
    expect(parseShareUrl(`exp://192.168.1.10:8081/--/share/${TOKEN}`)).toBe(TOKEN);
    expect(parseShareUrl('https://soma.example.fr/privacy.html')).toBeNull();
    expect(parseShareUrl('soma://player?session=A')).toBeNull();
    expect(parseShareUrl(null)).toBeNull();
    expect(parseShareUrl(`https://soma.example.fr/share.html?t=invalide`)).toBeNull();
    expect(parseShareUrl(`foo/share.html?t=${TOKEN}`)).toBeNull();
    expect(parseShareUrl(`/share.html?t=${TOKEN}`)).toBeNull();
  });

  it('extrait le jeton d’un code collé, d’un lien ou du message de partage complet', () => {
    expect(extractShareToken(CODE)).toBe(TOKEN);
    expect(extractShareToken(CODE.toLowerCase())).toBe(TOKEN);
    expect(extractShareToken(TOKEN)).toBe(TOKEN);
    expect(extractShareToken(`  ${CODE}  `)).toBe(TOKEN);
    expect(extractShareToken(`soma://share/${TOKEN}`)).toBe(TOKEN);
    expect(extractShareToken(`https://soma.example.fr/share.html?t=${TOKEN}`)).toBe(TOKEN);
    expect(
      extractShareToken(
        `Programme « Full body » à importer dans Soma.\nhttps://soma.example.fr/share.html?t=${TOKEN}\nCode de partage : ${CODE}`
      )
    ).toBe(TOKEN);
    expect(extractShareToken(`Code : ${CODE}`)).toBe(TOKEN);
    expect(extractShareToken('')).toBeNull();
    expect(extractShareToken('bonjour')).toBeNull();
    expect(extractShareToken('0123456789abcdef0123456789abcde')).toBeNull();
  });

  it('résout le jeton des paramètres de route /share/<token> et ?t=', () => {
    expect(resolveShareRouteToken(TOKEN, undefined)).toBe(TOKEN);
    expect(resolveShareRouteToken([TOKEN], undefined)).toBe(TOKEN);
    expect(resolveShareRouteToken(undefined, TOKEN)).toBe(TOKEN);
    expect(resolveShareRouteToken(encodeURIComponent(CODE), undefined)).toBe(TOKEN);
    expect(resolveShareRouteToken([], [])).toBeNull();
    expect(resolveShareRouteToken('invalide', null)).toBeNull();
    expect(resolveShareRouteToken(null, undefined)).toBeNull();
  });

  it('écoute les deep links entrants (URL initiale, événement url, déduplication)', async () => {
    const listeners: ((event: { url: string }) => void)[] = [];
    const remove = jest.fn();
    const addEventListener = jest.fn((_type: 'url', handler: (event: { url: string }) => void) => {
      listeners.push(handler);
      return { remove };
    });
    const getInitialURL = jest.fn(async () => `soma://share/${TOKEN}`);
    const onToken = jest.fn();
    let clock = 1_000_000;
    const listener = startShareLinkListener(onToken, {
      addEventListener,
      getInitialURL,
      now: () => clock,
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(onToken).toHaveBeenCalledTimes(1);
    expect(onToken).toHaveBeenCalledWith(TOKEN);

    // Même URL reçue une seconde fois au lancement dans la fenêtre de déduplication.
    const duplicateToken = 'fedcba9876543210fedcba9876543210';
    listeners[0]?.({ url: `soma://share/${duplicateToken}` });
    expect(onToken).toHaveBeenCalledTimes(2);
    expect(onToken).toHaveBeenLastCalledWith(duplicateToken);

    clock += 500;
    listeners[0]?.({ url: `soma://share/${duplicateToken}` });
    expect(onToken).toHaveBeenCalledTimes(2);

    listeners[0]?.({ url: 'soma://player?session=A' });
    expect(onToken).toHaveBeenCalledTimes(2);

    clock += 5_000;
    listeners[0]?.({ url: `https://soma.example.fr/share.html?t=${TOKEN}` });
    expect(onToken).toHaveBeenCalledTimes(3);

    listener.dispose();
    expect(remove).toHaveBeenCalledTimes(1);
    listeners[0]?.({ url: `https://soma.example.fr/share.html?t=${TOKEN}` });
    expect(onToken).toHaveBeenCalledTimes(3);
  });

  it('traite un lien universel https /share.html?t= reçu au démarrage à froid', async () => {
    const onToken = jest.fn();
    const listener = startShareLinkListener(onToken, {
      getInitialURL: async () => `https://soma.example.fr/share.html?t=${TOKEN}`,
      addEventListener: () => ({ remove: jest.fn() }),
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(onToken).toHaveBeenCalledWith(TOKEN);
    listener.dispose();
  });

  it('utilise Linking par défaut et reste silencieux si aucun lien de partage', async () => {
    const spy = jest.spyOn(Linking, 'getInitialURL').mockResolvedValue('soma://player?session=A');
    const addSpy = jest
      .spyOn(Linking, 'addEventListener')
      .mockReturnValue({ remove: jest.fn() } as unknown as ReturnType<
        typeof Linking.addEventListener
      >);
    const onToken = jest.fn();
    const listener = startShareLinkListener(onToken);
    await Promise.resolve();
    await Promise.resolve();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(addSpy).toHaveBeenCalledTimes(1);
    expect(onToken).not.toHaveBeenCalled();
    listener.dispose();
    spy.mockRestore();
    addSpy.mockRestore();
  });
});

describe('page web share.html et fichiers .well-known (P4.1b)', () => {
  const shareHtml = fs.readFileSync(path.join(ROOT, 'share.html'), 'utf8');
  const aasa = JSON.parse(
    fs.readFileSync(path.join(ROOT, '.well-known/apple-app-site-association'), 'utf8')
  ) as {
    applinks: { details: { appIDs?: string[]; components?: { '/': string }[] }[] };
  };
  const assetlinks = JSON.parse(
    fs.readFileSync(path.join(ROOT, '.well-known/assetlinks.json'), 'utf8')
  ) as {
    relation: string[];
    target: { namespace: string; package_name: string; sha256_cert_fingerprints: string[] };
  }[];
  const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8')) as {
    headers: { source: string; headers: { key: string; value: string }[] }[];
  };
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');

  it('share.html est une page statique autonome qui tente d’ouvrir l’app et affiche le code', () => {
    expect(shareHtml.trimStart().toLowerCase().startsWith('<!doctype html>')).toBe(true);
    expect(shareHtml).toContain('<html lang="fr">');
    expect(shareHtml).toContain('viewport');
    expect(shareHtml).toContain('<main');
    expect(shareHtml).toContain('soma://share/');
    expect(shareHtml).toContain("get('t')");
    expect(shareHtml).toContain('URLSearchParams');
    expect(shareHtml).toContain('Ouvrir dans l’app Soma');
    expect(shareHtml).toContain('Importer un programme partagé');
    expect(shareHtml).toContain('Soma — app personnelle');
    expect(shareHtml).toContain('TOKEN_PATTERN');
    expect(shareHtml).not.toMatch(/<script\s+src=/i);
    expect(shareHtml).not.toMatch(/<link[^>]+href="https?:/i);
    expect(shareHtml).not.toMatch(/<img[^>]+src="https?:/i);
    expect(shareHtml).not.toMatch(/service_role|anon[_ ]key|secret/i);
  });

  it('apple-app-site-association associe l’appID TeamID.bundleId au chemin de partage', () => {
    const details = aasa.applinks.details;
    expect(details.length).toBeGreaterThan(0);
    expect(details[0]?.appIDs).toContain('2QBVJLCNR2.fr.soma.app');
    expect(details[0]?.components?.map((component) => component['/'])).toEqual(
      expect.arrayContaining(['/share.html', '/share/*'])
    );
  });

  it('assetlinks.json cible le package Android fr.soma.app avec empreinte placeholder documentée', () => {
    expect(assetlinks).toHaveLength(1);
    expect(assetlinks[0]?.relation).toContain('delegate_permission/common.handle_all_urls');
    expect(assetlinks[0]?.target.namespace).toBe('android_app');
    expect(assetlinks[0]?.target.package_name).toBe('fr.soma.app');
    expect(assetlinks[0]?.target.sha256_cert_fingerprints[0]).toMatch(/REMPLACER_PAR_EMPREINTE/);
  });

  it('Vercel sert les fichiers .well-known et share.html avec les bons types/cache', () => {
    const bySource = new Map(vercel.headers.map((entry) => [entry.source, entry.headers]));
    expect(
      bySource
        .get('/.well-known/apple-app-site-association')
        ?.some(
          (header) => header.key === 'Content-Type' && header.value.includes('application/json')
        )
    ).toBe(true);
    expect(
      bySource
        .get('/.well-known/assetlinks.json')
        ?.some(
          (header) => header.key === 'Content-Type' && header.value.includes('application/json')
        )
    ).toBe(true);
    expect(bySource.get('/share.html')?.some((header) => header.key === 'Cache-Control')).toBe(
      true
    );
  });

  it('share.html n’est pas précaché et ne peut pas écraser index.html dans le service worker', () => {
    expect(sw).not.toContain("'share.html'");
    expect(sw).toContain('isShell');
    expect(sw).toContain('isSharePage');
    expect(sw).toMatch(/const CACHE_NAME = 'soma-shell-v\d+'/);
  });

  it('share.html affiche le bouton Ouvrir dans l’app sans classe hidden dans le markup', () => {
    expect(shareHtml).not.toMatch(/id="open-app"[^>]*class="[^"]*hidden/);
    expect(shareHtml).not.toMatch(/class="[^"]*hidden[^"]*"[^>]*id="open-app"/);
    expect(shareHtml).toContain('id="open-app"');
    expect(shareHtml).toContain("openEl.classList.remove('hidden')");
    expect(shareHtml).toContain('safeDecode');
    expect(shareHtml).toContain('window.location.hash');
  });

  it('share.html gère ?t=, #t=, jeton invalide et pourcentage malformé sans lever', () => {
    interface FakeClassList {
      add(name: string): void;
      remove(name: string): void;
      contains(name: string): boolean;
    }
    interface FakeElement {
      textContent: string;
      classList: FakeClassList;
      attributes: Record<string, string>;
      setAttribute(name: string, value: string): void;
      addEventListener(type: string, handler: () => void): void;
    }
    const script = /<script>([\s\S]*?)<\/script>/.exec(shareHtml)?.[1] ?? '';
    const run = (search: string, hash: string) => {
      const makeClassList = (): FakeClassList => {
        const classes = new Set<string>();
        return {
          add: (name) => {
            classes.add(name);
          },
          remove: (name) => {
            classes.delete(name);
          },
          contains: (name) => classes.has(name),
        };
      };
      const makeElement = (): FakeElement => ({
        textContent: '',
        classList: makeClassList(),
        attributes: {},
        setAttribute(name, value) {
          this.attributes[name] = value;
        },
        addEventListener() {
          // Aucun clic simulé ici.
        },
      });
      const elements: Record<string, FakeElement> = {
        'share-code': makeElement(),
        'open-app': makeElement(),
        'copy-code': makeElement(),
        status: makeElement(),
        instructions: makeElement(),
      };
      const location = { search, hash, href: '' };
      const fakeWindow: { location: typeof location; setTimeout: (fn: () => void) => number } = {
        location,
        setTimeout: (fn) => {
          fn();
          return 0;
        },
      };
      const fakeDocument = {
        getElementById: (id: string) => elements[id] ?? null,
        hidden: false,
      };
      const fakeNavigator = { clipboard: { writeText: async () => undefined } };
      const execute = new Function('window', 'document', 'navigator', script) as (
        w: typeof fakeWindow,
        d: typeof fakeDocument,
        n: typeof fakeNavigator
      ) => void;
      expect(() => execute(fakeWindow, fakeDocument, fakeNavigator)).not.toThrow();
      return {
        code: elements['share-code'],
        open: elements['open-app'],
        copy: elements['copy-code'],
        status: elements.status,
        location,
      };
    };

    const expectedCode = formatShareCode(TOKEN);
    for (const [search, hash] of [
      [`?t=${TOKEN}`, ''],
      ['', `#t=${TOKEN}`],
      ['', `#${TOKEN}`],
    ] as const) {
      const result = run(search, hash);
      expect(result.code?.textContent).toBe(expectedCode);
      expect(result.open?.attributes.href).toBe(`soma://share/${TOKEN}`);
      expect(result.open?.classList.contains('hidden')).toBe(false);
      expect(result.copy?.classList.contains('hidden')).toBe(false);
      expect(result.location.href).toBe(`soma://share/${TOKEN}`);
    }

    const invalid = run('?t=invalide', '');
    expect(invalid.open?.classList.contains('hidden')).toBe(true);
    expect(invalid.copy?.classList.contains('hidden')).toBe(true);
    expect(invalid.status?.textContent).toMatch(/incomplet ou invalide/);

    const malformed = run('?t=%E0%A4%A', '');
    expect(malformed.open?.classList.contains('hidden')).toBe(true);
    expect(malformed.status?.textContent).toMatch(/incomplet ou invalide/);

    const malformedHash = run('', '#t=%E0%A4%A');
    expect(malformedHash.open?.classList.contains('hidden')).toBe(true);
  });

  it('la politique de confidentialité documente les tables de partage', () => {
    const privacy = fs.readFileSync(path.join(ROOT, 'privacy.html'), 'utf8');
    expect(privacy).toContain('<code>shares</code>');
    expect(privacy).toContain('<code>share_imports</code>');
    expect(privacy).toContain('hash SHA-256 du jeton de partage');
    expect(privacy).toContain('soma.share.imports.v1');
    expect(privacy).toContain('soma_purge_shares');
    expect(privacy).toContain('révoque les liens de partage actifs');
    expect(privacy).toContain('partages émis (<code>shares</code>)');
  });

  it('app.config.ts dérive associatedDomains et App Links de EXPO_PUBLIC_SITE_URL (https uniquement)', () => {
    const staticConfig = JSON.parse(fs.readFileSync(path.join(ROOT, 'mobile/app.json'), 'utf8'))
      .expo as Record<string, unknown>;
    const context = { config: staticConfig } as unknown as ConfigContext;
    const previous = process.env.EXPO_PUBLIC_SITE_URL;
    try {
      delete process.env.EXPO_PUBLIC_SITE_URL;
      expect(appConfig(context)).toBe(staticConfig);

      process.env.EXPO_PUBLIC_SITE_URL = 'http://soma.example.fr';
      expect(appConfig(context)).toBe(staticConfig);

      process.env.EXPO_PUBLIC_SITE_URL = 'https://soma.example.fr/app';
      const configured = appConfig(context);
      expect(configured.ios?.associatedDomains).toContain('applinks:soma.example.fr');
      const filters = configured.android?.intentFilters ?? [];
      expect(filters).toHaveLength(1);
      expect(filters[0]).toMatchObject({ action: 'VIEW', autoVerify: true });
      const data = Array.isArray(filters[0]?.data) ? filters[0].data : [filters[0]?.data];
      expect(data).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ scheme: 'https', host: 'soma.example.fr' }),
        ])
      );
      const dataPaths = data.map((entry) => entry?.pathPrefix);
      expect(dataPaths).toEqual(expect.arrayContaining(['/share.html', '/share']));
    } finally {
      if (previous === undefined) delete process.env.EXPO_PUBLIC_SITE_URL;
      else process.env.EXPO_PUBLIC_SITE_URL = previous;
    }
  });
});
