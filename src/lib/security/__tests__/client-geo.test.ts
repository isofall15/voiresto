import { describe, expect, it } from 'vitest';
import { readApproximateLocation } from '../client-geo';
import { trustsPlatformHeaders } from '../client-ip';

const VERCEL = { VERCEL: '1' };
const headers = (values: Record<string, string>) => new Headers(values);

const DAKAR = {
  'x-vercel-ip-latitude': '14.6937',
  'x-vercel-ip-longitude': '-17.4441',
  'x-vercel-ip-city': 'Dakar',
  'x-vercel-ip-country': 'SN',
};

describe('readApproximateLocation : en-têtes géographiques de Vercel UNIQUEMENT', () => {
  it('lit la localisation sur Vercel, ARRONDIE à deux décimales (environ 1,1 km)', () => {
    expect(readApproximateLocation(headers(DAKAR), VERCEL)).toEqual({
      latitude: 14.69,
      longitude: -17.44,
      city: 'Dakar',
      country: 'SN',
    });
  });

  it('hors de Vercel (poste, serveur quelconque) : les en-têtes sont falsifiables et ne sont JAMAIS lus', () => {
    expect(readApproximateLocation(headers(DAKAR), {})).toBeNull();
    expect(readApproximateLocation(headers(DAKAR), { VERCEL: '0' })).toBeNull();
    // Le double verrou du serveur de test local ne s'ouvre pas en préproduction ni en production.
    expect(readApproximateLocation(headers(DAKAR), { APP_ENV: 'production', E2E_TRUST_IP_HEADER: '1' })).toBeNull();
  });

  it('serveur de test local (parcours Playwright) : lu seulement avec le double verrou', () => {
    expect(readApproximateLocation(headers(DAKAR), { APP_ENV: 'local', E2E_TRUST_IP_HEADER: '1' })).not.toBeNull();
    expect(readApproximateLocation(headers(DAKAR), { APP_ENV: 'local' })).toBeNull();
    expect(trustsPlatformHeaders({ APP_ENV: 'local', E2E_TRUST_IP_HEADER: '1' })).toBe(true);
    expect(trustsPlatformHeaders({})).toBe(false);
  });

  it('une coordonnée absente, mal formée ou hors bornes donne « aucune localisation » (jamais une valeur inventée)', () => {
    const without = (name: string) => {
      const copy: Record<string, string> = { ...DAKAR };
      delete copy[name];
      return copy;
    };
    expect(readApproximateLocation(headers(without('x-vercel-ip-latitude')), VERCEL)).toBeNull();
    expect(readApproximateLocation(headers(without('x-vercel-ip-longitude')), VERCEL)).toBeNull();
    expect(readApproximateLocation(headers({ ...DAKAR, 'x-vercel-ip-latitude': 'abc' }), VERCEL)).toBeNull();
    expect(readApproximateLocation(headers({ ...DAKAR, 'x-vercel-ip-latitude': '91' }), VERCEL)).toBeNull();
    expect(readApproximateLocation(headers({ ...DAKAR, 'x-vercel-ip-longitude': '181' }), VERCEL)).toBeNull();
    expect(readApproximateLocation(headers({ ...DAKAR, 'x-vercel-ip-longitude': '1e2' }), VERCEL)).toBeNull();
  });

  it('le point (0, 0), valeur de repli d\'une base de géolocalisation, est refusé', () => {
    expect(
      readApproximateLocation(headers({ ...DAKAR, 'x-vercel-ip-latitude': '0', 'x-vercel-ip-longitude': '0' }), VERCEL),
    ).toBeNull();
  });

  it('la ville est décodée (RFC 3986), nettoyée et bornée', () => {
    const city = (value: string) =>
      readApproximateLocation(headers({ ...DAKAR, 'x-vercel-ip-city': value }), VERCEL)?.city;

    expect(city('Saint-Louis')).toBe('Saint-Louis');
    expect(city('Abidjan%20Plateau')).toBe('Abidjan Plateau');
    expect(city('Yaound%C3%A9')).toBe('Yaoundé');
    expect(city('%3Cscript%3Ealert(1)%3C%2Fscript%3E')).toBe('scriptalert(1)/script');
    expect(city('A%00B%0AC')).toBe('ABC');
    expect(city('%E0%A4%A')).toBeNull(); // séquence invalide : pas de ville, pas d'erreur
    expect(city('x'.repeat(200))).toHaveLength(80);
    expect(city('%20%20')).toBeNull();
  });

  it('un code de pays mal formé est ignoré (nul), un code valide est mis en majuscules', () => {
    const country = (value: string) =>
      readApproximateLocation(headers({ ...DAKAR, 'x-vercel-ip-country': value }), VERCEL)?.country;

    expect(country('sn')).toBe('SN');
    expect(country('SEN')).toBeNull();
    expect(country('1X')).toBeNull();
  });
});
