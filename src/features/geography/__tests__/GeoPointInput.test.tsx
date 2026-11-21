// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { useEffect, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/components/ui/__tests__/axe';
import fr from '@/messages/fr.json';
import {
  GeoPointInput,
  readGeoPoint,
  type GeolocationLike,
  type GeoPointInputProps,
  type GeoPointValue,
} from '../components/GeoPointInput';

const t = fr.geography.point;
/** Testing Library normalise les espaces insécables de la page : le texte attendu l'est aussi. */
const txt = (text: string) => text.replace(/ /g, ' ');

type SuccessCallback = Parameters<GeolocationLike['getCurrentPosition']>[0];
type ErrorCallback = NonNullable<Parameters<GeolocationLike['getCurrentPosition']>[1]>;
type PositionOptions = Parameters<GeolocationLike['getCurrentPosition']>[2];

/** Fausse API de géolocalisation : le test décide de ce qui arrive (position, refus, délai). */
function fakeGeolocation() {
  const calls: {
    onSuccess: SuccessCallback;
    onError: ErrorCallback | undefined;
    options: PositionOptions;
  }[] = [];
  const geolocation: GeolocationLike = {
    getCurrentPosition: vi.fn((onSuccess, onError, options) => {
      calls.push({ onSuccess, onError: onError ?? undefined, options });
    }),
  };
  const succeed = (latitude: number, longitude: number, accuracy = 12.4) =>
    act(() =>
      calls[calls.length - 1]!.onSuccess({
        coords: { latitude, longitude, accuracy },
      } as unknown as GeolocationPosition),
    );
  const fail = (code: number) =>
    act(() =>
      calls[calls.length - 1]!.onError?.({ code, message: '' } as GeolocationPositionError),
    );
  return { geolocation, calls, succeed, fail };
}

let latest: GeoPointValue;

/** Parent qui garde la valeur (le composant est contrôlé), comme le fera le formulaire de création d'un restaurant. */
function Harness(props: Partial<GeoPointInputProps>) {
  const [value, setValue] = useState<GeoPointValue>({ latitude: '', longitude: '' });
  // La valeur courante est relevée APRÈS le rendu (jamais pendant), pour que les tests la relisent.
  useEffect(() => {
    latest = value;
  }, [value]);
  return <GeoPointInput value={value} onChange={setValue} {...props} />;
}

function renderPoint(props: Partial<GeoPointInputProps> = {}) {
  return render(
    <NextIntlClientProvider locale="fr" messages={{ geography: fr.geography }}>
      <Harness {...props} />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  latest = { latitude: '', longitude: '' };
});
afterEach(cleanup);

const latitude = () =>
  screen.getByLabelText(new RegExp(`^${t.latitude.label}`)) as HTMLInputElement;
const longitude = () =>
  screen.getByLabelText(new RegExp(`^${t.longitude.label}`)) as HTMLInputElement;
const useButton = () =>
  screen.getByRole('button', { name: new RegExp(`^(${t.useMyPosition}|${t.useAgain})`) });

describe('GeoPointInput : position du RESTAURANT, distincte de celle du visiteur', () => {
  it('le titre, le pictogramme et la phrase disent que ce n’est pas la position du visiteur', () => {
    const { container } = renderPoint();

    expect(screen.getByText(txt(t.title))).toBeTruthy();
    expect(screen.getByText(txt(t.notVisitor))).toBeTruthy();
    // Deux pictogrammes distincts : le restaurant (titre) et la personne (visiteur).
    expect(container.querySelectorAll('svg').length).toBeGreaterThanOrEqual(3);
  });

  it('aucune carte interactive, aucune demande de position sans clic', () => {
    const { geolocation } = fakeGeolocation();
    const { container } = renderPoint({ geolocation });

    expect(geolocation.getCurrentPosition).not.toHaveBeenCalled();
    expect(container.querySelector('canvas, iframe, [class*="map"]')).toBeNull();
  });
});

