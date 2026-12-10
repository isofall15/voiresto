import { describe, expect, it } from 'vitest';
import { MIN_FAILED_LOGIN_MS, holdMinimumDuration } from '../services/response-timing';

/**
 * Faille F8 (indice de durée à la connexion) : adresse inconnue ≈ 45 à 60 ms, compte existant ≈ 110 à 150 ms. La réponse d'un
 * échec est retenue jusqu'à une durée minimale COMMUNE, très supérieure aux deux : les deux cas deviennent indiscernables.
 * Ces tests utilisent une horloge simulée (aucune attente réelle).
 */

/** Horloge simulée : `sleep` fait avancer le temps de la durée demandée et la garde pour les vérifications. */
function simulatedClock(start = 1_000_000) {
  let current = start;
  const sleeps: number[] = [];
  return {
    clock: {
      now: () => current,
      sleep: async (ms: number) => {
        sleeps.push(ms);
        current += ms;
      },
    },
    elapse: (ms: number) => {
      current += ms;
    },
    now: () => current,
    sleeps,
  };
}

describe('holdMinimumDuration : durée minimale d’une réponse (F8)', () => {
  it('une réponse plus rapide que le minimum attend exactement le temps qui manque', async () => {
    const simulated = simulatedClock();
    const startedAt = simulated.now();
    simulated.elapse(50);

    await holdMinimumDuration(startedAt, MIN_FAILED_LOGIN_MS, simulated.clock);

    expect(simulated.sleeps).toEqual([MIN_FAILED_LOGIN_MS - 50]);
    expect(simulated.now() - startedAt).toBe(MIN_FAILED_LOGIN_MS);
  });

  it('adresse inconnue (50 ms) et compte existant (150 ms) finissent à la MÊME durée : plus d’indice', async () => {
    const durations: number[] = [];
    for (const serviceTime of [50, 150]) {
      const simulated = simulatedClock();
      const startedAt = simulated.now();
      simulated.elapse(serviceTime);
      await holdMinimumDuration(startedAt, MIN_FAILED_LOGIN_MS, simulated.clock);
      durations.push(simulated.now() - startedAt);
    }

    expect(durations[0]).toBe(durations[1]);
    expect(durations[0]).toBe(MIN_FAILED_LOGIN_MS);
  });

  it('une réponse déjà plus longue que le minimum n’est pas rallongée', async () => {
    const simulated = simulatedClock();
    const startedAt = simulated.now();
    simulated.elapse(MIN_FAILED_LOGIN_MS + 100);

    await holdMinimumDuration(startedAt, MIN_FAILED_LOGIN_MS, simulated.clock);

    expect(simulated.sleeps).toEqual([]);
  });

  it('une horloge qui recule ne produit jamais une attente excessive : l’attente reste bornée au minimum', async () => {
    const simulated = simulatedClock();
    const startedAt = simulated.now() + 5_000; // départ « dans le futur » (horloge corrigée entre-temps)

    await holdMinimumDuration(startedAt, MIN_FAILED_LOGIN_MS, simulated.clock);

    expect(simulated.sleeps).toHaveLength(1);
    expect(simulated.sleeps[0]).toBeLessThanOrEqual(MIN_FAILED_LOGIN_MS);
  });

  it('le minimum est très supérieur aux durées observées (150 ms au plus pour un compte existant)', () => {
    expect(MIN_FAILED_LOGIN_MS).toBeGreaterThanOrEqual(450);
    expect(MIN_FAILED_LOGIN_MS).toBeLessThanOrEqual(1500); // un échec reste rapide pour la personne qui s’est trompée
  });
});
