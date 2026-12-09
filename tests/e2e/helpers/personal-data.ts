/**
 * Recherche de données personnelles et de secrets dans un journal (prompt 28). Sans dépendance : utilisée à la fin des
 * parcours (server-log-teardown.ts) et éprouvée par tests/security/server-logs.test.ts.
 *
 * Le résultat ne donne que la NATURE de la donnée et le numéro de ligne, jamais la valeur trouvée : il s'affiche dans la
 * sortie des tests, qui est elle-même un journal.
 */

export type LogFinding = { kind: string; line: number };

const PATTERNS: ReadonlyArray<readonly [string, RegExp]> = [
  ['adresse e-mail', /[\w.%+-]+@[a-z\d-]+(?:\.[a-z\d-]+)*\.[a-z]{2,}/i],
  [
    'numéro de téléphone',
    // Forme internationale (+… ou 00…), ou numéro mobile sénégalais isolé (pays des données d'essai).
    /(?<![\w.:-])(?:\+|00)\d(?:[ .-]?\d){7,14}(?![\w-])|(?<![\w.-])(?:221)?7[05678]\d{7}(?![\w-])/,
  ],
  // Les adresses de la machine elle-même (127.0.0.1, 0.0.0.0) ne désignent personne.
  ['adresse IP', /(?<![\w.])(?!127\.0\.0\.1\b)(?!0\.0\.0\.0\b)(?:\d{1,3}\.){3}\d{1,3}(?![\w.])/],
  [
    'position précise',
    /\b(?:lat|lng|lon|latitude|longitude)["']?\s*[:=]\s*["']?-?\d{1,3}\.\d{3,}|(?<![\w.])-?\d{1,2}\.\d{4,}\s*,\s*-?\d{1,3}\.\d{4,}/i,
  ],
  [
    'jeton ou clé',
    /eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{5,}|\bBearer\s+[\w.~+/-]{12,}|\b(?:sb_secret|sk_live|sk_test|whsec)_[\w-]{8,}/,
  ],
];

/** Lignes d'accueil de « next start » : elles donnent l'adresse de la machine qui sert le site, pas celle d'un visiteur. */
const SERVER_BANNER = /^\s*-\s+(?:Local|Network):/;

export function findPersonalData(log: string, secrets: readonly string[] = []): LogFinding[] {
  const known = secrets.filter((value) => value.length >= 8);
  const findings: LogFinding[] = [];
  log.split(/\r?\n/).forEach((raw, index) => {
    if (SERVER_BANNER.test(raw)) return;
    // L'empreinte d'erreur de Next.js est une suite de chiffres sans signification, à ne pas lire comme un numéro.
    const text = raw.replace(/digest:\s*['"]\d+['"]/g, '');
    const line = index + 1;
    for (const [kind, pattern] of PATTERNS) {
      if (pattern.test(text)) findings.push({ kind, line });
    }
    if (known.some((value) => text.includes(value))) findings.push({ kind: 'secret d’essai', line });
  });
  return findings;
}
