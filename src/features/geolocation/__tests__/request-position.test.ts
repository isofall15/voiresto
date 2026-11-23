import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GEOLOCATION_OPTIONS, requestPosition } from '../services/request-position';

type Success = (position: { coords: { latitude: number; longitude: number } }) => void;
type Failure = (error: { code: number }) => void;

/** Faux « navigator.geolocation » dont le test pilote la réponse. */
function fakeGeolocation(behavior: (success: Success, failure: Failure, options?: PositionOptions) => void) {
  const getCurrentPosition = vi.fn((success: Success, failure: Failure, options?: PositionOptions) => {
    behavior(success, failure, options);
  });
  return { getCurrentPosition } as unknown as Pick<Geolocation, 'getCurrentPosition'> & {
    getCurrentPosition: ReturnType<typeof vi.fn>;
  };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('requestPosition : les quatre issues explicites', () => {
  it('autorisation accordée : position ARRONDIE à trois décimales (la position précise ne sort pas de la demande)', async () => {
    const geolocation = fakeGeolocation((success) =>
      success({ coords: { latitude: 14.693425, longitude: -17.446789 } }),
    );

    await expect(requestPosition(geolocation)).resolves.toEqual({
      status: 'granted',
      position: { latitude: 14.693, longitude: -17.447 },
    });
  });

  it('autorisation REFUSÉE (code 1)', async () => {
    const geolocation = fakeGeolocation((_success, failure) => failure({ code: 1 }));
    await expect(requestPosition(geolocation)).resolves.toEqual({ status: 'denied' });
  });

  it('position INDISPONIBLE (code 2)', async () => {
    const geolocation = fakeGeolocation((_success, failure) => failure({ code: 2 }));
    await expect(requestPosition(geolocation)).resolves.toEqual({ status: 'unavailable' });
  });

  it('DÉLAI dépassé (code 3)', async () => {
    const geolocation = fakeGeolocation((_success, failure) => failure({ code: 3 }));
    await expect(requestPosition(geolocation)).resolves.toEqual({ status: 'timeout' });
  });

  it('navigateur SANS géolocalisation : « unsupported », sans rien demander', async () => {
    await expect(requestPosition(undefined, 1000)).resolves.toEqual({ status: 'unsupported' });
  });

  it('une exception du navigateur (contexte non sécurisé) est « unsupported », pas une erreur', async () => {
    const geolocation = fakeGeolocation(() => {
      throw new Error('Only secure origins are allowed');
    });
    await expect(requestPosition(geolocation)).resolves.toEqual({ status: 'unsupported' });
  });

  it('une valeur impossible (NaN, hors bornes) n\'est pas une position : « unavailable »', async () => {
    const nan = fakeGeolocation((success) => success({ coords: { latitude: Number.NaN, longitude: 3 } }));
    const far = fakeGeolocation((success) => success({ coords: { latitude: 120, longitude: 3 } }));

    await expect(requestPosition(nan)).resolves.toEqual({ status: 'unavailable' });
    await expect(requestPosition(far)).resolves.toEqual({ status: 'unavailable' });
  });
});

describe('requestPosition : réglages pour la batterie et les réseaux faibles', () => {
  it('précision MODESTE, délai de 10 secondes, position récente réutilisable', async () => {
    expect(GEOLOCATION_OPTIONS.enableHighAccuracy).toBe(false);
    expect(GEOLOCATION_OPTIONS.timeout).toBe(10_000);
    expect(GEOLOCATION_OPTIONS.maximumAge).toBe(5 * 60_000);

    const geolocation = fakeGeolocation((success) => success({ coords: { latitude: 1, longitude: 1 } }));
    await requestPosition(geolocation);
    expect(geolocation.getCurrentPosition.mock.calls[0]?.[2]).toEqual(GEOLOCATION_OPTIONS);
  });

  it('garde-fou : si le visiteur ignore la demande d\'autorisation (le navigateur ne rappelle jamais), « timeout » au bout du délai global', async () => {
    const geolocation = fakeGeolocation(() => {
      /* ne rappelle jamais */
    });
    const result = requestPosition(geolocation, 45_000);
    await vi.advanceTimersByTimeAsync(45_000);

    await expect(result).resolves.toEqual({ status: 'timeout' });
  });

  it('une réponse tardive après le garde-fou est ignorée (première issue gardée)', async () => {
    let late: Success | undefined;
    const geolocation = fakeGeolocation((success) => {
      late = success;
    });
    const result = requestPosition(geolocation, 1000);
    await vi.advanceTimersByTimeAsync(1000);
    late?.({ coords: { latitude: 5, longitude: 5 } });

    await expect(result).resolves.toEqual({ status: 'timeout' });
  });
});
