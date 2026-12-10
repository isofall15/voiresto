/**
 * Partie commune des outils de la campagne d'attaque (prompt 29) : variables de .env.local et refus de toute cible qui ne
 * soit pas l'ordinateur lui-même. Aucun de ces outils n'est utilisé par l'application.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const LOCAL_URL = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/;

/** Refuse toute adresse qui n'est pas locale : ces outils créent des comptes et servent de cible à des attaques. */
export function assertLocalUrl(url, name) {
  if (!LOCAL_URL.test(url ?? '')) throw new Error(`${name} ne désigne pas une adresse locale : campagne d’attaque refusée.`);
  return url;
}

export function readEnv(path) {
  const values = {};
  if (!existsSync(path)) return values;
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (match && !line.trimStart().startsWith('#')) values[match[1]] = match[2];
  }
  return values;
}

/** Variables locales du projet, après vérification que la base visée est celle de l'ordinateur. */
export function localEnv() {
  const env = readEnv(join(root, '.env.local'));
  assertLocalUrl(env.NEXT_PUBLIC_SUPABASE_URL, 'NEXT_PUBLIC_SUPABASE_URL');
  if (env.APP_ENV !== 'local') throw new Error('APP_ENV n’est pas « local » : campagne d’attaque refusée.');
  return env;
}

/** Port d'une section de supabase/config.toml. */
export function configPort(section, key) {
  const config = readFileSync(join(root, 'supabase', 'config.toml'), 'utf8');
  const body = config.slice(config.indexOf(`\n[${section}]`) + 1);
  const match = new RegExp(`^${key}\\s*=\\s*(\\d+)`, 'm').exec(body);
  if (!match) throw new Error(`Port « ${key} » de [${section}] introuvable.`);
  return Number(match[1]);
}
