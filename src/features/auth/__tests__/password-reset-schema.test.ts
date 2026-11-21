import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { TURNSTILE_TOKEN_MAX_LENGTH } from '@/lib/security/turnstile';
import {
  changePasswordSchema,
  newPasswordSchema,
  requestPasswordResetSchema,
  resetCodeSchema,
} from '../schemas/password-reset';

/** Problèmes d'une entrée, sous la forme « champ:code » (le code d'une règle personnalisée est son message). */
function problems(schema: z.ZodType, input: unknown): string[] {
  const result = schema.safeParse(input);
  if (result.success) return [];
  return result.error.issues.map(
    (issue) => `${issue.path.join('.')}:${issue.code === 'custom' ? issue.message : issue.code}`,
  );
}

describe('requestPasswordResetSchema : demande d’un code', () => {
  it('normalise l’adresse (espaces retirés, minuscules) et accepte le champ piège vide ou absent', () => {
    const parsed = requestPasswordResetSchema.parse({ email: '  AWA@Exemple.TEST ', website: '' });

    expect(parsed).toEqual({ email: 'awa@exemple.test', website: '' });
    expect(requestPasswordResetSchema.safeParse({ email: 'awa@exemple.test' }).success).toBe(true);
  });

  it('refuse une adresse invalide ou manquante', () => {
    expect(problems(requestPasswordResetSchema, { email: 'pas-une-adresse' })).toEqual([
      'email:invalid_format',
    ]);
    expect(problems(requestPasswordResetSchema, {})).toEqual(['email:invalid_type']);
    expect(problems(requestPasswordResetSchema, { email: '' })).not.toEqual([]);
  });

  it('refuse tout champ inconnu (jamais d’identifiant, de rôle ni d’adresse de redirection venus du navigateur)', () => {
    for (const extra of [
      { userId: 'x' },
      { role: 'admin' },
      { redirectTo: 'https://pirate.test' },
      { locale: 'fr' },
    ]) {
      expect(problems(requestPasswordResetSchema, { email: 'awa@exemple.test', ...extra })).toEqual(
        [`:unrecognized_keys`],
      );
    }
  });

  it('borne le champ piège (200 caractères) et le jeton du défi (2048, non vide)', () => {
    const base = { email: 'awa@exemple.test' };

    expect(
      requestPasswordResetSchema.safeParse({ ...base, website: 'x'.repeat(200) }).success,
    ).toBe(true);
    expect(
      requestPasswordResetSchema.safeParse({ ...base, website: 'x'.repeat(201) }).success,
    ).toBe(false);
    expect(
      requestPasswordResetSchema.safeParse({
        ...base,
        captchaToken: 'x'.repeat(TURNSTILE_TOKEN_MAX_LENGTH),
      }).success,
    ).toBe(true);
    expect(
      requestPasswordResetSchema.safeParse({
        ...base,
        captchaToken: 'x'.repeat(TURNSTILE_TOKEN_MAX_LENGTH + 1),
      }).success,
    ).toBe(false);
    expect(requestPasswordResetSchema.safeParse({ ...base, captchaToken: '' }).success).toBe(false);
  });
});

describe('resetCodeSchema : code à six chiffres', () => {
  it('accepte exactement six chiffres', () => {
    expect(resetCodeSchema.safeParse({ code: '123456' }).success).toBe(true);
  });

  it.each(['12345', '1234567', '12345a', '123 456', '', '١٢٣٤٥٦'])('refuse « %s »', (code) => {
    expect(resetCodeSchema.safeParse({ code }).success).toBe(false);
  });

  it('refuse l’adresse e-mail envoyée avec le code : elle vient du cookie signé, jamais du navigateur', () => {
    expect(problems(resetCodeSchema, { code: '123456', email: 'victime@exemple.test' })).toEqual([
      ':unrecognized_keys',
    ]);
  });
});

