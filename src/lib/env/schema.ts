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
 * Délai minimal entre deux demandes de code de réinitialisation pour une même adresse e-mail, en secondes (entier de 1 à
 * 3600 ; 60 par défaut) : voir docs/security.md, section 6.3. Les tests de parcours le réduisent pour ne pas attendre une
 * minute entre deux demandes.
 */
const passwordResetMinInterval = z.preprocess(
  emptyToUndefined,
  z.coerce
    .number({ error: 'nombre entier de secondes attendu' })
    .int({ error: 'nombre entier de secondes attendu' })
    .min(1, { error: '1 seconde au moins' })
    .max(3600, { error: '3600 secondes au plus' })
    .default(60),
);

/** Clé Cloudflare Turnstile (facultative, mais les deux vont ensemble) : au moins 10 caractères, sans espace. */
const optionalTurnstileKey = z.preprocess(
  emptyToUndefined,
  text
    .min(10, { error: 'trop courte (10 caractères au moins)' })
    .refine((value) => !/\s/.test(value), { error: 'ne doit contenir aucune espace' })
    .optional(),
);

/**
 * Prestataires de paiement connus (docs/payments.md, section 11). « mock » est le prestataire SIMULÉ : interdit en production.
 * « saaspay » est SasPay (saspay.me) : clé d'API, secret de webhook et environnement exigés (voir `validateEnvironment`).
 */
export const PAYMENT_PROVIDER_CODES = ['mock', 'saaspay'] as const;

/** Environnement de SasPay : « sandbox » (bac à sable, clé `sk_test_…`) ou « production » (vrais paiements, clé `sk_live_…`). */
export const SAASPAY_ENVIRONMENTS = ['sandbox', 'production'] as const;

/** Découpe une liste de codes déclarée en variable (séparateurs : virgule, point-virgule, espace). */
export function parseCodeList(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(/[\s,;]+/)
    .map((item) => item.trim().toLowerCase())
    .filter((item) => item !== '');
}

/** Liste des prestataires de paiement activés (facultative : vide = aucun paiement possible). */
const paymentProviders = z.preprocess(
  emptyToUndefined,
  z
    .string({ error: 'texte attendu' })
    .refine(
      (value) =>
        parseCodeList(value).every((code) =>
          (PAYMENT_PROVIDER_CODES as readonly string[]).includes(code),
        ),
      { error: `prestataire inconnu (valeurs possibles : ${PAYMENT_PROVIDER_CODES.join(', ')})` },
    )
    .optional(),
);

/** Secret facultatif d'au moins 32 caractères, sans espace (exigé seulement si le prestataire correspondant est activé). */
const paymentSecret = z.preprocess(
  emptyToUndefined,
  text
    .min(32, { error: 'trop court (32 caractères au moins)' })
    .refine((value) => !/\s/.test(value), { error: 'ne doit contenir aucune espace' })
    .optional(),
);

/** Clé d'API facultative d'au moins 20 caractères, sans espace (exigée seulement si le prestataire correspondant est activé). */
const optionalApiKey = z.preprocess(
  emptyToUndefined,
  text
    .min(20, { error: 'trop courte (20 caractères au moins)' })
    .refine((value) => !/\s/.test(value), { error: 'ne doit contenir aucune espace' })
    .optional(),
);

/** Environnement de SasPay : « sandbox » par défaut, pour qu'un oubli ne puisse jamais toucher de l'argent réel. */
const saaspayEnvironment = z.preprocess(
  emptyToUndefined,
  z
    .enum(SAASPAY_ENVIRONMENTS, {
      error: `valeurs possibles : ${SAASPAY_ENVIRONMENTS.join(', ')}`,
    })
    .default('sandbox'),
);

