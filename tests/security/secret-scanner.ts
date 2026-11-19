import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { jwtRole } from '../../src/lib/env/schema';
import { listFiles, root } from './helpers';

/**
 * Détection de secrets dans des fichiers livrés au navigateur (bundle client, ressources publiques).
 * Utilisée par tests/security/client-bundle.test.ts (après le build) et testée sur des extraits plantés
 * par tests/security/secret-scanner.test.ts (pour qu'un scanner devenu aveugle fasse échouer la suite).
 */

/** Noms de variables secrètes : ils ne doivent jamais figurer dans du code livré au navigateur. */
export const SECRET_VARIABLE_NAMES = [
  'SUPABASE_SERVICE_ROLE_KEY',
  'UPSTASH_REDIS_REST_TOKEN',
  'CRON_SECRET',
  'SECURITY_HMAC_KEY',
] as const;

export type Leak = { file: string; reason: string };

// Forme d'un jeton JWT : trois segments base64url, les deux premiers commençant par « eyJ » (« {" »).
const JWT = /eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g;
// Clé secrète du nouveau modèle de clés Supabase : préfixe suivi d'un jeton (le préfixe seul, cité dans la
// documentation d'une bibliothèque, n'est pas une clé).
const SECRET_KEY = /sb_secret_[A-Za-z0-9_-]{16,}/;

/**
 * Cherche dans un contenu : le mot « service_role », les noms de variables secrètes, une clé secrète Supabase
 * (préfixe sb_secret_ ou JWT de rôle service_role) et chaque valeur de secret donnée.
 * Les raisons citent la nature de la trouvaille, jamais la valeur.
 */
export function findSecretsIn(content: string, secretValues: readonly string[] = []): string[] {
  const reasons: string[] = [];

  if (/service_role/i.test(content)) reasons.push('le mot « service_role »');
  for (const name of SECRET_VARIABLE_NAMES) {
    if (content.includes(name)) reasons.push(`le nom de la variable secrète ${name}`);
  }
  if (SECRET_KEY.test(content)) reasons.push('une clé secrète Supabase (sb_secret_…)');
  for (const token of content.match(JWT) ?? []) {
    const role = jwtRole(token);
    if (role !== undefined && role !== 'anon' && role !== 'authenticated') {
      reasons.push(`un jeton JWT de rôle « ${role} »`);
    }
  }
  secretValues.forEach((value, index) => {
    if (value.length >= 8 && content.includes(value)) {
      reasons.push(`la valeur d'un secret serveur (n° ${index + 1})`);
    }
  });

  return [...new Set(reasons)];
}

/** Scanne tous les fichiers d'un dossier (code, HTML, cartes de sources, JSON) et retourne les fuites. */
export function scanDirectory(dir: string, secretValues: readonly string[] = []): Leak[] {
  const leaks: Leak[] = [];
  for (const file of listFiles(dir)) {
    if (!/\.(js|mjs|cjs|css|html|json|map|txt|rsc|xml|webmanifest)$/i.test(file)) continue;
    for (const reason of findSecretsIn(readFileSync(file, 'utf8'), secretValues)) {
      leaks.push({ file: relative(root, file).replaceAll('\\', '/'), reason });
    }
  }
  return leaks;
}
