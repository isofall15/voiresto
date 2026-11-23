import { describe, expect, it } from 'vitest';
import {
  archiveRestaurantSchema,
  createRestaurantSchema,
  deleteRestaurantSchema,
  restaurantDraftDataSchema,
  saveRestaurantDraftSchema,
  updateRestaurantSchema,
} from '../schemas/restaurant';

const COUNTRY_ID = '11111111-1111-4111-8111-111111111111';
const UNIT_ID = '22222222-2222-4222-8222-222222222222';
const RESTAURANT_ID = '33333333-3333-4333-8333-333333333333';

const valid = {
  name: 'Chez Awa',
  description: 'Cuisine sénégalaise.',
  phoneCountryCode: '221',
  phoneNumber: '77 123 45 67',
  countryId: COUNTRY_ID,
  unitIds: [UNIT_ID],
  manualLocality: '',
  neighborhood: 'Médina',
  latitude: 14.6937,
  longitude: -17.4441,
};

/** Codes de problème par champ, tels que `safeAction` les renvoie. */
function issuesOf(schema: typeof createRestaurantSchema, input: unknown): Record<string, string[]> {
  const parsed = schema.safeParse(input);
  if (parsed.success) return {};
  const result: Record<string, string[]> = {};
  for (const issue of parsed.error.issues) {
    const path = issue.path.join('.') || '_';
    (result[path] ??= []).push(issue.code === 'custom' ? issue.message : issue.code);
  }
  return result;
}

describe('createRestaurantSchema : champs obligatoires du cahier (partie 4.2)', () => {
  it('accepte une fiche complète et la normalise', () => {
    const parsed = createRestaurantSchema.parse({ ...valid, name: '  Chez   Awa ', latitude: '14.6937' });

    expect(parsed).toMatchObject({
      name: 'Chez Awa',
      phoneCountryCode: '221',
      phoneNumber: '771234567',
      countryId: COUNTRY_ID,
      unitIds: [UNIT_ID],
      manualLocality: null,
      neighborhood: 'Médina',
      latitude: 14.6937,
      longitude: -17.4441,
    });
  });

  it.each(['name', 'phoneCountryCode', 'phoneNumber', 'countryId', 'neighborhood', 'latitude', 'longitude'] as const)(
    'refuse une fiche sans « %s »',
    (field) => {
      const input: Record<string, unknown> = { ...valid };
      delete input[field];

      expect(Object.keys(issuesOf(createRestaurantSchema, input))).toContain(field);
    },
  );

  it('la description et la localité saisie sont facultatives', () => {
    const required = Object.fromEntries(
      Object.entries(valid).filter(([key]) => key !== 'description' && key !== 'manualLocality'),
    );

    const parsed = createRestaurantSchema.parse(required);

    expect(parsed.description).toBeNull();
    expect(parsed.manualLocality).toBeNull();
  });

  it('un nom vide ou fait d’espaces est refusé, un nom de plus de 120 caractères aussi', () => {
    expect(issuesOf(createRestaurantSchema, { ...valid, name: '   ' }).name).toBeDefined();
    expect(issuesOf(createRestaurantSchema, { ...valid, name: 'a'.repeat(121) }).name).toBeDefined();
    expect(issuesOf(createRestaurantSchema, { ...valid, name: 'a'.repeat(120) }).name).toBeUndefined();
  });

  it.each(['<script>alert(1)</script>', 'Chez\u0000Awa', 'Awa > Fatou'])(
    'refuse le HTML et les caractères de contrôle dans le nom (« %s »)',
    (name) => {
      expect(issuesOf(createRestaurantSchema, { ...valid, name }).name).toEqual(['invalid_characters']);
    },
  );

  it('la description est du texte brut : 2000 caractères au plus, sauts de ligne permis, jamais de HTML', () => {
    expect(createRestaurantSchema.parse({ ...valid, description: 'Ligne 1\n\n\n\nLigne 2' }).description).toBe(
      'Ligne 1\n\nLigne 2',
    );
    expect(issuesOf(createRestaurantSchema, { ...valid, description: 'a'.repeat(2001) }).description).toBeDefined();
    expect(issuesOf(createRestaurantSchema, { ...valid, description: '<b>gras</b>' }).description).toBeDefined();
  });
});

describe('createRestaurantSchema : indicatif et numéro de téléphone', () => {
  it.each(['', '0221', '22a', '+221', '12345', ' '])('refuse l’indicatif « %s »', (phoneCountryCode) => {
    expect(issuesOf(createRestaurantSchema, { ...valid, phoneCountryCode }).phoneCountryCode).toBeDefined();
  });

  it.each(['1', '33', '221', '1264'])('accepte l’indicatif « %s »', (phoneCountryCode) => {
    expect(
      issuesOf(createRestaurantSchema, { ...valid, phoneCountryCode, phoneNumber: '77123456' }).phoneCountryCode,
    ).toBeUndefined();
  });

  it.each(['', '123', 'abcdefgh', '1'.repeat(15)])('refuse le numéro « %s »', (phoneNumber) => {
    expect(issuesOf(createRestaurantSchema, { ...valid, phoneNumber }).phoneNumber).toBeDefined();
  });

  it('tolère les séparateurs usuels et les retire', () => {
    expect(createRestaurantSchema.parse({ ...valid, phoneNumber: '(77) 123-45.67' }).phoneNumber).toBe('771234567');
  });

  it('refuse un numéro dont la longueur totale (indicatif compris) sort de 7 à 15 chiffres', () => {
    expect(
      issuesOf(createRestaurantSchema, { ...valid, phoneCountryCode: '1', phoneNumber: '12345' }).phoneNumber,
    ).toEqual(['total_length']);
    expect(
      issuesOf(createRestaurantSchema, { ...valid, phoneCountryCode: '1264', phoneNumber: '1'.repeat(12) })
        .phoneNumber,
    ).toEqual(['total_length']);
  });
});

