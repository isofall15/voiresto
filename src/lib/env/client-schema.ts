import * as z from 'zod/mini';

/**
 * Schéma des variables PUBLIQUES et utilitaires de validation, seuls éléments chargés par le navigateur
 * (via src/lib/env/client.ts).
 *
 * - Il utilise « zod/mini », la variante allégée de Zod : le navigateur ne télécharge qu'une fraction de
 *   la bibliothèque complète (mesure du 19/11/2026 : voir docs/runbooks/environments.md, section 2).
 * - Il ne cite AUCUN secret : le test de bundle (tests/security/client-bundle.test.ts) échoue si un nom
 *   de secret ou le mot de la clé administrateur se retrouve dans le code livré au navigateur. Les
 *   contrôles qui nomment les secrets (clé secrète dans la variable publique, secrets exposés) vivent dans
 *   schema.ts, côté serveur, avec le schéma complet (Zod classique).
 *
 * Les règles de ce fichier et celles de schema.ts doivent rester identiques pour les variables publiques :
 * src/lib/env/__tests__/schema.test.ts le vérifie.
 */

export const MISSING = 'variable manquante';

// Une variable vide (« NOM= » dans un fichier .env) équivaut à une variable absente.
export const emptyToUndefined = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

export function isHttpUrl(
  value: string,
  protocols: readonly string[] = ['http:', 'https:'],
): boolean {
  try {
    return protocols.includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

/** Variables publiques validées. */
export type ClientEnv = {
  NEXT_PUBLIC_SITE_URL: string;
  NEXT_PUBLIC_SUPABASE_URL: string;
  NEXT_PUBLIC_SUPABASE_ANON_KEY: string;
};

/**
 * Variables publiques, lues par le navigateur. Rien d'autre ne doit porter le préfixe NEXT_PUBLIC_.
 * Le schéma est construit à la demande (aucun appel Zod à l'import du module) : un code qui ne l'appelle
 * jamais, comme le navigateur dans src/lib/env/client.ts, n'embarque pas Zod.
 */
export function buildClientEnvSchema() {
  const text = z.string({
    error: (issue) => (issue.input === undefined ? MISSING : 'texte attendu'),
  });
  const httpUrl = z.pipe(
    z.transform(emptyToUndefined),
    text.check(z.refine((value) => isHttpUrl(value), { error: 'URL http ou https invalide' })),
  );
  // Clé publique Supabase : au moins 20 caractères, sans espace.
  const publicKey = z.pipe(
    z.transform(emptyToUndefined),
    text.check(
      z.minLength(20, { error: 'trop courte (20 caractères au moins)' }),
      z.refine((value) => !/\s/.test(value), { error: 'ne doit contenir aucune espace' }),
    ),
  );
  return z.object({
    NEXT_PUBLIC_SITE_URL: httpUrl,
    NEXT_PUBLIC_SUPABASE_URL: httpUrl,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: publicKey,
  });
}

/** Erreur de configuration : le message liste les variables en cause, sans jamais citer une valeur. */
export class EnvValidationError extends Error {
  readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super(
      [
        `Configuration d'environnement invalide (${issues.length} problème${issues.length > 1 ? 's' : ''}) :`,
        ...issues.map((issue) => ` - ${issue}`),
        'Corrigez les variables (modèle : .env.example ; en local : « npm run db:env »), puis relancez.',
      ].join('\n'),
    );
    this.name = 'EnvValidationError';
    this.issues = issues;
  }
}

/** Problèmes d'une validation Zod (classique ou mini), au format « NOM : message ». */
export function zodIssues(error: {
  issues: readonly { path: readonly PropertyKey[]; message: string }[];
}): string[] {
  return error.issues.map(
    (issue) => `${issue.path.map(String).join('.') || 'environnement'} : ${issue.message}`,
  );
}

/** Valide et retourne les variables publiques. Lance EnvValidationError si l'une manque ou est invalide. */
export function parseClientEnv(env: Readonly<Record<string, string | undefined>>): ClientEnv {
  const result = buildClientEnvSchema().safeParse(env);
  if (!result.success) throw new EnvValidationError(zodIssues(result.error));
  return result.data;
}
