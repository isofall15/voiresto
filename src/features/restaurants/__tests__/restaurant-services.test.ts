import { describe, expect, it } from 'vitest';
import { mapChainToSlots } from '@/features/geography/services/chain';
import { generateSlug, randomSuffix, slugifyName } from '../services/slug';
import { toRestaurantColumns } from '../services/restaurant-columns';
import {
  OWNER_ARCHIVABLE_STATUSES,
  RESTAURANT_STATUS_VIEW,
  SUBSCRIPTION_STATUS_VIEW,
  canArchiveRestaurant,
  canEditRestaurant,
} from '../services/status';
import { stepOfServerField, toDraftData, validateStep } from '../services/wizard-rules';
import {
  EMPTY_FORM_VALUES,
  RESTAURANT_STATUSES,
  SUBSCRIPTION_STATUSES,
  type RestaurantFormValues,
} from '../types/restaurant';

describe('identifiant d’URL (slug) généré par le serveur', () => {
  it('retire les accents, met en minuscules et sépare par des tirets', () => {
    expect(slugifyName('  Chez Awa & Fils — Médina ')).toBe('chez-awa-fils-medina');
    expect(slugifyName('Café de l’Étoile')).toBe('cafe-de-l-etoile');
  });

  it('respecte le format de la base : minuscules, chiffres, tirets isolés, 3 à 80 caractères', () => {
    const format = /^[a-z0-9]+(-[a-z0-9]+)*$/;
    for (const name of ['Chez Awa', 'A', '  ', '###', 'مطعم عوا', 'x'.repeat(300), 'Maquis 2 Frères', '---a---']) {
      const slug = generateSlug(name);
      expect(slug, name).toMatch(format);
      expect(slug.length).toBeGreaterThanOrEqual(3);
      expect(slug.length).toBeLessThanOrEqual(80);
    }
  });

  it('un nom sans lettre latine (ou trop court) donne « restaurant » suivi du suffixe', () => {
    expect(generateSlug('مطعم عوا', () => 'abc123')).toBe('restaurant-abc123');
    expect(generateSlug('A', () => 'abc123')).toBe('restaurant-abc123');
  });

  it('le suffixe est aléatoire : deux restaurants de même nom n’ont pas le même identifiant', () => {
    const slugs = new Set(Array.from({ length: 200 }, () => generateSlug('Chez Awa')));

    expect(slugs.size).toBe(200);
    expect(randomSuffix()).toMatch(/^[a-z0-9]{6}$/);
  });
});

describe('statuts : couleur ET pictogramme distincts', () => {
  it('chaque statut de restaurant et d’abonnement a une teinte et un pictogramme', () => {
    for (const status of RESTAURANT_STATUSES) expect(RESTAURANT_STATUS_VIEW[status]).toBeDefined();
    for (const status of SUBSCRIPTION_STATUSES) expect(SUBSCRIPTION_STATUS_VIEW[status]).toBeDefined();
  });

  it('les pictogrammes des six statuts de restaurant sont tous différents', () => {
    const icons = RESTAURANT_STATUSES.map((status) => RESTAURANT_STATUS_VIEW[status].icon);

    expect(new Set(icons).size).toBe(icons.length);
  });

  it('un restaurant suspendu ou archivé n’est plus modifiable, les autres le sont', () => {
    expect(RESTAURANT_STATUSES.filter(canEditRestaurant)).toEqual(['draft', 'pending_payment', 'active', 'inactive']);
  });

  it('le propriétaire archive tout sauf un restaurant suspendu ou déjà archivé', () => {
    expect(RESTAURANT_STATUSES.filter(canArchiveRestaurant)).toEqual([...OWNER_ARCHIVABLE_STATUSES]);
    expect(canArchiveRestaurant('suspended')).toBe(false);
    expect(canArchiveRestaurant('archived')).toBe(false);
  });
});

