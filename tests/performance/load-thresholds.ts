// Seuils des essais de charge (prompt 27), sur ce poste : dix visiteurs simultanés, serveur de production et base locaux.
// Ils signalent une dégradation nette ; ils ne disent pas la capacité du site en ligne (docs/performance.md).
export const LOAD_THRESHOLDS = {
  /** Recherche « autour de moi » : 95e centile en millisecondes et part d'erreurs tolérée. */
  search: { p95: 2000, errorRate: 0.01 },
  restaurantPage: { p95: 1000, errorRate: 0.01 },
  /** Aucune notification de paiement ne doit être perdue. */
  webhook: { p95: 3000, errorRate: 0 },
} as const;
