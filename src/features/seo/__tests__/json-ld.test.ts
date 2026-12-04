import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { restaurantSnapshot, service } from '@/features/public-pages/__tests__/snapshot';
import { JsonLd } from '../components/JsonLd';
import { restaurantJsonLd, serializeJsonLd, type RestaurantJsonLdInput } from '../services/json-ld';

const ORIGIN = 'https://www.voiresto.com';
const LINE_SEPARATOR = String.fromCharCode(0x2028);
const PARAGRAPH_SEPARATOR = String.fromCharCode(0x2029);

const input = (patch: Partial<RestaurantJsonLdInput> = {}): RestaurantJsonLdInput => ({
  origin: ORIGIN,
  locale: 'fr',
  restaurant: restaurantSnapshot(),
  position: { latitude: 14.6937, longitude: -17.4441 },
  imageUrl: `${ORIGIN}/fr/restaurants/chez-awa-k3j9x2/share-image?v=55000000`,
  ...patch,
});

describe('données structurées d’un restaurant', () => {
  it('décrit le restaurant : nom, adresse, position, téléphone, horaires, image et menus', () => {
    expect(restaurantJsonLd(input())).toEqual({
      '@context': 'https://schema.org',
      '@type': 'Restaurant',
      '@id': `${ORIGIN}/fr/restaurants/chez-awa-k3j9x2`,
      url: `${ORIGIN}/fr/restaurants/chez-awa-k3j9x2`,
      name: 'Chez Awa',
      description: restaurantSnapshot().description,
      image: `${ORIGIN}/fr/restaurants/chez-awa-k3j9x2/share-image?v=55000000`,
      telephone: '+221771234567',
      address: {
        '@type': 'PostalAddress',
        streetAddress: 'Plateau',
        addressLocality: 'Dakar',
        addressRegion: 'Dakar',
        addressCountry: 'SN',
      },
      geo: { '@type': 'GeoCoordinates', latitude: 14.6937, longitude: -17.4441 },
      openingHoursSpecification: [
        {
          '@type': 'OpeningHoursSpecification',
          dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
          opens: '11:00',
          closes: '15:00',
        },
        {
          '@type': 'OpeningHoursSpecification',
          dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
          opens: '22:00',
          closes: '02:00',
        },
      ],
      hasMenu: `${ORIGIN}/fr/restaurants/chez-awa-k3j9x2/menus`,
    });
  });

  it('omet ce qui manque, sans rien inventer', () => {
    const data = restaurantJsonLd(
      input({
        position: null,
        restaurant: restaurantSnapshot({
          description: null,
          neighborhood: '',
          phoneNumber: '12',
          services: [service('lunch')],
          place: { country: null, region: null, department: null, arrondissement: null, commune: null, locality: null },
        }),
      }),
    );
    expect(data).not.toHaveProperty('description');
    expect(data).not.toHaveProperty('telephone');
    expect(data).not.toHaveProperty('geo');
    expect(data).not.toHaveProperty('openingHoursSpecification');
    expect(data.address).toEqual({ '@type': 'PostalAddress' });
  });

  it('suit la langue de la page pour les adresses et les noms de lieux', () => {
    const data = restaurantJsonLd(
      input({
        locale: 'en',
        restaurant: restaurantSnapshot({ manualLocality: 'Médina' }),
      }),
    );
    expect(data.url).toBe(`${ORIGIN}/en/restaurants/chez-awa-k3j9x2`);
    expect(data.hasMenu).toBe(`${ORIGIN}/en/restaurants/chez-awa-k3j9x2/menus`);
    expect(data.address).toMatchObject({ addressLocality: 'Médina', addressCountry: 'SN' });
  });
});

describe('échappement des données structurées', () => {
  const hostile = {
    name: `</script><script>alert(1)</script> & <!-- ${LINE_SEPARATOR}${PARAGRAPH_SEPARATOR} "guillemets" \\ fin`,
  };

  it('ne laisse aucun caractère capable de fermer ou d’ouvrir une balise', () => {
    const text = serializeJsonLd(hostile);
    for (const character of ['<', '>', '&', LINE_SEPARATOR, PARAGRAPH_SEPARATOR]) expect(text).not.toContain(character);
  });

  it('reste du JSON valide qui se relit à l’identique', () => {
    expect(JSON.parse(serializeJsonLd(hostile))).toEqual(hostile);
    expect(JSON.parse(serializeJsonLd(restaurantJsonLd(input())))).toEqual(restaurantJsonLd(input()));
  });

  it('le bloc rendu par le serveur contient exactement ce texte, sans entités HTML ni balise parasite', () => {
    const html = renderToStaticMarkup(createElement(JsonLd, { data: hostile }));
    expect(html.startsWith('<script type="application/ld+json">')).toBe(true);
    expect(html.endsWith('</script>')).toBe(true);
    expect(html.match(/<\/?script/gi)).toHaveLength(2);
    const body = html.slice('<script type="application/ld+json">'.length, -'</script>'.length);
    expect(body).not.toContain('&quot;');
    expect(JSON.parse(body)).toEqual(hostile);
  });
});
