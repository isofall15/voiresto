#!/usr/bin/env node
/**
 * FAUX service de validation Cloudflare Turnstile, pour les tests de parcours uniquement (« npm run test:e2e », voir
 * playwright.config.ts). Le serveur de test de l'application l'appelle à la place de Cloudflare (variable
 * E2E_TURNSTILE_VERIFY_URL, sans effet hors de l'environnement local : src/lib/security/turnstile.ts), si bien que les tests ne
 * dépendent d'aucun réseau.
 *
 *   node tests/e2e/helpers/mock-turnstile.mjs <port>
 *
 * Il imite les clés de test PUBLIÉES par Cloudflare (https://developers.cloudflare.com/turnstile/troubleshooting/testing/) :
 *  - la clé secrète de test « toujours valide » accepte le jeton factice « XXXX.DUMMY.TOKEN.XXXX » (autant de fois qu'on veut) ;
 *  - le jeton « XXXX.SPENT.TOKEN.XXXX » répond « timeout-or-duplicate » (jeton déjà utilisé ou expiré) ;
 *  - tout autre jeton répond « invalid-input-response » ;
 *  - une autre clé secrète répond « invalid-input-secret » (défaut de configuration).
 * `GET /calls` renvoie le nombre de validations reçues (et `POST /reset` le remet à zéro) : un test prouve ainsi que le service
 * n'a pas été appelé tant que le défi n'était pas exigé.
 */
import { createServer } from 'node:http';

const VALID_TOKEN = 'XXXX.DUMMY.TOKEN.XXXX';
const SPENT_TOKEN = 'XXXX.SPENT.TOKEN.XXXX';
const VALID_SECRET = '1x0000000000000000000000000000000AA';
const port = Number(process.argv[2] ?? 3199);
let calls = 0;

function reply(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(body));
}

const server = createServer((request, response) => {
  if (request.method === 'GET' && request.url === '/calls') return reply(response, 200, { calls });
  if (request.method === 'POST' && request.url === '/reset') {
    calls = 0;
    return reply(response, 200, { ok: true });
  }
  if (request.method !== 'POST' || request.url !== '/siteverify') return reply(response, 404, {});

  let raw = '';
  request.on('data', (chunk) => (raw += chunk));
  request.on('end', () => {
    calls += 1;
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return reply(response, 400, { success: false, 'error-codes': ['bad-request'] });
    }
    if (body.secret !== VALID_SECRET) {
      return reply(response, 200, { success: false, 'error-codes': ['invalid-input-secret'] });
    }
    if (body.response === VALID_TOKEN) {
      return reply(response, 200, { success: true, 'error-codes': [], hostname: 'example.com' });
    }
    if (body.response === SPENT_TOKEN) {
      return reply(response, 200, { success: false, 'error-codes': ['timeout-or-duplicate'] });
    }
    return reply(response, 200, { success: false, 'error-codes': ['invalid-input-response'] });
  });
});

server.listen(port, '127.0.0.1', () => console.log(`Faux Turnstile à l'écoute sur ${port}`));
process.on('SIGINT', () => server.close(() => process.exit(0)));
process.on('SIGTERM', () => server.close(() => process.exit(0)));
