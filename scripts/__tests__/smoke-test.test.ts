import { describe, expect, it } from 'vitest';
import { main, runSmokeTest } from '../smoke-test.mjs';

// Test de fumée post-déploiement (phase 30). Aucun réseau : le site est simulé par une fonction « fetch ». Les faux
// secrets sont ASSEMBLÉS à l'exécution : ce fichier ne contient aucun motif complet, donc il ne se signale pas
// lui-même quand « npm run scan:secrets » analyse le dépôt.
const BASE = 'https://staging.exemple.test';
const base64url = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
const fakeJwt = (role: string) => [base64url({ alg: 'HS256', typ: 'JWT' }), base64url({ role, iss: 'supabase' }), 'c'.repeat(20)].join('.');
const fakeSecretKey = () => `sb_secret_${'x'.repeat(20)}`;
const fakeLiveKey = () => `sk_live_${'y'.repeat(20)}`;

type Route = { status?: number; headers?: Record<string, string>; cookies?: string[]; body?: string };

const SECURE_HEADERS: Record<string, string> = {
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'content-security-policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'geolocation=(self), camera=(), microphone=()',
};
const html = (body = '', lang = 'fr') =>
  `<html lang="${lang}"><head><script src="/_next/static/chunks/main.js"></script><script src="https://evil.exemple.test/x.js"></script></head><body>${body}</body></html>`;
const page = (extra: Route = {}): Route => ({
  status: 200,
  body: html(),
  ...extra,
  headers: { 'content-type': 'text/html', ...SECURE_HEADERS, ...extra.headers },
});

function defaultRoutes(): Record<string, Route> {
  return {
    '/fr': page(),
    '/en': page({ body: html('', 'en') }),
    '/fr/search': page(),
    '/fr/login': page(),
    '/api/geography/countries?locale=fr': { status: 200, headers: { 'content-type': 'application/json' }, body: '[]' },
    '/sitemap/0.xml': { status: 200, headers: { 'content-type': 'application/xml' }, body: '<urlset/>' },
    '/robots.txt': { status: 200, headers: { 'content-type': 'text/plain' }, body: 'User-Agent: *\nSitemap: https://staging.exemple.test/sitemap/0.xml' },
    '/fr/dashboard': { status: 307, headers: { location: '/fr/login?returnTo=%2Ffr%2Fdashboard' } },
    '/api/cron/expire-subscriptions': { status: 401, headers: { 'content-type': 'application/json' }, body: '{}' },
    '/fr/design-system': { status: 404, headers: { 'content-type': 'text/html' }, body: '<h1>404</h1>' },
    '/fr/page-inexistante-smoke': { status: 404, headers: { 'content-type': 'text/html' }, body: '<h1>404</h1>' },
    '/_next/static/chunks/main.js': { status: 200, headers: { 'content-type': 'application/javascript' }, body: 'console.log("ok")' },
    '/_next/static/chunks/main.js.map': { status: 404, body: '' },
  };
}

/** Site simulé : les routes par défaut, remplacées route par route. Enregistre chaque appel. */
function fakeSite(overrides: Record<string, Route> = {}, httpRedirect = true) {
  const routes = { ...defaultRoutes(), ...overrides };
  const calls: { url: string; headers: Headers }[] = [];
  const fetchImpl = async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    calls.push({ url: url.href, headers: new Headers(init?.headers) });
    // Sonde « HTTP » du site testé : sans redirection, le site répond en clair (faille de configuration simulée).
    if (url.protocol === 'http:' && url.hostname === new URL(BASE).hostname) {
      return httpRedirect
        ? new Response(null, { status: 308, headers: { location: `https://${url.host}${url.pathname}` } })
        : new Response('<html lang="fr"></html>', { status: 200, headers: { 'content-type': 'text/html' } });
    }
    const route = routes[`${url.pathname}${url.search}`];
    if (!route) return new Response('introuvable', { status: 404 });
    const headers = new Headers(route.headers);
    for (const cookie of route.cookies ?? []) headers.append('set-cookie', cookie);
    return new Response(route.body ?? null, { status: route.status ?? 200, headers });
  };
  return { fetchImpl, calls };
}

const run = (site: ReturnType<typeof fakeSite>, options: Record<string, unknown> = {}) =>
  runSmokeTest({ baseUrl: BASE, fetchImpl: site.fetchImpl, ...options });
const failed = (report: Awaited<ReturnType<typeof run>>) => report.results.filter((result) => !result.ok).map((result) => result.name);

