import { describe, expect, it } from 'vitest';
import type { AuthError } from '@supabase/supabase-js';
import fr from '@/messages/fr.json';
import { ValidationError } from '@/lib/security/errors';
import { toAuthFailure } from '../services/auth-errors';
import { fieldMessageKey } from '../services/field-messages';

const authError = (status: number, code: string) =>
  ({ name: 'AuthApiError', status, code, message: 'détail du service' }) as AuthError;

describe('toAuthFailure : erreurs de la récupération du mot de passe', () => {
  it('« same_password » devient une erreur de champ « same_as_current » (nouveau mot de passe identique à l’ancien)', () => {
    const failure = toAuthFailure(authError(422, 'same_password'));

    expect(failure).toBeInstanceOf(ValidationError);
    expect((failure as ValidationError).fieldErrors).toEqual({ password: ['same_as_current'] });
  });

  it('« weak_password » reste une erreur de champ « too_weak »', () => {
    expect((toAuthFailure(authError(422, 'weak_password')) as ValidationError).fieldErrors).toEqual(
      {
        password: ['too_weak'],
      },
    );
  });

  it('ne laisse jamais passer le message du service', () => {
    expect(toAuthFailure(authError(422, 'same_password')).message).not.toContain(
      'détail du service',
    );
  });
});

describe('fieldMessageKey : messages de la récupération du mot de passe', () => {
  it('« same_as_current » sur le mot de passe : message « différent de l’ancien »', () => {
    expect(fieldMessageKey('password', 'same_as_current')).toBe('passwordSameAsCurrent');
  });

  it('mot de passe actuel : « incorrect » a son message, tout autre problème signale un champ obligatoire', () => {
    expect(fieldMessageKey('currentPassword', 'incorrect')).toBe('currentPasswordIncorrect');
    expect(fieldMessageKey('currentPassword', 'too_small')).toBe('required');
    expect(fieldMessageKey('currentPassword', 'required')).toBe('required');
  });

  it('chaque clé produite par ces correspondances a un texte dans les cinq langues', async () => {
    const keys = [
      fieldMessageKey('password', 'same_as_current'),
      fieldMessageKey('currentPassword', 'incorrect'),
    ];
    for (const locale of ['fr', 'en', 'es', 'pt', 'ar']) {
      const messages = (await import(`@/messages/${locale}.json`)).default as typeof fr;
      for (const key of keys) {
        const text = (messages.auth.errors.field as Record<string, string>)[key];
        expect(text, `${locale} : auth.errors.field.${key}`).toBeTruthy();
      }
    }
  });
});