describe('createRestaurantSchema : coordonnées GPS', () => {
  it.each([
    ['latitude', 91],
    ['latitude', -90.5],
    ['longitude', 181],
    ['longitude', -180.1],
    ['latitude', Number.NaN],
    ['latitude', Number.POSITIVE_INFINITY],
    ['longitude', '1e2'],
    ['longitude', 'abc'],
    ['latitude', ''],
  ])('refuse %s = %s', (field, value) => {
    expect(Object.keys(issuesOf(createRestaurantSchema, { ...valid, [field]: value }))).toContain(field);
  });

  it('refuse le point (0, 0) (valeur d’un GPS en échec)', () => {
    expect(issuesOf(createRestaurantSchema, { ...valid, latitude: 0, longitude: 0 }).latitude).toEqual([
      'null_island',
    ]);
  });

  it('accepte les bornes et arrondit à six décimales', () => {
    const parsed = createRestaurantSchema.parse({ ...valid, latitude: 90, longitude: '-17.12345678' });

    expect(parsed.latitude).toBe(90);
    expect(parsed.longitude).toBe(-17.123457);
  });
});

describe('createRestaurantSchema : aucun champ réservé au serveur', () => {
  it.each([
    ['ownerId', COUNTRY_ID],
    ['owner_id', COUNTRY_ID],
    ['status', 'active'],
    ['isPubliclyVisible', true],
    ['is_publicly_visible', true],
    ['slug', 'mon-slug'],
    ['publishedAt', '2026-01-01'],
    ['subscriptionStatus', 'active'],
  ])('un champ « %s » envoyé par le navigateur est refusé, jamais appliqué', (name, value) => {
    const parsed = createRestaurantSchema.safeParse({ ...valid, [name]: value });

    expect(parsed.success).toBe(false);
  });
});

describe('updateRestaurantSchema', () => {
  it('mêmes champs et mêmes validations, plus l’identifiant du restaurant', () => {
    expect(updateRestaurantSchema.parse({ restaurantId: RESTAURANT_ID, ...valid }).restaurantId).toBe(RESTAURANT_ID);
    expect(issuesOf(updateRestaurantSchema as never, { ...valid }).restaurantId).toBeDefined();
    expect(
      issuesOf(updateRestaurantSchema as never, { restaurantId: 'pas-un-uuid', ...valid }).restaurantId,
    ).toBeDefined();
    expect(
      issuesOf(updateRestaurantSchema as never, { restaurantId: RESTAURANT_ID, ...valid, name: '' }).name,
    ).toBeDefined();
  });

  it.each(['status', 'ownerId', 'isPubliclyVisible'])('refuse « %s »', (name) => {
    expect(
      updateRestaurantSchema.safeParse({ restaurantId: RESTAURANT_ID, ...valid, [name]: 'active' }).success,
    ).toBe(false);
  });
});

describe('archivage et suppression : confirmation explicite obligatoire', () => {
  it.each([archiveRestaurantSchema, deleteRestaurantSchema])('exige confirm = true', (schema) => {
    expect(schema.safeParse({ restaurantId: RESTAURANT_ID, confirm: true }).success).toBe(true);
    for (const confirm of [false, 'true', 1, undefined]) {
      expect(schema.safeParse({ restaurantId: RESTAURANT_ID, confirm }).success).toBe(false);
    }
    expect(schema.safeParse({ restaurantId: RESTAURANT_ID }).success).toBe(false);
    expect(schema.safeParse({ restaurantId: RESTAURANT_ID, confirm: true, status: 'active' }).success).toBe(false);
  });
});

describe('brouillon de l’assistant', () => {
  it('accepte des réponses partielles et borne chaque champ', () => {
    expect(restaurantDraftDataSchema.safeParse({}).success).toBe(true);
    expect(restaurantDraftDataSchema.safeParse({ name: 'Chez Awa', unitIds: [UNIT_ID] }).success).toBe(true);
    expect(restaurantDraftDataSchema.safeParse({ name: 'a'.repeat(121) }).success).toBe(false);
    expect(restaurantDraftDataSchema.safeParse({ phoneCountry: 'sn' }).success).toBe(false);
    expect(restaurantDraftDataSchema.safeParse({ countryId: 'pas-un-uuid' }).success).toBe(false);
    expect(restaurantDraftDataSchema.safeParse({ name: '<b>x</b>' }).success).toBe(false);
  });

  it('refuse tout champ inconnu (statut, propriétaire...)', () => {
    expect(restaurantDraftDataSchema.safeParse({ status: 'active' }).success).toBe(false);
    expect(
      saveRestaurantDraftSchema.safeParse({ step: 2, data: {}, ownerId: COUNTRY_ID }).success,
    ).toBe(false);
  });

  it('l’étape va de 1 à 4', () => {
    for (const step of [0, 5, 1.5, '2']) {
      expect(saveRestaurantDraftSchema.safeParse({ step, data: {} }).success).toBe(false);
    }
    expect(saveRestaurantDraftSchema.safeParse({ step: 4, data: {} }).success).toBe(true);
  });
});
