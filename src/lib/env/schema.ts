import { z } from 'zod';
import {
  emptyToUndefined,
  EnvValidationError,
  isHttpUrl,
  MISSING,
  parseClientEnv,
  zodIssues,
  type ClientEnv,
} from './client-schema';
import {
  APP_ENVIRONMENTS,
  checkEnvironment,
  formatViolations,
  parseUrlList,
  type EnvSource,
  type SafetyContext,
} from './safety';

/**
 * Schéma COMPLET des variables d'environnement de Nearesto : variables publiques (client-schema.ts, léger,
 * chargé par le navigateur) et variables serveur (secrets, jamais envoyées au navigateur). Ce fichier cite
 * les secrets par leur nom : il ne doit être importé que par le code serveur, par next.config.ts et par les
 * tests, jamais par le navigateur.
 *
 * Les messages d'erreur citent des NOMS de variables et jamais leurs valeurs (CLAUDE.md, section 5).
 * Ce fichier n'importe pas « server-only » : il est chargé aussi par next.config.ts et par les tests.
 */

export { EnvValidationError, parseClientEnv, type ClientEnv };

/** Décode le rôle porté par une clé au format JWT (anon, service_role) ; undefined pour une autre forme de clé. */
export function jwtRole(token: string): string | undefined {
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[1]) return undefined;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='));
    const role = (JSON.parse(json) as { role?: unknown }).role;
    return typeof role === 'string' ? role : undefined;
  } catch {
    return undefined;
  }
}

const isSecretKey = (key: string) =>
  key.startsWith('sb_secret_') || jwtRole(key) === 'service_role';
const isPublicKey = (key: string) => key.startsWith('sb_publishable_') || jwtRole(key) === 'anon';

const text = z.string({
  error: (issue) => (issue.input === undefined ? MISSING : 'texte attendu'),
});

const httpUrl = z.preprocess(
  emptyToUndefined,
  text.refine((value) => isHttpUrl(value), { error: 'URL http ou https invalide' }),
);

/** Clé publique Supabase : au moins 20 caractères, sans espace (mêmes règles que client-schema.ts). */
const publicKeyBase = text
  .min(20, { error: 'trop courte (20 caractères au moins)' })
  .refine((value) => !/\s/.test(value), { error: 'ne doit contenir aucune espace' });

const httpsUrl = z.preprocess(
  emptyToUndefined,
  text.refine((value) => isHttpUrl(value, ['https:']), { error: 'URL https invalide' }),
);

/** Secret ou jeton : au moins `min` caractères, sans espace. */
const secret = (min: number) =>
  z.preprocess(
    emptyToUndefined,
    text
      .min(min, { error: `trop court (${min} caractères au moins)` })
      .refine((value) => !/\s/.test(value), { error: 'ne doit contenir aucune espace' }),
  );

/** Clé secrète Supabase (service_role) : jamais la clé publique. */
const serviceKey = z.preprocess(
  emptyToUndefined,
  text
    .min(20, { error: 'trop courte (20 caractères au moins)' })
    .refine((value) => !/\s/.test(value), { error: 'ne doit contenir aucune espace' })
    .refine((value) => !isPublicKey(value), {
      error: 'ce n’est pas la clé secrète (service_role) : c’est la clé publique',
    }),
);

const productionUrls = z.preprocess(
  emptyToUndefined,
  z
    .string({ error: 'texte attendu' })
    .refine((value) => parseUrlList(value).every((url) => isHttpUrl(url)), {
      error: 'liste d’URL http ou https invalide (séparées par des virgules)',
    })
    .optional(),
);

/** Durée absolue maximale d'une session, en jours (entier de 1 à 365 ; 30 par défaut) : voir docs/security.md, section 8. */
const sessionMaxAgeDays = z.preprocess(
  emptyToUndefined,
  z.coerce
    .number({ error: 'nombre entier de jours attendu' })
    .int({ error: 'nombre entier de jours attendu' })
    .min(1, { error: '1 jour au moins' })
    .max(365, { error: '365 jours au plus' })
    .default(30),
);

/**
 * Variables publiques (mêmes règles que le schéma léger de client-schema.ts, chargé par le navigateur), avec
 * le contrôle côté serveur supplémentaire : la variable publique ne doit jamais contenir une clé SECRÈTE
 * (elle serait publiée dans le navigateur).
 */
