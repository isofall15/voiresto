#!/usr/bin/env node
/**
 * Prépare l'environnement LOCAL à partir de la pile Supabase locale qui tourne (« npm run db:start ») :
 *
 *   node scripts/write-local-env.mjs               crée .env.local (refuse d'écraser un fichier existant)
 *   node scripts/write-local-env.mjs --force       remplace .env.local (une copie .env.local.bak est conservée)
 *   node scripts/write-local-env.mjs --github-env  intégration continue : ajoute les variables à $GITHUB_ENV
 *
 * Les clés Supabase viennent de « supabase status -o env » (clés de démonstration de la pile locale, valables
 * uniquement en local). Les autres secrets sont générés au hasard ; l'accès Upstash est un espace réservé
 * (aucun service réel en local). .env.local est ignoré par Git : aucune valeur n'est jamais versionnée.
 */
import { randomBytes } from 'node:crypto';
import { appendFileSync, copyFileSync, existsSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { root, runSupabase } from './lib/supabase-cli.mjs';

const secretNames = [
  'NEXT_PUBLIC_SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'UPSTASH_REDIS_REST_TOKEN',
  'CRON_SECRET',
  'SECURITY_HMAC_KEY',
];

/** Variables de l'application déduites de la sortie de « supabase status -o env ». */
export function buildLocalEnv(status, random = () => randomBytes(24).toString('hex')) {
  const missing = ['API_URL', 'ANON_KEY', 'SERVICE_ROLE_KEY'].filter((name) => !status[name]);
  if (missing.length > 0) {
    throw new Error(`« supabase status » ne fournit pas : ${missing.join(', ')}.`);
  }
  return {
    APP_ENV: 'local',
    NEXT_PUBLIC_SITE_URL: 'http://localhost:3000',
    NEXT_PUBLIC_SUPABASE_URL: status.API_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: status.ANON_KEY,
    SUPABASE_SERVICE_ROLE_KEY: status.SERVICE_ROLE_KEY,
    // Espace réservé : aucun service Upstash réel en local (le limiteur de débit aura un repli local).
    UPSTASH_REDIS_REST_URL: 'https://upstash-local-placeholder.invalid',
    UPSTASH_REDIS_REST_TOKEN: random(),
    CRON_SECRET: random(),
    SECURITY_HMAC_KEY: random(),
    // URL des projets Supabase de production, déclarées dans tous les environnements : à renseigner dès que
    // le projet de production existe (docs/runbooks/environments.md).
    PRODUCTION_SUPABASE_URLS: '',
  };
}

/** Contenu d'un fichier .env à partir de variables. */
export function formatEnvFile(variables) {
  const header =
    '# Environnement LOCAL, généré par « npm run db:env ». Ignoré par Git : ne jamais le versionner.\n' +
    '# Les clés Supabase sont celles de la pile locale ; UPSTASH_* est un espace réservé.\n';
  return (
    header +
    Object.entries(variables)
      .map(([name, value]) => `${name}=${value}`)
      .join('\n') +
    '\n'
  );
}

function readStatus() {
  const result = runSupabase(['status', '-o', 'env'], { retries: 2 });
  if (result.status !== 0) {
    throw new Error(
      'Impossible de lire l’état de Supabase local : la pile est-elle démarrée (« npm run db:start ») ?',
    );
  }
  return parseEnv(result.stdout);
}

export function main(argv = process.argv.slice(2)) {
  const variables = buildLocalEnv(readStatus());

  if (argv.includes('--github-env')) {
    const target = process.env.GITHUB_ENV;
    if (!target)
      throw new Error('GITHUB_ENV est absent : cette option est réservée à GitHub Actions.');
    for (const [name, value] of Object.entries(variables)) {
      // Les secrets sont masqués dans les journaux de l'intégration continue.
      if (secretNames.includes(name)) console.log(`::add-mask::${value}`);
      appendFileSync(target, `${name}=${value}\n`);
    }
    console.log('Variables d’environnement locales ajoutées à GITHUB_ENV.');
    return 0;
  }

  const target = join(root, '.env.local');
  if (existsSync(target)) {
    if (!argv.includes('--force')) {
      console.error(
        '.env.local existe déjà : il n’est pas écrasé. Utiliser --force pour le remplacer (une copie est conservée).',
      );
      return 1;
    }
    copyFileSync(target, `${target}.bak`);
  }
  writeFileSync(target, formatEnvFile(variables), { encoding: 'utf8', mode: 0o600 });
  console.log('.env.local écrit (environnement local). Il est ignoré par Git.');
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    process.exit(main());
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
