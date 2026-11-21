import { expect, test, type APIResponse } from '@playwright/test';

// En-têtes de sécurité, CSP et protection des routes API, mesurés sur le serveur de production (npm run start).
// Les pages privées (/{langue}/dashboard, /{langue}/admin) n'existent pas encore : leurs en-têtes sont vérifiés sur la
// réponse du proxy (redirection vers la connexion), qui porte la même politique à nonce que porteront les pages.

/** Valeurs d'un en-tête, une par occurrence (un en-tête envoyé deux fois apparaît deux fois). */
function valuesOf(response: APIResponse, name: string): string[] {
  return response
    .headersArray()
    .filter((header) => header.name.toLowerCase() === name)
    .map((header) => header.value);
}

/** Directive d'une politique CSP : « script-src 'self' » → ["'self'"]. */
function directive(policy: string, name: string): string[] | undefined {
  return policy
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name} `))
    ?.split(/\s+/)
    .slice(1);
}

function expectBaseHeaders(response: APIResponse) {
  const headers = response.headers();
  expect(headers['strict-transport-security']).toBe('max-age=31536000; includeSubDomains');
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
  expect(headers['x-frame-options']).toBe('DENY');
  expect(headers['cross-origin-opener-policy']).toBe('same-origin');
  const permissions = headers['permissions-policy'] ?? '';
  expect(permissions).toContain('geolocation=(self)');
  for (const feature of ['camera', 'microphone', 'payment'])
    expect(permissions).toContain(`${feature}=()`);
  expect(headers['x-powered-by']).toBeUndefined();
}

function expectStrictBase(policy: string) {
  expect(directive(policy, 'default-src')).toEqual(["'self'"]);
  expect(directive(policy, 'object-src')).toEqual(["'none'"]);
  expect(directive(policy, 'base-uri')).toEqual(["'self'"]);
  expect(directive(policy, 'form-action')).toEqual(["'self'"]);
  expect(directive(policy, 'frame-ancestors')).toEqual(["'none'"]);
  expect(policy).not.toContain('unsafe-eval');
}

test.describe('pages publiques : en-têtes de sécurité et CSP statique', () => {
  for (const path of ['/fr', '/en', '/ar', '/fr/search', '/fr/page-inexistante']) {
    test(`${path} : tous les en-têtes, une seule CSP, sans nonce (rendu statique conservé)`, async ({
      request,
    }) => {
      const response = await request.get(path);
      expectBaseHeaders(response);

      const policies = valuesOf(response, 'content-security-policy');
      expect(
        policies,
        'une seule politique : deux se cumuleraient et se contrediraient',
      ).toHaveLength(1);
      const policy = policies[0]!;
      expectStrictBase(policy);
      // Sans nonce : la page reste mise en cache. Les scripts en ligne de Next.js sont donc autorisés (compromis documenté
      // dans docs/security.md, section 12), mais jamais ceux d'une autre origine.
      expect(directive(policy, 'script-src')).toEqual(["'self'", "'unsafe-inline'"]);
      expect(policy).not.toContain('nonce-');
      // Une page publique existante n'est pas devenue dynamique : aucun en-tête de cache privé (la page « introuvable »,
      // rendue à la demande, en porte toujours un).
      if (!path.endsWith('inexistante'))
        expect(response.headers()['cache-control'] ?? '').not.toContain('no-store');
    });
  }

  test('la page d’accueil est servie depuis le cache statique (aucun cookie posé, pas de nonce par requête)', async ({
    request,
  }) => {
    const first = await request.get('/fr');
    const second = await request.get('/fr');

    expect(first.headers()['set-cookie']).toBeUndefined();
    expect(valuesOf(first, 'content-security-policy')).toEqual(
      valuesOf(second, 'content-security-policy'),
    );
  });
});

test.describe('espaces privés : CSP à nonce posée par le proxy', () => {
  for (const path of [
    '/fr/dashboard',
    '/en/dashboard/restaurants',
    '/ar/admin',
    '/es/admin/utilisateurs',
  ]) {
    test(`${path} sans session : redirection vers la connexion, avec les en-têtes et la CSP à nonce`, async ({
      request,
    }) => {
      const response = await request.get(path, { maxRedirects: 0 });

      expect(response.status()).toBe(307);
      const locale = path.split('/')[1];
      expect(response.headers().location).toContain(`/${locale}/login?returnTo=`);
      expectBaseHeaders(response);

      const policies = valuesOf(response, 'content-security-policy');
      expect(policies).toHaveLength(1);
      const policy = policies[0]!;
      expectStrictBase(policy);
      expect(directive(policy, 'script-src')).toEqual([
        "'self'",
        expect.stringMatching(/^'nonce-[A-Za-z0-9+/=]{20,}'$/),
        "'strict-dynamic'",
      ]);
      expect(directive(policy, 'script-src')).not.toContain("'unsafe-inline'");
      expect(directive(policy, 'style-src')).not.toContain("'unsafe-inline'");
      expect(response.headers()['cache-control']).toBe('private, no-store');
    });
  }

  test('le nonce est différent à chaque requête', async ({ request }) => {
    const nonces = new Set<string>();
    for (let i = 0; i < 4; i++) {
      const response = await request.get('/fr/dashboard', { maxRedirects: 0 });
      nonces.add(
        /'nonce-([^']+)'/.exec(valuesOf(response, 'content-security-policy')[0] ?? '')?.[1] ?? '',
      );
    }

    expect(nonces.size).toBe(4);
    expect(nonces.has('')).toBe(false);
  });

  test('l’adresse de retour ne contient jamais les paramètres de la requête', async ({
    request,
  }) => {
    const response = await request.get('/fr/dashboard?email=awa@exemple.sn&token=abc', {
      maxRedirects: 0,
    });

    const location = response.headers().location ?? '';
    expect(location).not.toContain('awa');
    expect(location).not.toContain('token');
  });

  test('une langue inconnue ou un segment voisin n’est pas un espace privé', async ({
    request,
  }) => {
    for (const path of ['/xx/dashboard', '/fr/dashboardx', '/fr/administrateur']) {
      const response = await request.get(path, { maxRedirects: 0 });
      expect(response.status(), path).toBe(404);
    }
  });
});

test.describe('routes API : origine, CORS et en-têtes', () => {
  const foreign = { Origin: 'https://evil.example' };

  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'] as const) {
    test(`${method} depuis une origine étrangère : refusé, sans détail technique`, async ({
      request,
    }) => {
      const response = await request.fetch('/api/restaurants', {
        method,
        headers: foreign,
        data: { name: 'x' },
      });

      expect(response.status()).toBe(403);
      const body = await response.json();
      expect(body).toEqual({
        error: { code: 'INVALID_ORIGIN', errorId: expect.stringMatching(/^err_[0-9a-f]{12}$/) },
      });
      expect(response.headers()['cache-control']).toBe('no-store');
      expect(valuesOf(response, 'content-security-policy')).toEqual([
        "default-src 'none'; frame-ancestors 'none'",
      ]);
    });
  }

  test('une requête modifiante de notre propre origine passe le contrôle (la route n’existe pas : 404)', async ({
    request,
    baseURL,
  }) => {
    const response = await request.post('/api/restaurants', {
      headers: { Origin: new URL(baseURL!).origin },
      data: { name: 'x' },
    });

    expect(response.status()).toBe(404);
  });

  test('sans Origin ni Sec-Fetch-Site, une requête modifiante est refusée ; avec same-origin, elle passe', async ({
    request,
  }) => {
    expect((await request.post('/api/restaurants', { data: {} })).status()).toBe(403);
    expect(
      (
        await request.post('/api/restaurants', {
          headers: { 'Sec-Fetch-Site': 'same-origin' },
          data: {},
        })
      ).status(),
    ).toBe(404);
    expect(
      (await request.post('/api/restaurants', { headers: { Origin: 'null' }, data: {} })).status(),
    ).toBe(403);
  });

  test('un Origin étranger ne se rattrape pas par un Sec-Fetch-Site flatteur', async ({
    request,
  }) => {
    const response = await request.post('/api/restaurants', {
      headers: { ...foreign, 'Sec-Fetch-Site': 'same-origin' },
      data: {},
    });

    expect(response.status()).toBe(403);
  });

  test('les webhooks et tâches planifiées (serveur à serveur) ne sont pas soumis au contrôle d’origine', async ({
    request,
  }) => {
    for (const path of ['/api/webhooks/wave', '/api/cron/expiration']) {
      const response = await request.post(path, { headers: foreign, data: {} });
      expect(response.status(), path).toBe(404);
    }
  });

  test('les lectures ne sont pas contrôlées', async ({ request }) => {
    expect((await request.get('/api/restaurants', { headers: foreign })).status()).toBe(404);
  });

  test('une pré-requête CORS venue d’une autre origine est refusée, et aucune réponse n’ouvre le CORS', async ({
    request,
  }) => {
    const preflight = await request.fetch('/api/restaurants', {
      method: 'OPTIONS',
      headers: { ...foreign, 'Access-Control-Request-Method': 'POST' },
    });
    expect(preflight.status()).toBe(403);

    const responses = [
      preflight,
      await request.post('/api/restaurants', { headers: foreign, data: {} }),
      await request.get('/api/restaurants'),
      await request.get('/fr'),
    ];
    for (const response of responses) {
      const cors = response
        .headersArray()
        .filter((header) => header.name.toLowerCase().startsWith('access-control-'));
      expect(cors).toEqual([]);
    }
  });
});
