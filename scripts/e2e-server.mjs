#!/usr/bin/env node
/**
 * Serveur de production lancé par Playwright (« npm run test:e2e », voir playwright.config.ts).
 *
 * Il lance « next start » comme le ferait « npm run start », et recopie en plus toute sa sortie (sortie standard et
 * sortie d'erreur) dans un fichier de journal : un test de parcours le relit pour prouver qu'aucune adresse e-mail ni
 * aucun mot de passe n'a été journalisé par le VRAI serveur (tests/e2e/auth-logs.spec.ts).
 *
 *   node scripts/e2e-server.mjs <port>
 *
 * Le fichier est dans node_modules/.cache (ignoré par git), recréé à chaque lancement.
 */
import { spawn } from 'node:child_process';
import { createWriteStream, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SERVER_LOG_PATH = join(root, 'node_modules', '.cache', 'e2e-server.log');

const port = process.argv[2] ?? '3100';
mkdirSync(dirname(SERVER_LOG_PATH), { recursive: true });
const log = createWriteStream(SERVER_LOG_PATH, { flags: 'w' });

const nextBin = join(root, 'node_modules', 'next', 'dist', 'bin', 'next');
const child = spawn(process.execPath, [nextBin, 'start', '--port', port], {
  cwd: root,
  env: process.env,
  stdio: ['ignore', 'pipe', 'pipe'],
});

child.stdout.on('data', (chunk) => {
  process.stdout.write(chunk);
  log.write(chunk);
});
child.stderr.on('data', (chunk) => {
  process.stderr.write(chunk);
  log.write(chunk);
});

const stop = () => child.kill();
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
child.on('exit', (code) => {
  log.end();
  process.exit(code ?? 0);
});
