import { describe, expect, it } from 'vitest';
import {
  APPROXIMATE_COORDINATE_DECIMALS,
  VISITOR_COORDINATE_DECIMALS,
  isValidPosition,
  roundCoordinate,
  roundPosition,
} from '../coordinates';

describe('roundCoordinate : arrondi de la position du visiteur (vie privée et cache)', () => {
  it('arrondit à trois décimales (environ 110 m) par défaut', () => {
    expect(VISITOR_COORDINATE_DECIMALS).toBe(3);
    expect(roundCoordinate(14.693425)).toBe(14.693);
    expect(roundCoordinate(14.6935)).toBe(14.694);
    expect(roundCoordinate(-17.446789)).toBe(-17.447);
  });

  it('deux visiteurs à quelques dizaines de mètres partagent la même valeur (même clé de cache)', () => {
    expect(roundCoordinate(14.69301)).toBe(roundCoordinate(14.69344));
  });

  it('la position approximative (adresse IP) est arrondie à deux décimales (environ 1,1 km)', () => {
    expect(APPROXIMATE_COORDINATE_DECIMALS).toBe(2);
    expect(roundCoordinate(14.69391, APPROXIMATE_COORDINATE_DECIMALS)).toBe(14.69);
    expect(roundCoordinate(-17.4479, APPROXIMATE_COORDINATE_DECIMALS)).toBe(-17.45);
  });

  it('ne produit jamais « -0 » (qui s\'écrirait « -0 » dans une adresse)', () => {
    expect(Object.is(roundCoordinate(-0.0001), 0)).toBe(true);
    expect(String(roundCoordinate(-0.0004))).toBe('0');
  });

  it('une valeur déjà arrondie ne change pas', () => {
    expect(roundCoordinate(14.693)).toBe(14.693);
    expect(roundCoordinate(roundCoordinate(14.693425))).toBe(14.693);
  });

  it('arrondit latitude et longitude ensemble', () => {
    expect(roundPosition({ latitude: 14.693425, longitude: -17.446789 })).toEqual({
      latitude: 14.693,
      longitude: -17.447,
    });
  });
});

describe('isValidPosition', () => {
  it('accepte les bornes et refuse tout ce qui est hors bornes ou non fini', () => {
    expect(isValidPosition({ latitude: 90, longitude: 180 })).toBe(true);
    expect(isValidPosition({ latitude: -90, longitude: -180 })).toBe(true);
    expect(isValidPosition({ latitude: 90.001, longitude: 0 })).toBe(false);
    expect(isValidPosition({ latitude: 0, longitude: -180.5 })).toBe(false);
    expect(isValidPosition({ latitude: Number.NaN, longitude: 0 })).toBe(false);
    expect(isValidPosition({ latitude: 0, longitude: Number.POSITIVE_INFINITY })).toBe(false);
  });
});
