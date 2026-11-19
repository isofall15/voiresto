import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { collectEnvironment } from '../../scripts/assert-safe-env.mjs';
import { isLocalUrl } from '../../src/lib/env/safety';
import { root } from '../security/helpers';

/** Valeur d'une clé numérique dans une section de supabase/config.toml (par exemple [db] port). */
export function configPort(section: string, key = 'port'): number {
  const config = readFileSync(join(root, 'supabase', 'config.toml'), 'utf8');
  const start = config.indexOf(`\n[${section}]`);
  if (start === -1) throw new Error(`Section [${section}] absente de supabase/config.toml.`);
  const rest = config.slice(start + 1);
  const next = rest.slice(1).search(/^\[/m);
  const body = next === -1 ? rest : rest.slice(0, next + 1);
  const match = new RegExp(`^${key}\\s*=\\s*(\\d+)`, 'm').exec(body);
  if (!match) throw new Error(`Clé « ${key} » absente de la section [${section}].`);
  return Number(match[1]);
}

export type LocalSupabase = {
  url: string;
  anonKey: string;
  serviceKey: string;
  mailpitUrl: string;
  dbHost: string;
  dbPort: number;
};

/**
 * Coordonnées de la pile Supabase LOCALE, lues dans l'environnement (fichier .env.local créé par
 * « npm run db:env »). Échoue avec un message clair si elles manquent, et refuse toute URL non locale :
 * ces tests créent et suppriment des utilisateurs et ne doivent viser que la base locale.
 */
export function localSupabase(): LocalSupabase {
  const env = collectEnvironment(root);
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !anonKey || !serviceKey) {
    throw new Error(
      'Variables Supabase absentes : démarrer la pile (« npm run db:start ») puis exécuter « npm run db:env ».',
    );
  }
  if (!isLocalUrl(url)) {
    throw new Error('NEXT_PUBLIC_SUPABASE_URL ne désigne pas une adresse locale : tests refusés.');
  }

  const host = new URL(url).hostname;
  return {
    url,
    anonKey,
    serviceKey,
    mailpitUrl: `http://${host}:${configPort('local_smtp')}`,
    dbHost: host,
    dbPort: configPort('db'),
  };
}
