import { describe, expect, it } from 'vitest';
import { searchParamsSchema, MAX_CURSOR_LENGTH } from '../schemas/search';

const UUID = '4a1f0000-0000-4000-8000-000000000001';
// Un nom est toujours accompagné d'une zone dans ces tests (un nom seul est refusé : voir « critères »).
const SCOPE = { country: UUID };
const parse = (params: Record<string, string>) => searchParamsSchema.safeParse(params);
const codes = (params: Record<string, string>) => {
  const result = parse(params);
  return result.success ? [] : result.error.issues.map((issue) => issue.message);
};

describe('searchParamsSchema : paramètres de GET /api/search', () => {
  describe('position : arrondie à trois décimales', () => {
    it('accepte lat et lng et les ARRONDIT (la position précise ne va pas plus loin)', () => {
      const result = parse({ lat: '14.693425', lng: '-17.446789' });

      expect(result.success && result.data).toMatchObject({ lat: 14.693, lng: -17.447 });
    });

    it('accepte les bornes extrêmes', () => {
      expect(parse({ lat: '90', lng: '180' }).success).toBe(true);
      expect(parse({ lat: '-90', lng: '-180' }).success).toBe(true);
    });

    it.each([
      ['latitude hors bornes', { lat: '90.5', lng: '10' }],
      ['longitude hors bornes', { lat: '10', lng: '181' }],
      ['latitude non numérique', { lat: 'abc', lng: '10' }],
      ['écriture scientifique', { lat: '1e1', lng: '10' }],
      ['NaN', { lat: 'NaN', lng: '10' }],
      ['infini', { lat: 'Infinity', lng: '10' }],
      ['vide', { lat: '', lng: '10' }],
      ['trop de décimales', { lat: '14.1234567890123', lng: '10' }],
      ['virgule décimale', { lat: '14,693', lng: '10' }],
    ])('refuse : %s', (_label, params) => {
      expect(parse(params).success).toBe(false);
    });

    it('lat sans lng (ou l\'inverse) est refusé', () => {
      expect(codes({ lat: '14.693' })).toContain('position_incomplete');
      expect(codes({ lng: '-17.447' })).toContain('position_incomplete');
    });

    it('le point (0, 0), valeur d\'un GPS en échec, est refusé', () => {
      expect(codes({ lat: '0', lng: '0' })).toContain('null_island');
      expect(parse({ lat: '0', lng: '10' }).success).toBe(true);
    });
  });

  describe('critères : au moins un, jamais la liste complète de la plateforme', () => {
    it('aucun critère : refusé', () => {
      expect(codes({})).toContain('criterion_required');
      expect(codes({ limit: '5' })).toContain('criterion_required');
      expect(codes({ cursor: 'abc.def' })).toContain('criterion_required');
    });

    it('une ZONE ou une POSITION suffisent ; le nom les précise sans les remplacer', () => {
      expect(parse({ country: UUID }).success).toBe(true);
      expect(parse({ q: 'chez', country: UUID }).success).toBe(true);
      expect(parse({ q: 'chez', lat: '14.693', lng: '-17.447' }).success).toBe(true);
      expect(parse({ area: UUID }).success).toBe(true);
      expect(parse({ lat: '14.693', lng: '-17.447' }).success).toBe(true);
      expect(parse({ origin: 'ip' }).success).toBe(true);
    });

    it('un nom SEUL est refusé : il obligerait la base à trier des dizaines de milliers de restaurants', () => {
      expect(codes({ q: 'chez' })).toContain('scope_required');
      expect(codes({ q: 'chez', limit: '5' })).toContain('scope_required');
    });

    it('le quartier n\'a de sens que dans une zone choisie', () => {
      expect(codes({ country: UUID, neighborhood: 'Plateau' })).toContain('area_required');
      expect(parse({ area: UUID, neighborhood: 'Plateau' }).success).toBe(true);
    });

    it('origin=ip exclut les coordonnées fournies par le client (elles viennent des en-têtes de la plateforme)', () => {
      expect(codes({ origin: 'ip', lat: '14.693', lng: '-17.447' })).toContain('origin_conflict');
      expect(parse({ origin: 'autre' }).success).toBe(false);
    });
  });

  describe('nom : trois lettres au moins (index de trigrammes), texte brut', () => {
    it('refuse moins de trois caractères, accepte trois', () => {
      expect(codes({ ...SCOPE, q: 'ab' })).toContain('too_short');
      expect(parse({ ...SCOPE, q: 'kfc' }).success).toBe(true);
    });

    it('normalise les espaces et refuse les caractères interdits (chevrons, contrôle)', () => {
      const ok = parse({ ...SCOPE, q: '  chez   awa  ' });
      expect(ok.success && ok.data.q).toBe('chez awa');
      expect(parse({ ...SCOPE, q: '<script>' }).success).toBe(false);
      expect(parse({ ...SCOPE, q: 'chez\u0000awa' }).success).toBe(false);
    });

    it('refuse un nom de plus de 60 caractères', () => {
      expect(parse({ ...SCOPE, q: 'a'.repeat(61) }).success).toBe(false);
      expect(parse({ ...SCOPE, q: 'a'.repeat(60) }).success).toBe(true);
    });

    it('les caractères spéciaux de LIKE (« % », « _ ») sont acceptés comme du texte : ils sont neutralisés par la base', () => {
      expect(parse({ ...SCOPE, q: '100%_bon' }).success).toBe(true);
    });
  });

  describe('identifiants de zone', () => {
    it('refuse un identifiant qui n\'est pas un uuid', () => {
      expect(parse({ country: 'sn' }).success).toBe(false);
      expect(parse({ area: "1' or '1'='1" }).success).toBe(false);
    });

    it('normalise un uuid en majuscules', () => {
      const result = parse({ country: UUID.toUpperCase() });
      expect(result.success && result.data.country).toBe(UUID);
    });
  });

  describe('taille de page : ramenée à dix, jamais davantage', () => {
    it('une taille supérieure à dix est ramenée à dix', () => {
      for (const limit of ['11', '50', '1000', '999999']) {
        const result = parse({ ...SCOPE, q: 'chez', limit });
        expect(result.success && result.data.limit).toBe(10);
      }
    });

    it('une taille valable est conservée, au moins un', () => {
      const three = parse({ ...SCOPE, q: 'chez', limit: '3' });
      const zero = parse({ ...SCOPE, q: 'chez', limit: '0' });
      expect(three.success && three.data.limit).toBe(3);
      expect(zero.success && zero.data.limit).toBe(1);
    });

    it('une taille qui n\'est pas un entier est refusée', () => {
      for (const limit of ['abc', '-3', '2.5', '1e3', '', '0x10', '9999999']) {
        expect(parse({ ...SCOPE, q: 'chez', limit }).success).toBe(false);
      }
    });
  });

  describe('curseur opaque', () => {
    it('accepte les caractères d\'une valeur signée, refuse le reste et les curseurs démesurés', () => {
      expect(parse({ ...SCOPE, q: 'chez', cursor: 'eyJrIjoxfQ.abc123_-' }).success).toBe(true);
      expect(parse({ ...SCOPE, q: 'chez', cursor: 'a b' }).success).toBe(false);
      expect(parse({ ...SCOPE, q: 'chez', cursor: '<x>' }).success).toBe(false);
      expect(parse({ ...SCOPE, q: 'chez', cursor: 'a'.repeat(MAX_CURSOR_LENGTH + 1) }).success).toBe(false);
      expect(parse({ ...SCOPE, q: 'chez', cursor: '' }).success).toBe(false);
    });
  });

  it('refuse tout paramètre inconnu (pas de contournement du cache avec des adresses uniques)', () => {
    expect(parse({ ...SCOPE, q: 'chez', _: '12345' }).success).toBe(false);
    expect(parse({ ...SCOPE, q: 'chez', utm_source: 'x' }).success).toBe(false);
    expect(parse({ ...SCOPE, q: 'chez', offset: '20' }).success).toBe(false);
  });

  it('refuse un paramètre répété (tableau)', () => {
    expect(searchParamsSchema.safeParse({ ...SCOPE, q: ['chez', 'awa'] }).success).toBe(false);
  });
});
