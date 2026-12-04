import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';
import { EnvValidationError, validateEnvironment } from './src/lib/env/schema';
import {
  API_CONTENT_SECURITY_POLICY,
  BASE_SECURITY_HEADERS,
  CHALLENGE_PAGES_SOURCE,
  PUBLIC_PAGES_SOURCE,
  UNKNOWN_FIRST_SEGMENT_DESTINATION,
  UNKNOWN_FIRST_SEGMENT_SOURCE,
  buildContentSecurityPolicy,
} from './src/lib/security/headers';
import { supabaseImagePatterns } from './src/lib/utils/image-hosts';

// Validation de l'environnement au démarrage (dev, build et start passent tous par ce fichier) : une variable
// manquante ou invalide, ou des URL Supabase incohérentes avec l'environnement, arrêtent le démarrage avec un
// message qui cite les variables en cause (jamais leurs valeurs). Voir src/lib/env et docs/runbooks/environments.md.
try {
  validateEnvironment(process.env);
} catch (error) {
  if (!(error instanceof EnvValidationError)) throw error;
  console.error(`\n${error.message}\n`);
  process.exit(1);
}

// Branche next-intl sur la configuration par requête de src/i18n/request.ts.
const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

/**
 * En-têtes de sécurité (src/lib/security/headers.ts, docs/security.md section 12) :
 *  - communs à toutes les réponses : HSTS, nosniff, Referrer-Policy, Permissions-Policy, anti-encadrement ;
 *  - CSP statique des pages PUBLIQUES (sans nonce : le rendu statique et l'ISR sont conservés) ;
 *  - CSP des routes API (aucune ressource).
 * La CSP à nonce des espaces privés (dashboard, admin) est posée par le proxy (src/proxy.ts) : ces chemins sont exclus
 * de la règle publique pour ne jamais cumuler deux CSP.
 */
const contentSecurityPolicy = buildContentSecurityPolicy({
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? '',
  siteUrl: process.env.NEXT_PUBLIC_SITE_URL ?? '',
});

// Page « mot de passe oublié » : même politique, plus l'origine de Cloudflare (script et cadre du défi Turnstile), nulle part ailleurs.
const challengeContentSecurityPolicy = buildContentSecurityPolicy({
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? '',
  siteUrl: process.env.NEXT_PUBLIC_SITE_URL ?? '',
  challenge: true,
});

const nextConfig: NextConfig = {
  // Ne divulgue pas la technologie du serveur.
  poweredByHeader: false,

  // « next dev » affiche sinon chaque appel d'action serveur avec ses arguments (adresse, mot de passe, code de double
  // authentification). Rien de tout cela ne va dans un journal, même sur un poste de développement.
  logging: { serverFunctions: false },
  reactStrictMode: true,

  // « next dev » ne doit pas générer de fichier AGENTS.md : les règles de travail du projet
  // sont celles de CLAUDE.md.
  agentRules: false,

  // Images distantes : liste blanche limitée au stockage public de notre projet Supabase.
  images: {
    remotePatterns: supabaseImagePatterns(process.env.NEXT_PUBLIC_SUPABASE_URL),
  },

  // Pages ISR (restaurants et menus, prompt 17) : une page peut être servie « périmée » pendant sa régénération, mais jamais plus de
  // six heures (au-delà, la visite attend la page régénérée). Les adresses signées des images de ces pages valent 24 heures
  // (PUBLIC_IMAGE_URL_SECONDS) : même au pire de cette fenêtre, aucune image ne dépasse sa validité. Un test relie les deux valeurs.
  expireTime: 6 * 60 * 60,

  // Premier segment d'adresse inconnu (« /zz/restaurants/x ») : « introuvable » sans rien produire ni mettre en cache (voir headers.ts).
  async rewrites() {
    return {
      beforeFiles: [{ source: UNKNOWN_FIRST_SEGMENT_SOURCE, destination: UNKNOWN_FIRST_SEGMENT_DESTINATION }],
      afterFiles: [],
      fallback: [],
    };
  },

  async headers() {
    return [
      { source: '/:path*', headers: [...BASE_SECURITY_HEADERS] },
      // Service worker (prompt 25) : le navigateur doit toujours revérifier s'il en existe une nouvelle version.
      { source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache, max-age=0, must-revalidate' }] },
      {
        source: PUBLIC_PAGES_SOURCE,
        headers: [{ key: 'Content-Security-Policy', value: contentSecurityPolicy }],
      },
      {
        source: CHALLENGE_PAGES_SOURCE,
        headers: [{ key: 'Content-Security-Policy', value: challengeContentSecurityPolicy }],
      },
      {
        source: '/api/:path*',
        headers: [{ key: 'Content-Security-Policy', value: API_CONTENT_SECURITY_POLICY }],
      },
    ];
  },

  // La documentation, la charte et les sources du logo ne doivent jamais être embarquées
  // dans les fonctions déployées (voir aussi .vercelignore et tests/security).
  outputFileTracingExcludes: {
    '*': ['docs/**', 'prompts/**', 'supabase/**', 'tests/**', 'scripts/**'],
  },
};

export default withNextIntl(nextConfig);
