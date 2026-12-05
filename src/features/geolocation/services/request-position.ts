import { roundPosition } from '@/lib/utils/coordinates';
import type { GeolocationOutcome } from '../types/geolocation';

/**
 * Demande de position par l'API HTML5 Geolocation. À appeler UNIQUEMENT après un geste du visiteur (clic sur le bouton) : c'est
 * ce qui déclenche la demande d'autorisation du navigateur ; jamais au chargement de la page.
 *
 * Réglages pensés pour la batterie et les réseaux faibles :
 *  - précision MODESTE (`enableHighAccuracy: false` : réseau et Wi-Fi, pas de puce GPS allumée) : suffisant pour classer des
 *    restaurants à une centaine de mètres près ;
 *  - délai de 10 secondes une fois l'autorisation donnée ;
 *  - position de moins de 5 minutes réutilisable (`maximumAge`) pour une première demande ;
 *  - mais « Actualiser ma position » (une position est déjà connue) exige une mesure NEUVE (`REFRESH_OPTIONS`).
 *
 * La position est ARRONDIE à trois décimales (environ 110 m) dès la réponse : la valeur précise ne quitte pas cette fonction.
 */
export const GEOLOCATION_OPTIONS: PositionOptions = {
  enableHighAccuracy: false,
  timeout: 10_000,
  maximumAge: 5 * 60_000,
};

/** Actualisation demandée par le visiteur : jamais la position gardée par le navigateur. */
export const REFRESH_OPTIONS: PositionOptions = { ...GEOLOCATION_OPTIONS, maximumAge: 0 };

/**
 * Garde-fou global : le délai du navigateur ne court qu'APRÈS l'autorisation. Si le visiteur ignore la demande d'autorisation (certains
 * navigateurs ne rappellent jamais), l'interface ne doit pas rester bloquée : au bout de 45 secondes, c'est un « délai dépassé ».
 */
export const OVERALL_TIMEOUT_MS = 45_000;

type GeolocationLike = Pick<Geolocation, 'getCurrentPosition'>;

/** Position du navigateur, ou `undefined` s'il n'en a pas (ancien navigateur, page non sécurisée, API désactivée). */
function browserGeolocation(): GeolocationLike | undefined {
  if (typeof navigator === 'undefined') return undefined;
  return (navigator as { geolocation?: GeolocationLike }).geolocation;
}

export function requestPosition(
  geolocation: GeolocationLike | undefined = browserGeolocation(),
  overallTimeoutMs: number = OVERALL_TIMEOUT_MS,
  options: PositionOptions = GEOLOCATION_OPTIONS,
): Promise<GeolocationOutcome> {
  if (!geolocation) return Promise.resolve({ status: 'unsupported' });

  return new Promise<GeolocationOutcome>((resolve) => {
    let settled = false;
    const finish = (outcome: GeolocationOutcome) => {
      if (settled) return;
      settled = true;
      clearTimeout(guard);
      resolve(outcome);
    };
    const guard = setTimeout(() => finish({ status: 'timeout' }), overallTimeoutMs);

    try {
      geolocation.getCurrentPosition(
        (result) => {
          const position = roundPosition({
            latitude: result.coords.latitude,
            longitude: result.coords.longitude,
          });
          // Une valeur impossible (NaN, hors bornes) n'est pas une position : le service est indisponible.
          finish(
            Number.isFinite(position.latitude) &&
              Number.isFinite(position.longitude) &&
              Math.abs(position.latitude) <= 90 &&
              Math.abs(position.longitude) <= 180
              ? { status: 'granted', position }
              : { status: 'unavailable' },
          );
        },
        (error) => {
          // 1 : PERMISSION_DENIED, 2 : POSITION_UNAVAILABLE, 3 : TIMEOUT (constantes de GeolocationPositionError).
          finish(
            error.code === 1
              ? { status: 'denied' }
              : error.code === 3
                ? { status: 'timeout' }
                : { status: 'unavailable' },
          );
        },
        options,
      );
    } catch {
      // Certains navigateurs lèvent une exception (contexte non sécurisé, politique de permissions).
      finish({ status: 'unsupported' });
    }
  });
}
