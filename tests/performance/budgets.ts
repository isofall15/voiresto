// Budgets de performance (prompt 26), contrôlés par pages.spec.ts : un dépassement fait échouer l'intégration continue.
// Les valeurs partent des mesures du 05/12/2026, avec une petite marge (docs/performance.md). Les relever se justifie par écrit.

export const BUDGETS = {
  /** Visite à froid : octets transférés (compressés), en Ko de 1 024 octets. Mesuré : 177 à 184. */
  scriptKo: 190,
  /** Mesuré : 7,6. */
  styleKo: 10,
  /** Document HTML. Mesuré : 10,7 à 15,6 (fiche d'un restaurant). */
  documentKo: 18,
  /** Tout sauf les images. Mesuré : 196 à 205. */
  withoutImagesKo: 215,
  /** Images de la page, logos compris. Mesuré : 32 (accueil, avec le grand logo), 21 ailleurs. */
  imagesKo: 40,
  /** Nombre de téléchargements. Mesuré : 18 à 21. */
  requests: 24,
  /** Réponse JSON d'une page de dix résultats (même plafond que le test unitaire de la réponse). */
  searchJsonBytes: 12 * 1024,
  /** Seuils « bons » des indicateurs Web essentiels, mesurés sur le réseau « slow 4G » avec un processeur quatre fois plus lent. */
  lcpMs: 2_500,
  cls: 0.1,
  inpMs: 200,
} as const;