describe('GeoPointInput : « Utiliser ma position »', () => {
  it('appelle la géolocalisation SEULEMENT au clic, avec une précision élevée et un délai borné', async () => {
    const user = userEvent.setup();
    const fake = fakeGeolocation();
    renderPoint({ geolocation: fake.geolocation });

    await user.click(useButton());

    expect(fake.geolocation.getCurrentPosition).toHaveBeenCalledTimes(1);
    expect(fake.calls[0]?.options).toEqual({
      enableHighAccuracy: true,
      timeout: 15_000,
      maximumAge: 0,
    });
  });

  it('une position trouvée remplit les deux champs (six décimales) et indique la précision', async () => {
    const user = userEvent.setup();
    const fake = fakeGeolocation();
    renderPoint({ geolocation: fake.geolocation });
    await user.click(useButton());

    await fake.succeed(14.692800123, -17.446699876, 12.4);

    expect(latitude().value).toBe('14.6928');
    expect(longitude().value).toBe('-17.4467');
    expect(screen.getByText(txt(t.found))).toBeTruthy();
    expect(screen.getByText(txt(t.accuracy.replace('{meters}', '12')))).toBeTruthy();
    expect(latest).toEqual({ latitude: '14.6928', longitude: '-17.4467' });
  });

  it('RÉUTILISER la position actuelle du téléphone : le bouton change de texte et relit la position', async () => {
    const user = userEvent.setup();
    const fake = fakeGeolocation();
    renderPoint({ geolocation: fake.geolocation });
    await user.click(useButton());
    await fake.succeed(14.6928, -17.4467);
    expect(useButton().textContent).toContain(t.useAgain);

    await user.click(useButton());
    await fake.succeed(14.7, -17.5);

    expect(fake.geolocation.getCurrentPosition).toHaveBeenCalledTimes(2);
    expect(latitude().value).toBe('14.7');
    expect(longitude().value).toBe('-17.5');
  });

  it.each([
    [1, t.geoErrors.denied],
    [2, t.geoErrors.unavailable],
    [3, t.geoErrors.timeout],
  ])('erreur %i : message clair, les champs ne changent pas', async (code, message) => {
    const user = userEvent.setup();
    const fake = fakeGeolocation();
    renderPoint({ geolocation: fake.geolocation });
    await user.type(latitude(), '14.5');

    await user.click(useButton());
    await fake.fail(code);

    expect(screen.getByText(txt(message))).toBeTruthy();
    expect(latitude().value).toBe('14.5');
    expect(longitude().value).toBe('');
  });

  it('REFUS de la position puis saisie à la main : le message disparaît, la saisie reste possible', async () => {
    const user = userEvent.setup();
    const fake = fakeGeolocation();
    renderPoint({ geolocation: fake.geolocation });
    await user.click(useButton());
    await fake.fail(1);
    expect(screen.getByText(txt(t.geoErrors.denied))).toBeTruthy();

    await user.type(latitude(), '14.69');

    expect(screen.queryByText(txt(t.geoErrors.denied))).toBeNull();
    expect(latest.latitude).toBe('14.69');
  });

  it('navigateur sans géolocalisation : message dédié, aucun plantage', async () => {
    const user = userEvent.setup();
    renderPoint({ geolocation: null });

    await user.click(useButton());

    expect(screen.getByText(txt(t.geoErrors.unsupported))).toBeTruthy();
  });

  it('pendant la recherche, le bouton est inactif et annonce « Recherche de la position »', async () => {
    const user = userEvent.setup();
    const fake = fakeGeolocation();
    renderPoint({ geolocation: fake.geolocation });

    await user.click(useButton());

    // Le bouton prend le libellé de la recherche et devient inactif (aucun second appel possible).
    const busy = screen.getByRole('button', {
      name: new RegExp(txt(t.locating)),
    }) as HTMLButtonElement;
    expect(busy.disabled).toBe(true);
  });
});