export const clientEnvSchema = z.object({
  NEXT_PUBLIC_SITE_URL: httpUrl,
  NEXT_PUBLIC_SUPABASE_URL: httpUrl,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.preprocess(
    emptyToUndefined,
    publicKeyBase.refine((value) => !isSecretKey(value), {
      error: 'cette clé est SECRÈTE : seule la clé publique (anon) est autorisée ici',
    }),
  ),
});

/** Variables secrètes, lues uniquement par le serveur (importées par src/lib/env/server.ts). */
export const serverEnvSchema = z.object({
  APP_ENV: z.preprocess(
    emptyToUndefined,
    z.enum(APP_ENVIRONMENTS, {
      error: (issue) =>
        issue.input === undefined ? MISSING : `valeurs possibles : ${APP_ENVIRONMENTS.join(', ')}`,
    }),
  ),
  SUPABASE_SERVICE_ROLE_KEY: serviceKey,
  UPSTASH_REDIS_REST_URL: httpsUrl,
  UPSTASH_REDIS_REST_TOKEN: secret(20),
  CRON_SECRET: secret(32),
  SECURITY_HMAC_KEY: secret(32),
  /** Durée absolue maximale d'une session, en jours (facultative : 30 par défaut). */
  SESSION_MAX_AGE_DAYS: sessionMaxAgeDays,
  /** URL Supabase de production, déclarées dans tous les environnements : base du garde-fou. */
  PRODUCTION_SUPABASE_URLS: productionUrls,
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

/** Noms de variables qui ressemblent à un secret : interdits avec le préfixe NEXT_PUBLIC_. */
const SECRET_NAME =
  /(SECRET|SERVICE_ROLE|PRIVATE|PASSWORD|PASSWD|TOKEN|HMAC|CRON|CREDENTIAL|API_KEY|ACCESS_KEY)/i;
/** Secrets serveur connus : leur valeur ne doit jamais se retrouver dans une variable publique. */
const SERVER_SECRET_NAMES = [
  'SUPABASE_SERVICE_ROLE_KEY',
  'UPSTASH_REDIS_REST_TOKEN',
  'CRON_SECRET',
  'SECURITY_HMAC_KEY',
] as const;

/**
 * Variables NEXT_PUBLIC_ qui exposeraient un secret : nom évocateur d'un secret, ou valeur identique à
 * celle d'un secret serveur. Une variable NEXT_PUBLIC_ est publiée telle quelle dans le navigateur.
 */
export function findExposedSecrets(env: EnvSource): string[] {
  const secrets = new Set(
    SERVER_SECRET_NAMES.map((name) => env[name]).filter(
      (value): value is string => typeof value === 'string' && value.length >= 8,
    ),
  );
  return Object.entries(env)
    .filter(([name]) => name.startsWith('NEXT_PUBLIC_'))
    .filter(
      ([name, value]) =>
        SECRET_NAME.test(name.slice('NEXT_PUBLIC_'.length)) ||
        (typeof value === 'string' && secrets.has(value)),
    )
    .map(([name]) => name)
    .sort();
}

export type ValidatedEnv = { client: ClientEnv; server: ServerEnv };

/**
 * Valide TOUT l'environnement : variables publiques, variables serveur, secrets exposés par le préfixe
 * NEXT_PUBLIC_ et cohérence des URL entre environnements (voir safety.ts). Toutes les erreurs sont
 * rassemblées pour être corrigées en une seule fois.
 */
export function validateEnvironment(
  env: EnvSource,
  context: SafetyContext = 'runtime',
): ValidatedEnv {
  const issues: string[] = [];

  const client = clientEnvSchema.safeParse(env);
  if (!client.success) issues.push(...zodIssues(client.error));

  const server = serverEnvSchema.safeParse(env);
  if (!server.success) issues.push(...zodIssues(server.error));

  for (const name of findExposedSecrets(env)) {
    issues.push(
      `${name} : un secret ne doit jamais porter le préfixe NEXT_PUBLIC_ (il serait publié dans le navigateur)`,
    );
  }

  const violations = checkEnvironment(env, context);
  if (violations.length > 0) {
    issues.push(
      ...formatViolations(violations)
        .split('\n')
        .map((line) => line.slice(3)),
    );
  }

  if (!client.success || !server.success || issues.length > 0) throw new EnvValidationError(issues);
  return { client: client.data, server: server.data };
}
