import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';
import { EnvValidationError, validateEnvironment } from './src/lib/env/schema';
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
 * En-têtes de sécurité de base, appliqués à toutes les routes.
 * La politique de sécurité des contenus (CSP) sera définie dans une phase ultérieure
 * (voir docs/security.md, section 12).
 */
const securityHeaders = [
  // Empêche le navigateur de deviner le type des fichiers.
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  // Limite les informations de provenance envoyées aux autres sites.
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  // Interdit l'affichage du site dans un cadre d'un autre site.
  { key: 'X-Frame-Options', value: 'DENY' },
  // La géolocalisation n'est autorisée que pour notre propre origine ; caméra et micro désactivés.
  { key: 'Permissions-Policy', value: 'geolocation=(self), camera=(), microphone=()' },
  // Force HTTPS pendant un an (ignoré par les navigateurs en HTTP, donc sans effet en local).
  { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
];

const nextConfig: NextConfig = {
  // Ne divulgue pas la technologie du serveur.
  poweredByHeader: false,
  reactStrictMode: true,

  // « next dev » ne doit pas générer de fichier AGENTS.md : les règles de travail du projet
  // sont celles de CLAUDE.md.
  agentRules: false,

  // Images distantes : liste blanche limitée au stockage public de notre projet Supabase.
  images: {
    remotePatterns: supabaseImagePatterns(process.env.NEXT_PUBLIC_SUPABASE_URL),
  },

  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },

  // La documentation, la charte et les sources du logo ne doivent jamais être embarquées
  // dans les fonctions déployées (voir aussi .vercelignore et tests/security).
  outputFileTracingExcludes: {
    '*': ['docs/**', 'prompts/**', 'supabase/**', 'tests/**', 'scripts/**'],
  },
};

export default withNextIntl(nextConfig);