describe('GeoPointInput : saisie ou correction manuelle', () => {
  it('accepte la virgule décimale et ne signale rien de valable', async () => {
    const user = userEvent.setup();
    renderPoint();

    await user.type(latitude(), '14,6928');
    await user.type(longitude(), '-17.4467');
    await user.tab();

    expect(screen.queryByRole('alert')).toBeNull();
    expect(latitude().getAttribute('aria-invalid')).toBeNull();
    expect(readGeoPoint(latest)).toEqual({ latitude: 14.6928, longitude: -17.4467 });
  });

  it.each([
    ['un texte', 'abc', 'latitude', t.errors.invalid_decimal],
    ['la notation scientifique', '1e3', 'longitude', t.errors.invalid_decimal],
    ['une latitude trop grande', '95', 'latitude', t.errors.out_of_range_latitude],
    ['une longitude trop grande', '-181', 'longitude', t.errors.out_of_range_longitude],
  ] as const)(
    'saisie INVALIDE (%s) : message à la sortie du champ',
    async (_label, text, field, message) => {
      const user = userEvent.setup();
      renderPoint();
      const input = field === 'latitude' ? latitude() : longitude();

      await user.type(input, text);
      await user.tab();

      expect(await screen.findByText(txt(message))).toBeTruthy();
      expect(input.getAttribute('aria-invalid')).toBe('true');
    },
  );

  it('champ laissé vide après être visité : « Saisissez une valeur »', async () => {
    const user = userEvent.setup();
    renderPoint();

    await user.click(latitude());
    await user.tab();

    expect(await screen.findByText(txt(t.errors.required))).toBeTruthy();
  });

  it('le point (0, 0) est refusé comme une position invalide', async () => {
    const user = userEvent.setup();
    renderPoint();

    await user.type(latitude(), '0');
    await user.type(longitude(), '0');
    await user.tab();

    expect(await screen.findByText(txt(t.errors.null_island))).toBeTruthy();
    expect(readGeoPoint(latest)).toBeNull();
  });

  it('les champs de coordonnées se lisent de gauche à droite et ouvrent le clavier numérique', () => {
    renderPoint();

    for (const input of [latitude(), longitude()]) {
      expect(input.getAttribute('dir')).toBe('ltr');
      expect(input.getAttribute('inputmode')).toBe('decimal');
    }
  });
});

describe('GeoPointInput : retours du serveur', () => {
  it('affiche l’erreur de bornes du serveur sous le champ concerné', () => {
    renderPoint({ errors: { latitude: 'too_big', longitude: 'invalid_decimal' } });

    expect(screen.getByText(txt(t.errors.out_of_range_latitude))).toBeTruthy();
    expect(screen.getByText(txt(t.errors.invalid_decimal))).toBeTruthy();
  });

  it('affiche les AVERTISSEMENTS de plausibilité, sans bloquer', () => {
    renderPoint({ warnings: ['outside_country', 'maybe_swapped'] });

    expect(screen.getByText(txt(t.warnings.outside_country))).toBeTruthy();
    expect(screen.getByText(txt(t.warnings.maybe_swapped))).toBeTruthy();
    expect(latitude().disabled).toBe(false);
  });
});

describe('readGeoPoint', () => {
  it('lit deux champs valables, refuse le reste et le point (0, 0)', () => {
    expect(readGeoPoint({ latitude: '14.6928', longitude: '-17.4467' })).toEqual({
      latitude: 14.6928,
      longitude: -17.4467,
    });
    expect(readGeoPoint({ latitude: '14,6928', longitude: ' -17,4467 ' })).toEqual({
      latitude: 14.6928,
      longitude: -17.4467,
    });
    expect(readGeoPoint({ latitude: '', longitude: '-17' })).toBeNull();
    expect(readGeoPoint({ latitude: '91', longitude: '10' })).toBeNull();
    expect(readGeoPoint({ latitude: '0', longitude: '0' })).toBeNull();
  });
});

describe('GeoPointInput : accessibilité et état désactivé', () => {
  it('aucune violation d’accessibilité (vide, puis avec erreurs et avertissements)', async () => {
    const { container, unmount } = renderPoint();
    await expectNoA11yViolations(container);
    unmount();

    const withProblems = renderPoint({
      errors: { latitude: 'too_big', longitude: 'invalid_decimal' },
      warnings: ['outside_country'],
    });
    await waitFor(() => expect(screen.getByText(txt(t.warnings.outside_country))).toBeTruthy());
    await expectNoA11yViolations(withProblems.container);
  });

  it('désactivé : bouton et champs inactifs', () => {
    renderPoint({ disabled: true });

    // Le groupe de champs est désactivé : les champs et le bouton qu'il contient le sont aussi.
    expect(latitude().matches(':disabled')).toBe(true);
    expect(longitude().matches(':disabled')).toBe(true);
    expect(useButton().matches(':disabled')).toBe(true);
  });
});