/** Nom d'hôte du serveur SMTP : lettres, chiffres, points et tirets (jamais d'adresse avec schéma ni de chemin). */
const smtpHost = z.preprocess(
  emptyToUndefined,
  text
    .max(253, { error: 'trop long (253 caractères au plus)' })
    .regex(/^[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?$/, {
      error: 'nom d’hôte invalide (par exemple smtp.exemple.com, sans « smtp:// » ni chemin)',
    })
    .optional(),
);

const smtpPort = z.preprocess(
  emptyToUndefined,
  z.coerce
    .number({ error: 'numéro de port attendu' })
    .int({ error: 'numéro de port attendu' })
    .min(1, { error: 'port invalide (1 à 65535)' })
    .max(65535, { error: 'port invalide (1 à 65535)' })
    .optional(),
);

/** « true » : TLS dès la connexion (port 465) ; « false » : connexion puis STARTTLS. Absente : « true » si le port est 465. */
const smtpSecure = z.preprocess(
  emptyToUndefined,
  z.enum(['true', 'false'], { error: 'valeurs possibles : true, false' }).optional(),
);

const smtpUser = z.preprocess(
  emptyToUndefined,
  text
    .max(254, { error: 'trop long (254 caractères au plus)' })
    .refine((value) => !/[\u0000-\u001f\u007f]/.test(value), {
      error: 'caractère de contrôle interdit',
    })
    .optional(),
);

/** Mot de passe SMTP : peut contenir des espaces (mots de passe d'application), jamais de caractère de contrôle. */
const smtpPassword = z.preprocess(
  emptyToUndefined,
  text
    .max(256, { error: 'trop long (256 caractères au plus)' })
    .refine((value) => !/[\u0000-\u001f\u007f]/.test(value), {
      error: 'caractère de contrôle interdit',
    })
    .optional(),
);

/** Adresse d'expéditeur des e-mails de notification (adresse seule : le nom affiché est fixé par le code). */
const smtpFrom = z.preprocess(
  emptyToUndefined,
  text
    .max(254, { error: 'trop longue (254 caractères au plus)' })
    .regex(/^[^@\s<>"',;]+@[^@\s<>"',;]+\.[^@\s<>"',;]+$/, { error: 'adresse e-mail invalide' })
    .optional(),
);

/**
 * Destinataires des alertes d'exploitation (phase 31, docs/runbooks/supervision.md) : une à trois adresses séparées par des virgules.
 * Facultative : sans elle, aucune alerte n'est envoyée (les erreurs restent dans les journaux). Ce n'est pas un secret, mais une
 * adresse personnelle : elle n'apparaît jamais dans un journal ni dans un message d'erreur.
 */
const ALERT_ADDRESS = /^[^@\s<>"',;]+@[^@\s<>"',;]+\.[^@\s<>"',;]+$/;
const alertRecipients = z.preprocess(
  emptyToUndefined,
  text
    .max(400, { error: 'trop longue (400 caractères au plus)' })
    .refine(
      (value) => {
        const list = value.split(',').map((item) => item.trim());
        return list.length <= 3 && list.every((address) => address.length <= 254 && ALERT_ADDRESS.test(address));
      },
      { error: 'une à trois adresses e-mail valides, séparées par des virgules' },
    )
    .optional(),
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
  /** Dispense de double authentification pour les administrateurs : « true » n'est accepté que si APP_ENV=local. */
  ADMIN_MFA_DISABLED: z.preprocess(
    emptyToUndefined,
    z.enum(['true', 'false'], { error: 'valeurs possibles : true, false' }).optional(),
  ),
  /** Durée absolue maximale d'une session, en jours (facultative : 30 par défaut). */
  SESSION_MAX_AGE_DAYS: sessionMaxAgeDays,
  /** Délai minimal entre deux demandes de réinitialisation du mot de passe (facultative : 60 secondes par défaut). */
  PASSWORD_RESET_MIN_INTERVAL_SECONDS: passwordResetMinInterval,
  /**
   * Cloudflare Turnstile (défi après des demandes répétées de réinitialisation) : clé du widget (publique, mais transmise
   * par le serveur au moment du défi, jamais publiée dans le code envoyé à tous) et clé SECRÈTE de validation. Facultatives,
   * mais l'une ne va pas sans l'autre ; sans elles, aucun défi n'est proposé (les limites de débit s'appliquent toujours).
   */
  TURNSTILE_SITE_KEY: optionalTurnstileKey,
  TURNSTILE_SECRET_KEY: optionalTurnstileKey,
  /** URL Supabase de production, déclarées dans tous les environnements : base du garde-fou. */
  PRODUCTION_SUPABASE_URLS: productionUrls,
  /**
   * Prestataires de paiement activés (liste séparée par des virgules ; facultative : vide = aucun paiement possible). Valeur
   * connue : « mock » (prestataire simulé, refusé si APP_ENV=production).
   */
  PAYMENT_PROVIDERS: paymentProviders,
  /** Secret partagé du prestataire simulé : exigé si « mock » est activé. SERVEUR UNIQUEMENT. */
  PAYMENT_MOCK_WEBHOOK_SECRET: paymentSecret,
  /** SasPay : clé d'API (`sk_test_…` ou `sk_live_…`), exigée si « saaspay » est activé. SERVEUR UNIQUEMENT. */
  SAASPAY_API_KEY: optionalApiKey,
  /** SasPay : secret de signature des webhooks (affiché une seule fois à la création du webhook), exigé si « saaspay » est activé. */
  SAASPAY_WEBHOOK_SECRET: paymentSecret,
  /** SasPay : « sandbox » (défaut) ou « production ». La clé doit correspondre ; « production » exige APP_ENV=production. */
  SAASPAY_ENVIRONMENT: saaspayEnvironment,
  /**
   * Envoi des e-mails de notification par SMTP (phase 19, docs/runbooks/cron.md). Facultatives : sans elles, aucun e-mail ne part
   * (les notifications dans l'application fonctionnent toujours). SMTP_HOST, SMTP_PORT et SMTP_FROM vont ensemble ; SMTP_USER et
   * SMTP_PASSWORD aussi (un serveur local de test n'en demande pas). SERVEUR UNIQUEMENT.
   */
  SMTP_HOST: smtpHost,
  SMTP_PORT: smtpPort,
  SMTP_SECURE: smtpSecure,
  SMTP_USER: smtpUser,
  SMTP_PASSWORD: smtpPassword,
  SMTP_FROM: smtpFrom,
  /** Destinataires des alertes d'exploitation (facultative, phase 31). Exige le SMTP ci-dessus. SERVEUR UNIQUEMENT. */
  ALERT_EMAIL_TO: alertRecipients,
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
  'TURNSTILE_SECRET_KEY',
  'PAYMENT_MOCK_WEBHOOK_SECRET',
  'SAASPAY_API_KEY',
  'SAASPAY_WEBHOOK_SECRET',
  'SMTP_PASSWORD',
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
  // Les deux clés Turnstile vont ensemble : une seule ne permettrait ni d'afficher le défi ni de le valider.
  if (
    server.success &&
    (server.data.TURNSTILE_SITE_KEY === undefined) !==
      (server.data.TURNSTILE_SECRET_KEY === undefined)
  ) {
    issues.push(
      'TURNSTILE_SITE_KEY et TURNSTILE_SECRET_KEY : à renseigner ensemble (ou aucune des deux)',
    );
  }

  // HTTPS obligatoire dès que l'application n'est plus sur un poste local (phase 30) : l'adresse du site (liens, retours de
  // connexion, e-mails) et celle de Supabase ne peuvent pas être en clair en préproduction ni en production.
  if (client.success && server.success && server.data.APP_ENV !== 'local') {
    for (const name of ['NEXT_PUBLIC_SITE_URL', 'NEXT_PUBLIC_SUPABASE_URL'] as const) {
      if (new URL(client.data[name]).protocol !== 'https:') {
        issues.push(`${name} : HTTPS obligatoire en préproduction et en production`);
      }
    }
  }

  // La double authentification des administrateurs ne se désactive jamais hors d'un poste de développement ou de test.
  if (
    server.success &&
    server.data.ADMIN_MFA_DISABLED === 'true' &&
    server.data.APP_ENV !== 'local'
  ) {
    issues.push('ADMIN_MFA_DISABLED : « true » n’est permis qu’avec APP_ENV=local');
  }

  // Le prestataire simulé n'existe jamais en production et ne fonctionne pas sans son secret (docs/payments.md, section 11).
  if (server.success && parseCodeList(server.data.PAYMENT_PROVIDERS).includes('mock')) {
    if (server.data.APP_ENV === 'production') {
      issues.push('PAYMENT_PROVIDERS : le prestataire simulé « mock » est interdit en production');
    }
    if (server.data.PAYMENT_MOCK_WEBHOOK_SECRET === undefined) {
      issues.push(
        'PAYMENT_MOCK_WEBHOOK_SECRET : obligatoire quand PAYMENT_PROVIDERS contient « mock »',
      );
    }
  }

  // SasPay : trois variables ensemble, une clé qui correspond à l'environnement, et jamais de bac à sable (ni d'argent réel hors
  // production) : un site de production qui accepterait des paiements simulés activerait des abonnements gratuits.
  if (server.success && parseCodeList(server.data.PAYMENT_PROVIDERS).includes('saaspay')) {
    const { SAASPAY_API_KEY, SAASPAY_WEBHOOK_SECRET, SAASPAY_ENVIRONMENT, APP_ENV } = server.data;
    if (SAASPAY_API_KEY === undefined) {
      issues.push('SAASPAY_API_KEY : obligatoire quand PAYMENT_PROVIDERS contient « saaspay »');
    }
    if (SAASPAY_WEBHOOK_SECRET === undefined) {
      issues.push(
        'SAASPAY_WEBHOOK_SECRET : obligatoire quand PAYMENT_PROVIDERS contient « saaspay »',
      );
    }
    if (SAASPAY_API_KEY !== undefined) {
      const expectedPrefix = SAASPAY_ENVIRONMENT === 'production' ? 'sk_live_' : 'sk_test_';
      if (!SAASPAY_API_KEY.startsWith(expectedPrefix)) {
        issues.push(
          `SAASPAY_API_KEY : doit commencer par « ${expectedPrefix} » quand SAASPAY_ENVIRONMENT vaut « ${SAASPAY_ENVIRONMENT} »`,
        );
      }
      if (SAASPAY_API_KEY === SAASPAY_WEBHOOK_SECRET) {
        issues.push('SAASPAY_WEBHOOK_SECRET : ne doit pas être identique à SAASPAY_API_KEY');
      }
    }
    if (SAASPAY_ENVIRONMENT === 'production' && APP_ENV !== 'production') {
      issues.push(
        'SAASPAY_ENVIRONMENT : « production » (argent réel) n’est permis que si APP_ENV=production',
      );
    }
    if (SAASPAY_ENVIRONMENT === 'sandbox' && APP_ENV === 'production') {
      issues.push(
        'SAASPAY_ENVIRONMENT : le bac à sable « sandbox » est interdit en production (APP_ENV=production)',
      );
    }
  }

  // SMTP : l'hôte, le port et l'expéditeur vont ensemble (un message ne part pas sans l'un des trois), l'identifiant et le mot de
  // passe aussi.
  if (server.success) {
    const { SMTP_HOST, SMTP_PORT, SMTP_FROM, SMTP_USER, SMTP_PASSWORD } = server.data;
    const connection = [SMTP_HOST, SMTP_PORT, SMTP_FROM].filter(
      (value) => value !== undefined,
    ).length;
    if (connection !== 0 && connection !== 3) {
      issues.push(
        'SMTP_HOST, SMTP_PORT et SMTP_FROM : à renseigner ensemble (ou aucune des trois)',
      );
    }
    if ((SMTP_USER === undefined) !== (SMTP_PASSWORD === undefined)) {
      issues.push('SMTP_USER et SMTP_PASSWORD : à renseigner ensemble (ou aucune des deux)');
    }
    if (server.data.ALERT_EMAIL_TO !== undefined && connection !== 3) {
      issues.push('ALERT_EMAIL_TO : exige SMTP_HOST, SMTP_PORT et SMTP_FROM (les alertes partent par e-mail)');
    }
  }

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
