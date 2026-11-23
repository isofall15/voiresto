import { isIP } from 'node:net';

/**
 * Adresse IP du client, lue UNIQUEMENT dans les en-têtes que la plateforme (Vercel) écrit elle-même.
 *
 * Pourquoi : « X-Forwarded-For » envoyé par le client est librement falsifiable. Sur Vercel, la plateforme écrase
 * « x-forwarded-for » et pose « x-vercel-forwarded-for » avec l'adresse réellement vue en périphérie : ces
 * en-têtes sont fiables, à condition que l'application ne soit joignable QUE par Vercel. Hors Vercel (poste local,
 * serveur de test), aucun en-tête n'est digne de confiance : l'adresse est alors « unknown » et toutes les requêtes
 * partagent la même clé de limitation, ce qui est sans danger en développement.
 *
 * Jamais « x-forwarded-for », « forwarded », « x-client-ip » ni « cf-connecting-ip » : un attaquant pourrait changer
 * d'adresse à chaque requête pour échapper à la limitation de débit, ou usurper celle d'une victime.
 */
export const UNKNOWN_IP = 'unknown';

/** En-têtes d'adresse fournis par Vercel, du plus précis au plus général. */
const VERCEL_IP_HEADERS = ['x-vercel-forwarded-for', 'x-real-ip'] as const;

/** Vrai si le code s'exécute sur Vercel (variable posée par la plateforme, absente du poste local). */
function runsOnVercel(env: Record<string, string | undefined>): boolean {
  return env.VERCEL === '1';
}

/**
 * Tests de parcours (Playwright) uniquement : le serveur lancé par la configuration de test pose E2E_TRUST_IP_HEADER=1
 * et les tests envoient « x-vercel-forwarded-for », comme le ferait Vercel, avec une adresse différente par test. Sans
 * cela, tous les tests partageraient l'adresse « unknown » et épuiseraient les limites par adresse IP (dix
 * inscriptions par heure...). Double verrou : l'environnement doit être « local » ; en préproduction et en
 * production, la variable est sans effet même si elle était posée par erreur.
 */
function trustsTestIpHeader(env: Record<string, string | undefined>): boolean {
  return env.APP_ENV === 'local' && env.E2E_TRUST_IP_HEADER === '1';
}

/**
 * Vrai si les en-têtes ÉCRITS PAR LA PLATEFORME (adresse IP, géolocalisation approximative) sont dignes de confiance : sur Vercel, ou
 * sur le serveur de test local. Ailleurs, ils sont librement falsifiables par le client et ne sont jamais lus.
 */
export function trustsPlatformHeaders(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return runsOnVercel(env) || trustsTestIpHeader(env);
}

export function getClientIp(
  headers: Pick<Headers, 'get'>,
  env: Record<string, string | undefined> = process.env,
): string {
  if (!runsOnVercel(env) && !trustsTestIpHeader(env)) return UNKNOWN_IP;

  for (const name of VERCEL_IP_HEADERS) {
    const value = headers.get(name);
    if (!value) continue;
    // Une liste séparée par des virgules : la première adresse est celle du client.
    const first = value.split(',')[0]?.trim();
    if (first && isIP(first) !== 0) return first;
  }
  return UNKNOWN_IP;
}
