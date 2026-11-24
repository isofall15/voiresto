import { describe, expect, it } from 'vitest';
import { locationParts, locationText } from '../services/location-text';
import type { PublicRestaurantSnapshot } from '../types/public-pages';

const place = (name: string, translations: Record<string, unknown> = {}) => ({ name, translations });

const base: PublicRestaurantSnapshot = {
  id: '11111111-1111-4111-8111-111111111111',
  slug: 'chez-awa-abc123',
  name: 'Chez Awa',
  description: null,
  timezone: 'Africa/Dakar',
  phoneCountryCode: '221',
  phoneNumber: '771234567',
  neighborhood: 'Plateau',
  manualLocality: null,
  place: {
    country: place('SN', { fr: 'Sénégal', en: 'Senegal', ar: 'السنغال' }),
    region: place('Dakar'),
    department: place('Dakar'),
    arrondissement: place('Dakar Plateau'),
    commune: null,
    locality: null,
  },
  photos: [],
  services: [],
};

describe('localisation en texte', () => {
  it('va du plus fin au plus large, dans la langue de la page, sans répéter un nom', () => {
    expect(locationParts(base, 'fr')).toEqual(['Plateau', 'Dakar Plateau', 'Dakar', 'Sénégal']);
    expect(locationText(base, 'en')).toBe('Plateau, Dakar Plateau, Dakar, Senegal');
  });

  it('un nom absent de la langue demandée se replie sur le nom officiel', () => {
    expect(locationParts({ ...base, place: { ...base.place, country: place('SN', {}) } }, 'pt')).toContain('SN');
  });

  it('la localité saisie à la main est utilisée à défaut de localité du référentiel', () => {
    const manual = { ...base, manualLocality: 'Keur Mbaye Fall' };
    expect(locationParts(manual, 'fr')).toContain('Keur Mbaye Fall');
  });

  it('ignore les parties vides, espaces superflus et casse différente d’un doublon', () => {
    const odd = { ...base, neighborhood: '  Plateau  ', place: { ...base.place, region: place('dakar'), department: place(' Dakar  ') } };
    expect(locationParts(odd, 'fr')).toEqual(['Plateau', 'Dakar Plateau', 'Dakar', 'Sénégal']);
    expect(locationParts({ ...base, neighborhood: '', place: { ...base.place, arrondissement: null } }, 'fr')).toEqual(['Dakar', 'Sénégal']);
  });

  it('utilise la virgule arabe en arabe', () => {
    expect(locationText(base, 'ar')).toBe('Plateau، Dakar Plateau، Dakar، السنغال');
  });
});
