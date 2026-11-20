import { describe, expect, it } from 'vitest';
import en from '@/messages/en.json';
import fr from '@/messages/fr.json';
import { fieldMessageKey, type FieldMessageKey } from '../services/field-messages';

const FIELDS = ['fullName', 'email', 'phone', 'password', 'confirmPassword', 'inconnu'];
// Codes de Zod, codes personnalisés des schémas serveur, codes du navigateur et codes du service d'authentification.
const CODES = [
  'required',
  'too_small',
  'too_big',
  'too_long',
  'invalid_type',
  'invalid_format',
  'invalid_characters',
  'invalid_email',
  'invalid_phone',
  'phone_dial_required',
  'no_letter',
  'no_digit',
  'repeated_character',
  'too_common',
  'too_weak',
  'mismatch',
  'invalid',
  'unrecognized_keys',
  'code-inconnu',
];

describe('fieldMessageKey', () => {
  it.each([
    ['fullName', 'too_small', 'required'],
    ['fullName', 'too_big', 'fullNameTooLong'],
    ['fullName', 'too_long', 'fullNameTooLong'],
    ['fullName', 'invalid_characters', 'fullNameInvalid'],
    ['email', 'too_small', 'required'],
    ['email', 'invalid_format', 'emailInvalid'],
    ['email', 'invalid_email', 'emailInvalid'],
    ['email', 'invalid', 'emailInvalid'],
    ['phone', 'invalid_format', 'phoneInvalid'],
    ['phone', 'invalid_phone', 'phoneInvalid'],
    ['phone', 'phone_dial_required', 'phoneDialRequired'],
    ['password', 'too_small', 'passwordTooShort'],
    ['password', 'no_letter', 'passwordNoLetter'],
    ['password', 'no_digit', 'passwordNoDigit'],
    ['password', 'too_long', 'passwordTooLong'],
    ['password', 'too_big', 'passwordTooLong'],
    ['password', 'repeated_character', 'passwordRepeated'],
    ['password', 'too_common', 'passwordCommon'],
    ['password', 'too_weak', 'passwordWeak'],
    ['confirmPassword', 'mismatch', 'passwordMismatch'],
    ['password', 'required', 'required'],
    ['email', 'invalid_type', 'required'],
  ] as const)('%s, code « %s » : %s', (field, code, expected) => {
    expect(fieldMessageKey(field, code)).toBe(expected);
  });

  it('un champ ou un code inconnu donne un message générique, jamais une erreur', () => {
    expect(fieldMessageKey('inconnu', 'code-inconnu')).toBe('invalid');
    expect(fieldMessageKey('password', 'code-inconnu')).toBe('invalid');
  });

  it.each(['fr', 'en'] as const)(
    'chaque clé possible a un texte non vide en « %s » (aucun texte manquant à l’écran)',
    (locale) => {
      const messages = (locale === 'fr' ? fr : en).auth.errors.field as Record<string, string>;
      const keys = new Set<FieldMessageKey>();
      for (const field of FIELDS) for (const code of CODES) keys.add(fieldMessageKey(field, code));

      for (const key of keys) {
        expect(messages[key], `clé « ${key} »`).toBeTruthy();
      }
    },
  );
});