describe('test de fumée : un site sain', () => {
  it('réussit toutes les vérifications', async () => {
    const report = await run(fakeSite());

    expect(failed(report)).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.results.length).toBeGreaterThanOrEqual(12);
  });

  it('ne suit jamais un script d’un autre site et n’envoie que des requêtes en lecture', async () => {
    const site = fakeSite();
    await run(site);

    expect(site.calls.some((call) => call.url.includes('evil.exemple.test'))).toBe(false);
  });

  it('un site local (http) n’exige ni HSTS ni redirection vers HTTPS', async () => {
    const site = fakeSite({ '/fr': page({ headers: { 'strict-transport-security': '' } }) }, false);
    const report = await runSmokeTest({ baseUrl: 'http://127.0.0.1:3000', fetchImpl: site.fetchImpl });

    expect(failed(report)).toEqual([]);
  });
});

describe('test de fumée : ce qui doit échouer', () => {
  it('une page d’accueil qui ne répond pas 200', async () => {
    const report = await run(fakeSite({ '/fr': { status: 500, body: 'Error: boom\n    at handler (/var/task/server.js:1:1)' } }));

    expect(report.ok).toBe(false);
    expect(failed(report).join(' ')).toMatch(/Accueil/);
  });

  it('un site qui ne force pas HTTPS (HTTP répond 200)', async () => {
    const report = await run(fakeSite({}, false));

    expect(failed(report).join(' ')).toMatch(/HTTPS/);
  });

  it('un en-tête Strict-Transport-Security absent, trop court, ou sans les sous-domaines', async () => {
    for (const value of ['', 'max-age=300', 'max-age=31536000']) {
      const report = await run(fakeSite({ '/fr': page({ headers: { 'strict-transport-security': value } }) }));
      expect(failed(report).join(' '), value).toMatch(/En-têtes/);
    }
  });

  it('une politique de contenu avec « unsafe-eval », ou sans « default-src »', async () => {
    for (const csp of ["default-src 'self'; script-src 'unsafe-eval'", "script-src 'self'"]) {
      const report = await run(fakeSite({ '/fr': page({ headers: { 'content-security-policy': csp } }) }));
      expect(failed(report).join(' '), csp).toMatch(/En-têtes/);
    }
  });

  it('un en-tête qui révèle la technologie (X-Powered-By)', async () => {
    const report = await run(fakeSite({ '/fr': page({ headers: { 'x-powered-by': 'Next.js' } }) }));

    expect(failed(report).join(' ')).toMatch(/En-têtes/);
  });

  it('un témoin sans l’attribut Secure', async () => {
    const report = await run(fakeSite({ '/fr': page({ cookies: ['visite=1; Path=/'] }) }));

    expect(failed(report).join(' ')).toMatch(/En-têtes/);
    const ok = await run(fakeSite({ '/fr': page({ cookies: ['visite=1; Path=/; Secure; HttpOnly'] }) }));
    expect(failed(ok)).toEqual([]);
  });

  it('un espace privé accessible sans connexion', async () => {
    const report = await run(fakeSite({ '/fr/dashboard': { status: 200, body: '<h1>Tableau de bord</h1>' } }));

    expect(failed(report).join(' ')).toMatch(/dashboard/);
  });

  it('une tâche planifiée qui répond sans secret, ou qui n’est pas déployée (404)', async () => {
    for (const status of [200, 404, 500]) {
      const report = await run(fakeSite({ '/api/cron/expire-subscriptions': { status } }));
      expect(failed(report).join(' '), String(status)).toMatch(/planifiée/);
    }
  });

  it('la page interne du système de design exposée', async () => {
    const report = await run(fakeSite({ '/fr/design-system': page() }));

    expect(failed(report).join(' ')).toMatch(/design-system/);
  });

  it('une page inconnue qui laisse voir une trace d’erreur', async () => {
    const report = await run(
      fakeSite({ '/fr/page-inexistante-smoke': { status: 404, body: 'Error: x\n    at render (/var/task/node_modules/next/dist/server.js:1:1)' } }),
    );

    expect(failed(report).join(' ')).toMatch(/inconnue/);
  });

  it('une erreur réseau devient un échec lisible, jamais un plantage', async () => {
    const report = await runSmokeTest({
      baseUrl: BASE,
      fetchImpl: async () => {
        throw new TypeError('fetch failed');
      },
    });

    expect(report.ok).toBe(false);
    expect(report.results.every((result) => !result.ok)).toBe(true);
  });
});

