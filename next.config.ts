import type { NextConfig } from 'next';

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

  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },

  // Provisoire : la négociation de langue (proxy) arrive avec l'internationalisation.
  async redirects() {
    return [{ source: '/', destination: '/fr', permanent: false }];
  },

  // La documentation, la charte et les sources du logo ne doivent jamais être embarquées
  // dans les fonctions déployées (voir aussi .vercelignore et tests/security).
  outputFileTracingExcludes: {
    '*': ['docs/**', 'prompts/**', 'supabase/**', 'tests/**', 'scripts/**'],
  },
};

export default nextConfig;
