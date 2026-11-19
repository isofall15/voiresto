#!/usr/bin/env node
/**
 * Garde-fou d'environnement : à appeler AVANT tout script de test (les scripts « npm test », « test:e2e »,
 * « test:db », « test:supabase » et « test:build-output » l'appellent systématiquement).
 *
 *   node scripts/assert-safe-env.mjs test       aucun test ne doit cibler la base de production (défaut)
 *   node scripts/assert-safe-env.mjs runtime    cohérence de l'environnement déclaré (APP_ENV) et des URL
 *
 * Il vérifie, avec les règles de src/lib/env/safety.ts (source unique) :
 *  - que les tests ne ciblent jamais une URL de la liste de production (variable PRODUCTION_SUPABASE_URLS) ;
 *  - que NODE_ENV=production n'utilise jamais une URL locale (hors construction locale, APP_ENV=local) ;
 *  - que local, préproduction et production ne se mélangent pas.
 *
 * Les variables sont lues dans l'environnement du processus, puis dans les fichiers .env du dossier courant
 * (le processus l'emporte), pour voir ce que verront les tests. Aucune valeur n'est jamais affichée : les
 * messages ne citent que des noms de variables. Code de sortie : 0 si tout est sûr, 1 sinon.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { checkEnvironment, formatViolations } from '../src/lib/env/safety.ts';

/** Fichiers .env pris en compte, du plus prioritaire au moins prioritaire (ordre de Next.js, test compris). */
export const ENV_FILES = ['.env.test.local', '.env.local', '.env.test', '.env'];

/**
 * Environnement tel que le verront les tests : fichiers .env du dossier `cwd`, puis variables du processus
 * (qui l'emportent). Ne modifie pas process.env.
 */
export function collectEnvironment(cwd = process.cwd(), base = process.env) {
  const merged = {};
  for (const name of [...ENV_FILES].reverse()) {
    const path = join(cwd, name);
    if (existsSync(path)) Object.assign(merged, parseEnv(readFileSync(path, 'utf8')));
  }
  return { ...merged, ...base };
}

/** Exécute le contrôle ; retourne le code de sortie. */
export function main(argv = process.argv.slice(2), cwd = process.cwd(), base = process.env) {
  const context = argv[0] ?? 'test';
  if (context !== 'test' && context !== 'runtime') {
    console.error('Usage : node scripts/assert-safe-env.mjs [test|runtime]');
    return 2;
  }

  const violations = checkEnvironment(collectEnvironment(cwd, base), context);
  if (violations.length > 0) {
    console.error(
      `Garde-fou d'environnement : ARRÊT (contexte : ${context}).\n${formatViolations(violations)}\n` +
        "Aucun test n'a été lancé. Voir docs/runbooks/environments.md.",
    );
    return 1;
  }

  console.log(`Garde-fou d'environnement : aucune cible de production (contexte : ${context}).`);
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  process.exit(main());
}