describe('test de fumée : secrets dans le code envoyé au navigateur', () => {
  const chunk = (content: string): Record<string, Route> => ({
    '/_next/static/chunks/main.js': { status: 200, headers: { 'content-type': 'application/javascript' }, body: content },
  });

  it('refuse un jeton de rôle « service_role », sans jamais afficher sa valeur', async () => {
    const token = fakeJwt('service_role');
    const report = await run(fakeSite(chunk(`var k="${token}";`)));

    expect(failed(report).join(' ')).toMatch(/secret/);
    expect(JSON.stringify(report)).not.toContain(token);
    expect(JSON.stringify(report)).not.toContain(token.split('.')[1]!);
  });

  it('accepte la clé publique de rôle « anon » (publique par conception)', async () => {
    const report = await run(fakeSite(chunk(`var k="${fakeJwt('anon')}";`)));

    expect(failed(report)).toEqual([]);
  });

  it.each([
    ['une clé secrète Supabase', fakeSecretKey()],
    ['une clé Stripe de production', fakeLiveKey()],
    ['une clé privée', `-----BEGIN ${'RSA PRIVATE'} KEY-----`],
  ])('refuse %s', async (_label, secret) => {
    const report = await run(fakeSite(chunk(`var k="${secret}";`)));

    expect(failed(report).join(' ')).toMatch(/secret/);
    expect(JSON.stringify(report)).not.toContain(secret);
  });

  it('refuse un secret placé dans la page elle-même', async () => {
    const report = await run(fakeSite({ '/fr': page({ body: html(`<p>${fakeSecretKey()}</p>`) }) }));

    expect(failed(report).join(' ')).toMatch(/secret/);
  });

  it('refuse une carte de débogage (.map) servie au public', async () => {
    const report = await run(fakeSite({ '/_next/static/chunks/main.js.map': { status: 200, body: '{"version":3}' } }));

    expect(failed(report).join(' ')).toMatch(/débogage/);
  });

  it('séparation des environnements : refuse l’adresse d’un projet de production dans une autre cible', async () => {
    const site = fakeSite(chunk('var u="https://projet-prod.exemple.test/rest/v1";'));

    expect(failed(await run(site, { forbiddenHosts: ['projet-prod.exemple.test'] })).join(' ')).toMatch(/production/);
    expect(failed(await run(fakeSite(), { forbiddenHosts: ['projet-prod.exemple.test'] }))).toEqual([]);
  });
});

describe('test de fumée : jeton de contournement de la protection Vercel', () => {
  it('l’envoie en en-tête, seulement au site visé, et ne l’affiche jamais', async () => {
    const token = `jeton-${'q'.repeat(20)}`;
    const site = fakeSite();
    const report = await run(site, { bypassToken: token });

    for (const call of site.calls) {
      const sent = call.headers.get('x-vercel-protection-bypass');
      if (new URL(call.url).origin === BASE) expect(sent).toBe(token);
      else expect(sent).toBeNull();
    }
    expect(JSON.stringify(report)).not.toContain(token);
  });
});

describe('main : ligne de commande', () => {
  const capture = () => {
    const lines: string[] = [];
    return { lines, log: (line: string) => lines.push(line) };
  };

  it('exige une adresse http(s) valide (code 2)', async () => {
    for (const argv of [[], ['pas-une-adresse'], ['ftp://exemple.test']]) {
      const out = capture();
      expect(await main(argv, { log: out.log, env: {} }), argv.join(' ')).toBe(2);
    }
  });

  it('retourne 0 si tout passe et 1 sinon, avec un rapport lisible', async () => {
    const good = capture();
    expect(await main([BASE], { log: good.log, env: {}, fetchImpl: fakeSite().fetchImpl })).toBe(0);
    expect(good.lines.join('\n')).toMatch(/✓/);

    const bad = capture();
    const site = fakeSite({ '/api/cron/expire-subscriptions': { status: 200 } });
    expect(await main([BASE], { log: bad.log, env: {}, fetchImpl: site.fetchImpl })).toBe(1);
    expect(bad.lines.join('\n')).toMatch(/✗/);
  });

  it('lit le jeton de contournement dans l’environnement (jamais dans la ligne de commande)', async () => {
    const token = `jeton-${'r'.repeat(20)}`;
    const site = fakeSite();
    const out = capture();
    await main([BASE], { log: out.log, env: { VERCEL_AUTOMATION_BYPASS_SECRET: token }, fetchImpl: site.fetchImpl });

    expect(site.calls.some((call) => call.headers.get('x-vercel-protection-bypass') === token)).toBe(true);
    expect(out.lines.join('\n')).not.toContain(token);
  });

  it('--production-host interdit cette adresse dans le code du site testé', async () => {
    const site = fakeSite({
      '/_next/static/chunks/main.js': { status: 200, body: 'var u="https://projet-prod.exemple.test";' },
    });
    const out = capture();

    expect(await main([BASE, '--production-host', 'projet-prod.exemple.test'], { log: out.log, env: {}, fetchImpl: site.fetchImpl })).toBe(1);
  });
});
