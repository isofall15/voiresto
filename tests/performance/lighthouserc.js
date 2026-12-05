// Lighthouse CI (prompt 26), lancé par lighthouse.spec.ts sur le site construit, avec des données d'essai.
// Réglage par défaut de Lighthouse : téléphone, réseau « slow 4G » et processeur quatre fois plus lent (simulés).
// LIGHTHOUSE_NETWORK=3g : relevé sur « 3G lente » (400 ms, 400 kbit/s), pour information, sans seuil.
// AUCUN ENVOI : pas de section « upload » (les rapports restent sur la machine), pas de rapport d'erreur à Sentry.

const slow3g = process.env.LIGHTHOUSE_NETWORK === '3g';

/** Seuils communs. Les relever ou les abaisser se justifie dans docs/performance.md. */
const common = {
  // Mesuré : 91 à 100. La marge absorbe les écarts entre machines (cette note dépend de la vitesse du processeur).
  'categories:performance': ['error', { minScore: 0.85, aggregationMethod: 'median' }],
  'categories:accessibility': ['error', { minScore: 0.95, aggregationMethod: 'median' }],
  'categories:best-practices': ['error', { minScore: 0.95, aggregationMethod: 'median' }],
  'largest-contentful-paint': ['error', { maxNumericValue: 3500, aggregationMethod: 'median' }],
  'cumulative-layout-shift': ['error', { maxNumericValue: 0.1, aggregationMethod: 'median' }],
  'total-blocking-time': ['error', { maxNumericValue: 600, aggregationMethod: 'median' }],
};

/** Pages de connexion et d'inscription : volontairement absentes des moteurs de recherche, la note SEO ne les concerne pas. */
const NOT_INDEXED_PAGES = '/(login|signup)$';

module.exports = {
  ci: {
    collect: {
      numberOfRuns: 3,
      settings: {
        enableErrorReporting: false,
        // Lighthouse se branche sur le navigateur de test déjà ouvert par lighthouse.spec.ts (port de la machine seulement) :
        // le même navigateur que les parcours, sur ce poste comme en intégration continue.
        port: 9333,
        ...(slow3g
          ? { throttling: { rttMs: 400, throughputKbps: 400, cpuSlowdownMultiplier: 4 } }
          : {}),
      },
    },
    assert: {
      assertMatrix: [
        { matchingUrlPattern: '.*', assertions: common },
        {
          matchingUrlPattern: `^(?!.*${NOT_INDEXED_PAGES}).*$`,
          assertions: { 'categories:seo': ['error', { minScore: 0.9, aggregationMethod: 'median' }] },
        },
      ],
    },
  },
};