describe('colonnes écrites par le propriétaire', () => {
  const slots = mapChainToSlots(['u1', 'u2'], {
    levels: [
      { id: 'l1', countryId: 'c', depth: 1, code: 'region', hierarchyLevel: 'region', isRequired: true },
      { id: 'l2', countryId: 'c', depth: 2, code: 'locality', hierarchyLevel: 'locality', isRequired: true },
    ],
    units: [
      { id: 'u1', countryId: 'c', parentId: null, levelId: 'l1', isActive: true },
      { id: 'u2', countryId: 'c', parentId: 'u1', levelId: 'l2', isActive: true },
    ],
  });

  it('ne contient que des colonnes ouvertes au propriétaire : jamais statut, visibilité, propriétaire ni dates', () => {
    if (!slots.ok) throw new Error('chaîne inattendue');
    const columns = toRestaurantColumns(
      {
        name: 'Chez Awa',
        description: null,
        phoneCountryCode: '221',
        phoneNumber: '771234567',
        countryId: 'c',
        manualLocality: null,
        neighborhood: 'Médina',
        latitude: 14.69,
        longitude: -17.44,
      },
      slots.slots,
    );

    expect(Object.keys(columns).sort()).toEqual(
      [
        'name', 'description', 'country_id', 'region_id', 'department_id', 'arrondissement_id', 'commune_id',
        'locality_id', 'neighborhood', 'manual_locality', 'phone_country_code', 'phone_number', 'latitude', 'longitude',
      ].sort(),
    );
    expect(columns).toMatchObject({ region_id: 'u1', locality_id: 'u2', department_id: null, commune_id: null });
    for (const reserved of ['status', 'owner_id', 'is_publicly_visible', 'published_at', 'archived_at', 'slug']) {
      expect(columns).not.toHaveProperty(reserved);
    }
  });
});

describe('assistant : validation instantanée du navigateur', () => {
  const complete: RestaurantFormValues = {
    ...EMPTY_FORM_VALUES,
    name: 'Chez Awa',
    phoneCountry: 'SN',
    phoneNumber: '77 123 45 67',
    countryId: 'c1',
    unitIds: ['u1'],
    neighborhood: 'Médina',
    latitude: '14.69',
    longitude: '-17.44',
  };
  const ok = { dialCode: '221', locationComplete: true };

  it('étape 1 : le nom est obligatoire, la description facultative', () => {
    expect(validateStep(1, complete, ok)).toEqual({});
    expect(validateStep(1, { ...complete, name: '  ' }, ok)).toEqual({ name: 'required' });
    expect(validateStep(1, { ...complete, name: 'a'.repeat(121) }, ok)).toEqual({ name: 'too_long' });
    expect(validateStep(1, { ...complete, name: '<b>' }, ok)).toEqual({ name: 'invalid' });
    expect(validateStep(1, { ...complete, description: 'a'.repeat(2001) }, ok)).toEqual({ description: 'too_long' });
  });

  it('étape 2 : indicatif et numéro sont obligatoires', () => {
    expect(validateStep(2, complete, ok)).toEqual({});
    expect(validateStep(2, complete, { ...ok, dialCode: '' })).toEqual({ phone: 'phone_dial_required' });
    expect(validateStep(2, { ...complete, phoneNumber: '' }, ok)).toEqual({ phone: 'required' });
    expect(validateStep(2, { ...complete, phoneNumber: '12' }, ok)).toEqual({ phone: 'invalid_phone' });
    expect(validateStep(2, { ...complete, phoneNumber: 'abc' }, ok)).toEqual({ phone: 'invalid_phone' });
  });

  it('étape 3 : pays, niveaux obligatoires du pays et quartier', () => {
    expect(validateStep(3, complete, ok)).toEqual({});
    expect(validateStep(3, { ...complete, countryId: '' }, ok)).toMatchObject({ countryId: 'required' });
    expect(validateStep(3, complete, { ...ok, locationComplete: false })).toEqual({ countryId: 'levels_incomplete' });
    expect(validateStep(3, { ...complete, neighborhood: ' ' }, ok)).toEqual({ neighborhood: 'required' });
  });

  it('un champ renvoyé en erreur par le serveur ramène à la bonne étape', () => {
    expect(stepOfServerField('name')).toBe(1);
    expect(stepOfServerField('phoneNumber')).toBe(2);
    expect(stepOfServerField('phoneCountryCode')).toBe(2);
    for (const field of ['countryId', 'unitIds.1', 'level.region', 'manualLocality', 'neighborhood']) {
      expect(stepOfServerField(field)).toBe(3);
    }
    expect(stepOfServerField('latitude')).toBe(4);
    expect(stepOfServerField('longitude')).toBe(4);
  });

  it('le brouillon ne garde que du texte saisi (pas de pays de numéro invalide, pas de pays vide)', () => {
    expect(toDraftData(complete)).toMatchObject({ name: 'Chez Awa', phoneCountry: 'SN', countryId: 'c1', unitIds: ['u1'] });
    const empty = toDraftData(EMPTY_FORM_VALUES);
    expect(empty).not.toHaveProperty('phoneCountry');
    expect(empty).not.toHaveProperty('countryId');
  });
});
