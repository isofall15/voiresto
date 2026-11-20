import { describe, expect, it } from 'vitest';
import { signUpSchema } from '../schemas/sign-up';
import {
  buildPhone,
  validatePhone,
  validateSignUp,
  type PhoneContext,
  type SignUpValues,
} from '../services/client-rules';

const WITH_LIST: PhoneContext = { dialCode: '', hasDialList: true };
const SENEGAL: PhoneContext = { dialCode: '221', hasDialList: true };

describe('buildPhone : numéro envoyé au serveur', () => {
  it.each([
    ['77 123 45 67', '221', '+221771234567'],
    ['77-123-45-67', '221', '+221771234567'],
    ['(77) 123.45.67', '221', '+221771234567'],
    ['  771234567  ', '221', '+221771234567'],
    ['0102030405', '225', '+2250102030405'],
  ])('« %s » avec l’indicatif %s : %s', (national, dialCode, expected) => {
    expect(buildPhone(national, dialCode)).toBe(expected);
  });

  it.each(['+221 77 123 45 67', '00221771234567', '+33612345678'])(
    'un numéro déjà international (« %s ») est envoyé tel quel, l’indicatif choisi est ignoré',
    (international) => {
      expect(buildPhone(international, '221')).toBe(international);
    },
  );

  it('champ vide : chaîne vide, même avec un indicatif (téléphone facultatif)', () => {
    expect(buildPhone('', '221')).toBe('');
    expect(buildPhone('   ', '221')).toBe('');
  });

  it('sans indicatif choisi : la saisie est envoyée telle quelle', () => {
    expect(buildPhone('771234567', '')).toBe('771234567');
  });
});

describe('validatePhone avec la liste d’indicatifs', () => {
  it('vide : valide, quel que soit l’état de la liste', () => {
    expect(validatePhone('', WITH_LIST)).toBeUndefined();
    expect(validatePhone('', SENEGAL)).toBeUndefined();
  });

  it('un numéro national sans pays choisi demande de choisir le pays', () => {
    expect(validatePhone('771234567', WITH_LIST)).toBe('phone_dial_required');
  });

  it('un numéro international n’a pas besoin du pays', () => {
    expect(validatePhone('+221771234567', WITH_LIST)).toBeUndefined();
    expect(validatePhone('00221771234567', WITH_LIST)).toBeUndefined();
  });

  it('un numéro national avec son pays est valide', () => {
    expect(validatePhone('77 123 45 67', SENEGAL)).toBeUndefined();
  });

  it.each(['12ab', '77x23', '1', '+22'])(
    '« %s » est invalide même avec un pays choisi',
    (value) => {
      expect(validatePhone(value, SENEGAL)).toBe('invalid_phone');
    },
  );

  it('un numéro trop long pour la norme (plus de 15 chiffres au total) est invalide', () => {
    expect(validatePhone('1234567890123', SENEGAL)).toBe('invalid_phone');
  });

  it('sans liste (repli) : champ libre, le « + » est exigé comme avant', () => {
    expect(validatePhone('771234567')).toBe('invalid_phone');
    expect(validatePhone('+221771234567')).toBeUndefined();
    expect(validatePhone('771234567', { dialCode: '', hasDialList: false })).toBe('invalid_phone');
  });
});

describe('le numéro composé par le navigateur est accepté par le schéma du serveur', () => {
  const base: SignUpValues = {
    fullName: 'Awa Diop',
    email: 'awa@exemple.test',
    phone: '',
    password: 'Essai-2026-mdp',
    confirmPassword: 'Essai-2026-mdp',
  };

  it.each([
    ['77 123 45 67', '221'],
    ['0102030405', '225'],
    ['(6) 12 34 56 78', '33'],
  ])('« %s » avec l’indicatif %s : navigateur et serveur sont d’accord', (national, dialCode) => {
    const context: PhoneContext = { dialCode, hasDialList: true };
    const phone = buildPhone(national, dialCode);

    expect(validateSignUp({ ...base, phone: national }, context).phone).toBeUndefined();
    const parsed = signUpSchema.safeParse({ ...base, phone });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.phone).toMatch(/^\+[1-9][0-9]{6,14}$/);
  });

  it('un numéro refusé par le navigateur l’est aussi par le serveur', () => {
    const context: PhoneContext = { dialCode: '221', hasDialList: true };
    const phone = buildPhone('12ab', '221');

    expect(validateSignUp({ ...base, phone: '12ab' }, context).phone).toBe('invalid_phone');
    expect(signUpSchema.safeParse({ ...base, phone }).success).toBe(false);
  });
});
