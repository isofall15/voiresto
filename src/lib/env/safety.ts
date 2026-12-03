/**
 * Séparation stricte des environnements (local, préproduction, production).
 *
 * Ce fichier est la SEULE source des règles de sécurité sur les URL Supabase. Il est utilisé par le
 * schéma d'environnement (src/lib/env/schema.ts), par le garde-fou des scripts de test
 * (scripts/assert-safe-env.mjs) et par les tests. Contraintes : aucun import, et uniquement une
 * syntaxe TypeScript « effaçable » (pas d'enum ni de propriété de paramètre), car Node exécute ce fichier
 * tel quel, en effaçant les types.
 *
 * Aucune valeur de variable n'apparaît dans les messages : seulement des noms de variables.
 */

export const APP_ENVIRONMENTS = ['local', 'staging', 'production'] as const;
export type AppEnvironment = (typeof APP_ENVIRONMENTS)[number];

/** Variables d'environnement lues (process.env, ou un objet de test). */
export type EnvSource = Readonly<Record<string, string | undefined>>;

/**
 * Vrai si un administrateur doit s'authentifier à deux facteurs. L'indicateur ADMIN_MFA_DISABLED ne dispense QUE sur un
 * poste de développement ou de test (APP_ENV=local) : ailleurs il est refusé au démarrage (schema.ts) et sans effet ici.
 * La base applique sa propre règle (fonction private.admin_session_ok), que cet indicateur ne change pas.
 */
export function isAdminSecondFactorRequired(env: EnvSource): boolean {
  return !(env.ADMIN_MFA_DISABLED === 'true' && env.APP_ENV === 'local');
}

/**
 * Contexte de la vérification :
 * - « runtime » : démarrage de l'application (dev, build, start) ;
 * - « test » : exécution des tests (Vitest, Playwright, pgTAP) : la production est strictement interdite.
 */
export type SafetyContext = 'runtime' | 'test';

export type Violation = {
  /** Code stable, utilisé par les tests. */
  code: string;
  /** Message en français, sans aucune valeur de variable. */
  message: string;
};

/** Variable qui liste les URL Supabase de production (séparées par des virgules, espaces ou retours à la ligne). */
export const PRODUCTION_URLS_VARIABLE = 'PRODUCTION_SUPABASE_URLS';
/** Variable qui contient l'URL de l'API Supabase de l'environnement courant. */
export const SUPABASE_URL_VARIABLE = 'NEXT_PUBLIC_SUPABASE_URL';

/** Découpe une liste d'URL déclarée en variable. */
export function parseUrlList(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(/[\s,;]+/)
    .map((item) => item.trim())
    .filter((item) => item !== '');
}

/** Nom d'hôte, en minuscules et sans crochets IPv6, d'une URL ; null si elle est invalide. */
export function hostOf(url: string): string | null {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host.replace(/^\[|\]$/g, '') || null;
  } catch {
    return null;
  }
}

/**
 * Vrai pour une machine locale : localhost, boucle locale, adresses privées (réseau local, utile pour tester
 * sur un téléphone) et l'hôte des conteneurs Docker.
 */
export function isLocalHost(host: string): boolean {
  const name = host.toLowerCase();
  if (name === 'localhost' || name.endsWith('.localhost')) return true;
  if (name === 'host.docker.internal' || name === '::1' || name === '0.0.0.0') return true;

  const octets = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(name);
  if (!octets) return false;
  const first = Number(octets[1]);
  const second = Number(octets[2]);
  return (
    first === 127 ||
    first === 10 ||
    (first === 192 && second === 168) ||
    (first === 172 && second >= 16 && second <= 31)
  );
}

/** Vrai si l'URL désigne une machine locale. Une URL invalide n'est pas locale. */
export function isLocalUrl(url: string): boolean {
  const host = hostOf(url);
  return host !== null && isLocalHost(host);
}

/** Hôtes des URL de production déclarées (les URL invalides sont ignorées ici : le schéma les signale). */
export function productionHosts(env: EnvSource): string[] {
  return parseUrlList(env[PRODUCTION_URLS_VARIABLE])
    .map(hostOf)
    .filter((host): host is string => host !== null);
}

/**
 * Contrôle la cohérence entre l'environnement déclaré (APP_ENV), les URL Supabase et le contexte.
 * Retourne la liste des violations (vide si tout est sûr).
 *
 * Règles :
 * 1. Les tests ne ciblent jamais la production, et seule une URL locale peut être prouvée sûre sans liste
 *    de production déclarée.
 * 2. NODE_ENV=production n'utilise jamais une URL locale, sauf pour une construction locale (APP_ENV=local)
 *    hors de Vercel.
 * 3. APP_ENV=local exige une URL locale ; staging et production exigent une URL distante.
 * 4. La préproduction ne pointe jamais vers la production ; la production pointe vers elle-même.
 * 5. Aucune autre variable des environnements local et de préproduction ne référence la production
 *    (par exemple une chaîne de connexion à la base).
 */
