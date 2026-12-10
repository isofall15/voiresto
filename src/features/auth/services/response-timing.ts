/**
 * Durée minimale d'une réponse (faille F8 du rapport d'attaque du 05/12/2026, docs/security/rapport-attaque-2026-12-05.md).
 *
 * Constat : à la connexion, une adresse inconnue reçoit sa réponse en 45 à 60 ms, un compte existant (mauvais mot de passe) en
 * 110 à 150 ms, car le service de comptes ne calcule l'empreinte du mot de passe que si le compte existe. Cet écart, mesurable
 * même à travers le formulaire du site, permettait de deviner si une adresse a un compte.
 *
 * Remède : la réponse d'un ÉCHEC d'identifiants est retenue jusqu'à une durée minimale COMMUNE, très supérieure aux deux durées
 * observées. Les deux cas deviennent indiscernables par le temps. Seuls les échecs sont retenus : une connexion réussie n'est
 * jamais ralentie (la personne qui réussit a déjà prouvé qu'elle possède le compte).
 *
 * Limite assumée (docs/security/rapport-attaque-2026-12-05.md, F8) : cela ne couvre que le site. Quelqu'un qui appelle
 * directement le service de comptes avec la clé publique voit toujours l'écart, freiné par les limites de débit de Supabase
 * (réglage F1) ; le remède complet est un défi anti-robot au niveau du service de comptes (décision séparée, non retenue).
 *
 * Module PUR : l'horloge et l'attente sont des paramètres, les tests n'attendent jamais réellement.
 */

/**
 * Durée minimale d'une réponse d'échec de connexion, en millisecondes. Très supérieure à la durée du compte existant (150 ms au
 * plus, à l'ordinateur comme en ligne), pour absorber les variations de réseau et de charge ; assez courte pour qu'une erreur
 * de saisie reste une réponse rapide (moins d'une seconde).
 */
export const MIN_FAILED_LOGIN_MS = 600;

/** Horloge et attente injectables (les tests les remplacent par des doublures instantanées). */
export type TimingClock = {
  now: () => number;
  sleep: (milliseconds: number) => Promise<void>;
};

const realClock: TimingClock = {
  now: () => Date.now(),
  sleep: (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
};

/**
 * Attend que `minimumMs` se soient écoulées depuis `startedAt`. Ne rallonge jamais une réponse déjà plus lente que le minimum ;
 * l'attente n'excède jamais `minimumMs` (une horloge corrigée entre-temps ne peut pas provoquer une longue attente).
 */
export async function holdMinimumDuration(
  startedAt: number,
  minimumMs: number,
  clock: TimingClock = realClock,
): Promise<void> {
  const remaining = Math.min(minimumMs, Math.max(0, minimumMs - (clock.now() - startedAt)));
  if (remaining > 0) await clock.sleep(remaining);
}
