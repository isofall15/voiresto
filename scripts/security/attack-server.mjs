#!/usr/bin/env node
/**
 * Application cible de la campagne d'attaque (prompt 29) : la version construite (« npm run build »), sur l'ordinateur,
 * reliée à la pile Supabase locale. Différences avec le serveur des parcours : aucun en-tête d'adresse IP n'est cru (les
 * limites de débit s'appliquent comme face à un vrai attaquant), secrets tirés au hasard à chaque lancement (les agents ne
 * peuvent pas les connaître), prestataire de paiement simulé, et AUCUNE clé de service tiers (paiement, cache, courrier).
 *
 *   node scripts/security/attack-server.mjs <port> <fichier journal> [--turnstile]
 */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createWriteStream, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { configPort, localEnv, root } from './attack-common.mjs';

const [port, logPath, ...options] = process.argv.slice(2);
if (!/^320[01]$/.test(port ?? '') || !logPath) {
  throw new Error('Usage : node scripts/security/attack-server.mjs <3200|3201> <fichier journal> [--turnstile]');
}
localEnv();

const TURNSTILE_PORT = 3199;
const secret = () => `essai-${randomBytes(24).toString('hex')}`;
const env = {
  ...process.env,
  APP_ENV: 'local',
  E2E_TRUST_IP_HEADER: '',
  ADMIN_MFA_DISABLED: 'false',
  SECURITY_HMAC_KEY: secret(),
  CRON_SECRET: secret(),
  PAYMENT_PROVIDERS: 'mock',
  PAYMENT_MOCK_WEBHOOK_SECRET: secret(),
  SAASPAY_API_KEY: '',
  SAASPAY_WEBHOOK_SECRET: '',
  SAASPAY_ENVIRONMENT: '',
  UPSTASH_REDIS_REST_URL: 'https://cache.invalid.example',
  UPSTASH_REDIS_REST_TOKEN: secret(),
  // Clés d'essai PUBLIÉES par Cloudflare et faux service local à la place du vrai.
  TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
  TURNSTILE_SECRET_KEY: '1x0000000000000000000000000000000AA',
  E2E_TURNSTILE_VERIFY_URL: `http://127.0.0.1:${TURNSTILE_PORT}/siteverify`,
  SMTP_HOST: '127.0.0.1',
  SMTP_PORT: String(configPort('local_smtp', 'smtp_port')),
  SMTP_SECURE: '',
  SMTP_USER: '',
  SMTP_PASSWORD: '',
  SMTP_FROM: 'notifications@nearesto.test',
};

mkdirSync(dirname(logPath), { recursive: true });
const log = createWriteStream(logPath, { flags: 'w' });
const children = [];

if (options.includes('--turnstile')) {
  children.push(
    spawn(process.execPath, [join(root, 'tests', 'e2e', 'helpers', 'mock-turnstile.mjs'), String(TURNSTILE_PORT)], {
      cwd: root,
      stdio: 'inherit',
    }),
  );
}

const next = spawn(process.execPath, [join(root, 'node_modules', 'next', 'dist', 'bin', 'next'), 'start', '--port', port], {
  cwd: root,
  env,
  stdio: ['ignore', 'pipe', 'pipe'],
});
children.push(next);
for (const stream of [next.stdout, next.stderr]) {
  stream.on('data', (chunk) => {
    process.stdout.write(chunk);
    log.write(chunk);
  });
}

const stop = () => {
  for (const child of children) child.kill();
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
next.on('exit', (code) => {
  stop();
  log.end();
  process.exit(code ?? 0);
});