export function checkEnvironment(env: EnvSource, context: SafetyContext = 'runtime'): Violation[] {
  const violations: Violation[] = [];
  const add = (code: string, message: string) => {
    // Un même code n'est signalé qu'une fois, même si deux règles le déclenchent.
    if (!violations.some((violation) => violation.code === code))
      violations.push({ code, message });
  };

  const appEnv = env.APP_ENV;
  const url = env[SUPABASE_URL_VARIABLE];
  const host = url ? hostOf(url) : null;
  const production = productionHosts(env);

  if (appEnv !== undefined && !(APP_ENVIRONMENTS as readonly string[]).includes(appEnv)) {
    add('invalid-app-env', `APP_ENV doit valoir ${APP_ENVIRONMENTS.join(', ')}.`);
  }

  // Une URL de production déclarée ne peut pas être locale : la liste est mal renseignée.
  for (const declared of parseUrlList(env[PRODUCTION_URLS_VARIABLE])) {
    const declaredHost = hostOf(declared);
    if (declaredHost !== null && isLocalHost(declaredHost)) {
      add(
        'production-list-local',
        `${PRODUCTION_URLS_VARIABLE} contient une adresse locale : elle doit lister les projets Supabase de production.`,
      );
      break;
    }
  }

  if (host !== null) {
    const isLocal = isLocalHost(host);
    const targetsProduction = production.includes(host);

    if (context === 'test') {
      if (targetsProduction || appEnv === 'production') {
        add(
          'test-targets-production',
          `Les tests ciblent la base de production (${SUPABASE_URL_VARIABLE} ou APP_ENV). Utiliser Supabase local.`,
        );
      } else if (!isLocal && production.length === 0) {
        add(
          'test-remote-unverifiable',
          `Les tests ciblent une base distante et ${PRODUCTION_URLS_VARIABLE} est vide : impossible de prouver qu'il ne s'agit pas de la production.`,
        );
      }
    }

    if (env.NODE_ENV === 'production' && isLocal && (env.VERCEL || appEnv !== 'local')) {
      add(
        'production-url-local',
        `NODE_ENV=production avec une adresse locale dans ${SUPABASE_URL_VARIABLE} : un déploiement ne peut pas utiliser la base locale.`,
      );
    }

    if (appEnv === 'local' && !isLocal) {
      add(
        'local-env-remote-url',
        `APP_ENV=local exige une adresse locale dans ${SUPABASE_URL_VARIABLE} (Supabase local).`,
      );
    }

    if (appEnv === 'staging') {
      if (isLocal) {
        add(
          'staging-url-local',
          `APP_ENV=staging exige le projet Supabase de préproduction dans ${SUPABASE_URL_VARIABLE}, pas une adresse locale.`,
        );
      }
      if (production.length === 0) {
        add(
          'staging-list-empty',
          `APP_ENV=staging exige ${PRODUCTION_URLS_VARIABLE} (pour prouver que la préproduction ne cible pas la production).`,
        );
      } else if (targetsProduction) {
        add(
          'staging-targets-production',
          `La préproduction cible le projet Supabase de production : chaque environnement a son propre projet.`,
        );
      }
    }

    if (appEnv === 'production') {
      if (isLocal) {
        add(
          'production-url-local',
          `APP_ENV=production avec une adresse locale dans ${SUPABASE_URL_VARIABLE}.`,
        );
      }
      if (!targetsProduction) {
        add(
          'production-url-undeclared',
          `APP_ENV=production : ${SUPABASE_URL_VARIABLE} doit figurer dans ${PRODUCTION_URLS_VARIABLE}.`,
        );
      }
    }
  }

  // Hors production, aucune variable ne doit contenir l'hôte d'un projet de production (chaîne de connexion
  // à la base, URL d'API, etc.). Seuls les noms des variables fautives sont cités.
  if (appEnv !== 'production' && production.length > 0) {
    const offenders = Object.entries(env)
      .filter(([name, value]) => name !== PRODUCTION_URLS_VARIABLE && typeof value === 'string')
      .filter(([, value]) => production.some((prodHost) => (value as string).includes(prodHost)))
      .map(([name]) => name)
      .sort();
    if (offenders.length > 0) {
      add(
        'production-reference-in-env',
        `Des variables référencent la production hors de l'environnement de production : ${offenders.join(', ')}.`,
      );
    }
  }

  return violations;
}

/** Met en forme des violations pour le terminal. */
export function formatViolations(violations: readonly Violation[]): string {
  return violations.map((violation) => ` - ${violation.message}`).join('\n');
}