describe('newPasswordSchema : nouveau mot de passe après un code valable', () => {
  const valid = { password: 'Essai-2026-mdp', confirmPassword: 'Essai-2026-mdp' };

  it('accepte un mot de passe conforme avec sa confirmation, sans le modifier', () => {
    expect(newPasswordSchema.parse(valid)).toEqual(valid);
    expect(
      newPasswordSchema.parse({ password: '  Essai 2026  ', confirmPassword: '  Essai 2026  ' })
        .password,
    ).toBe('  Essai 2026  ');
  });

  it.each([
    ['court1', 'password:too_small'],
    ['abcdefghij', 'password:no_digit'],
    ['1234567890', 'password:no_letter'],
    ['Aaaaaaaa1'.repeat(10), 'password:too_long'],
  ])('refuse « %s » (mêmes règles qu’à l’inscription)', (password, expected) => {
    expect(problems(newPasswordSchema, { password, confirmPassword: password })).toContain(
      expected,
    );
  });

  it('refuse une confirmation différente, avec le code « mismatch » sur le champ de confirmation', () => {
    expect(problems(newPasswordSchema, { ...valid, confirmPassword: 'Autre-2026-mdp' })).toEqual([
      'confirmPassword:mismatch',
    ]);
  });

  it('refuse tout champ en plus : identifiant, adresse ou code ne viennent jamais du navigateur', () => {
    for (const extra of [
      { userId: 'x' },
      { email: 'a@b.test' },
      { code: '123456' },
      { currentPassword: 'x' },
    ]) {
      expect(problems(newPasswordSchema, { ...valid, ...extra })).toEqual([':unrecognized_keys']);
    }
  });
});

describe('changePasswordSchema : changement depuis « Mon profil »', () => {
  const valid = {
    currentPassword: 'Ancien-2026-mdp',
    password: 'Nouveau-2026-mdp',
    confirmPassword: 'Nouveau-2026-mdp',
  };

  it('accepte le mot de passe actuel, le nouveau et sa confirmation', () => {
    expect(changePasswordSchema.parse(valid)).toEqual(valid);
  });

  it('n’applique AUCUNE règle de solidité au mot de passe actuel (le service décide), seulement sa présence et une taille raisonnable', () => {
    expect(changePasswordSchema.safeParse({ ...valid, currentPassword: 'a' }).success).toBe(true);
    expect(
      changePasswordSchema.safeParse({ ...valid, currentPassword: 'x'.repeat(256) }).success,
    ).toBe(true);
    expect(problems(changePasswordSchema, { ...valid, currentPassword: '' })).toEqual([
      'currentPassword:too_small',
    ]);
    expect(problems(changePasswordSchema, { ...valid, currentPassword: 'x'.repeat(257) })).toEqual([
      'currentPassword:too_big',
    ]);
  });

  it('applique au nouveau mot de passe les règles de l’inscription', () => {
    expect(
      problems(changePasswordSchema, { ...valid, password: 'court1', confirmPassword: 'court1' }),
    ).toContain('password:too_small');
    expect(
      problems(changePasswordSchema, {
        ...valid,
        password: 'abcdefghij',
        confirmPassword: 'abcdefghij',
      }),
    ).toContain('password:no_digit');
  });

  it('refuse un nouveau mot de passe identique à l’ancien, avec le code « same_as_current » sur le champ du nouveau', () => {
    expect(
      problems(changePasswordSchema, {
        currentPassword: 'Nouveau-2026-mdp',
        password: 'Nouveau-2026-mdp',
        confirmPassword: 'Nouveau-2026-mdp',
      }),
    ).toEqual(['password:same_as_current']);
  });

  it('refuse une confirmation différente', () => {
    expect(problems(changePasswordSchema, { ...valid, confirmPassword: 'Autre-2026-mdp' })).toEqual(
      ['confirmPassword:mismatch'],
    );
  });

  it('refuse tout champ en plus (identifiant, adresse, rôle)', () => {
    for (const extra of [{ userId: 'x' }, { email: 'a@b.test' }, { role: 'admin' }]) {
      expect(problems(changePasswordSchema, { ...valid, ...extra })).toEqual([
        ':unrecognized_keys',
      ]);
    }
  });
});
