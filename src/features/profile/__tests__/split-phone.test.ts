import { describe, expect, it } from 'vitest';
import { splitPhone, type DialOption } from '../services/split-phone';

const options: DialOption[] = [
  { iso2: 'CA', dialCode: '1', label: 'Canada (+1)' },
  { iso2: 'US', dialCode: '1', label: 'États-Unis (+1)' },
  { iso2: 'FR', dialCode: '33', label: 'France (+33)' },
  { iso2: 'SN', dialCode: '221', label: 'Sénégal (+221)' },
  { iso2: 'ST', dialCode: '239', label: 'Sao Tomé-et-Principe (+239)' },
];

describe('splitPhone : pré-remplissage du formulaire du profil', () => {
  it('découpe un numéro international en pays et numéro national', () => {
    expect(splitPhone('+221771234567', options)).toEqual({ iso2: 'SN', national: '771234567' });
    expect(splitPhone('+33612345678', options)).toEqual({ iso2: 'FR', national: '612345678' });
  });

  it('plusieurs pays partagent un indicatif : le premier de la liste', () => {
    expect(splitPhone('+14155550123', options)).toEqual({ iso2: 'CA', national: '4155550123' });
  });

  it('prend l’indicatif le plus long qui correspond', () => {
    const withShort = [{ iso2: 'XX', dialCode: '22', label: 'Court (+22)' }, ...options];

    expect(splitPhone('+221771234567', withShort).iso2).toBe('SN');
  });

  it('aucun numéro : champs vides', () => {
    expect(splitPhone(null, options)).toEqual({ iso2: '', national: '' });
    expect(splitPhone('', options)).toEqual({ iso2: '', national: '' });
    expect(splitPhone('   ', options)).toEqual({ iso2: '', national: '' });
  });

  it('indicatif inconnu : champ libre, numéro complet conservé avec son « + »', () => {
    expect(splitPhone('+99912345678', options)).toEqual({ iso2: '', national: '+99912345678' });
  });

  it('sans liste de pays : champ libre, numéro complet conservé', () => {
    expect(splitPhone('+221771234567', [])).toEqual({ iso2: '', national: '+221771234567' });
  });

  it('un numéro qui ne commence pas par « + » est laissé tel quel', () => {
    expect(splitPhone('771234567', options)).toEqual({ iso2: '', national: '771234567' });
  });

  it('la découpe est réversible : « + », indicatif, numéro redonne le numéro enregistré', () => {
    for (const phone of ['+221771234567', '+33612345678', '+14155550123', '+23912345']) {
      const { iso2, national } = splitPhone(phone, options);
      const dialCode = options.find((option) => option.iso2 === iso2)?.dialCode ?? '';

      expect(`+${dialCode}${national}`).toBe(phone);
    }
  });
});
