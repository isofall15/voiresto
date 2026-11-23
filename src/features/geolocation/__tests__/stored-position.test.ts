// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  STORED_POSITION_EVENT,
  STORED_POSITION_KEY,
  STORED_POSITION_MAX_AGE_MS,
  clearStoredPosition,
  decodeStoredPosition,
  parseStoredPosition,
  readStoredPositionRaw,
  saveStoredPosition,
  subscribeToStoredPosition,
} from '../services/stored-position';

const NOW = 1_800_000_000_000;
const stored = (patch: Record<string, unknown> = {}) =>
  JSON.stringify({ latitude: 14.693, longitude: -17.447, savedAt: NOW - 60_000, ...patch });

beforeEach(() => window.localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('parseStoredPosition : la dernière position mémorisée, avec sa date', () => {
  it('lit une position valable et la rend arrondie', () => {
    expect(parseStoredPosition(stored({ latitude: 14.69342, longitude: -17.44678 }), NOW)).toEqual({
      latitude: 14.693,
      longitude: -17.447,
      savedAt: NOW - 60_000,
    });
  });

  it('refuse une position de plus de 24 heures (périmée), accepte juste en deçà', () => {
    expect(parseStoredPosition(stored({ savedAt: NOW - STORED_POSITION_MAX_AGE_MS - 1 }), NOW)).toBeNull();
    expect(parseStoredPosition(stored({ savedAt: NOW - STORED_POSITION_MAX_AGE_MS + 1000 }), NOW)).not.toBeNull();
  });

  it('refuse une date dans le futur (horloge déréglée) au-delà d\'une minute de tolérance', () => {
    expect(parseStoredPosition(stored({ savedAt: NOW + 10 * 60_000 }), NOW)).toBeNull();
    expect(parseStoredPosition(stored({ savedAt: NOW + 30_000 }), NOW)).not.toBeNull();
  });

  it.each([
    ['absent', null],
    ['vide', ''],
    ['JSON illisible', '{pas du json'],
    ['pas un objet', '42'],
    ['liste', '[1,2]'],
    ['latitude en texte', stored({ latitude: '14.693' })],
    ['latitude hors bornes', stored({ latitude: 95 })],
    ['longitude hors bornes', stored({ longitude: -200 })],
    ['date absente', JSON.stringify({ latitude: 1, longitude: 1 })],
    ['date non finie', JSON.stringify({ latitude: 1, longitude: 1, savedAt: 'hier' })],
  ])('valeur invalide ou falsifiée (%s) : aucune position', (_label, raw) => {
    expect(parseStoredPosition(raw as string | null, NOW)).toBeNull();
  });

  it('decodeStoredPosition ne contrôle pas l\'âge (le contrôle est fait à la lecture)', () => {
    expect(decodeStoredPosition(stored({ savedAt: 1 }))).not.toBeNull();
  });
});

describe('stockage local : enregistrer, relire, effacer', () => {
  it('enregistre la position ARRONDIE avec la date, et la relit', () => {
    saveStoredPosition({ latitude: 14.693425, longitude: -17.446789 }, NOW);

    const raw = window.localStorage.getItem(STORED_POSITION_KEY);
    expect(JSON.parse(raw ?? '{}')).toEqual({ latitude: 14.693, longitude: -17.447, savedAt: NOW });
    expect(readStoredPositionRaw(NOW + 1000)).toBe(raw);
  });

  it('une position périmée n\'est pas rendue (le texte stocké reste, mais la lecture le refuse)', () => {
    saveStoredPosition({ latitude: 1, longitude: 1 }, NOW);
    expect(readStoredPositionRaw(NOW + STORED_POSITION_MAX_AGE_MS + 1000)).toBeNull();
  });

  it('« Oublier ma position » efface tout', () => {
    saveStoredPosition({ latitude: 1, longitude: 1 }, NOW);
    clearStoredPosition();

    expect(window.localStorage.getItem(STORED_POSITION_KEY)).toBeNull();
    expect(readStoredPositionRaw(NOW)).toBeNull();
  });

  it('prévient les abonnés dans le même onglet à chaque changement', () => {
    const onChange = vi.fn();
    const unsubscribe = subscribeToStoredPosition(onChange);

    saveStoredPosition({ latitude: 1, longitude: 1 }, NOW);
    clearStoredPosition();
    expect(onChange).toHaveBeenCalledTimes(2);

    unsubscribe();
    window.dispatchEvent(new Event(STORED_POSITION_EVENT));
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('un stockage bloqué (navigation privée) ne fait jamais échouer la recherche', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });

    expect(() => saveStoredPosition({ latitude: 1, longitude: 1 }, NOW)).not.toThrow();
    expect(() => clearStoredPosition()).not.toThrow();
    expect(readStoredPositionRaw(NOW)).toBeNull();
  });
});
