import { describe, expect, it } from 'vitest';
import type { AuthError } from '@supabase/supabase-js';
import { ValidationError } from '@/lib/security/errors';
import ar from '@/messages/ar.json';
import en from '@/messages/en.json';
import es from '@/messages/es.json';
import fr from '@/messages/fr.json';
import pt from '@/messages/pt.json';
import { toAuthFailure } from '../services/auth-errors';
import { fieldMessageKey } from '../services/field-messages';

// Un compte protégé par la double authentification ne peut plus changer son mot de passe avec un seul facteur (prompt 20) : le
// service répond « insufficient_aal ». La personne doit comprendre pourquoi, au lieu d'une panne générique.
const error = { name: 'AuthApiError', status: 401, code: 'insufficient_aal', message: 'détail' } as AuthError;

describe('« insufficient_aal » : second facteur exigé', () => {
  it('devient une erreur de champ « second_factor_required »', () => {
    const failure = toAuthFailure(error);

    expect(failure).toBeInstanceOf(ValidationError);
    expect((failure as ValidationError).fieldErrors).toEqual({ password: ['second_factor_required'] });
  });

  it('a son message dans les cinq langues', () => {
    const key = fieldMessageKey('password', 'second_factor_required');

    expect(key).toBe('passwordSecondFactor');
    for (const messages of [fr, en, es, pt, ar]) {
      expect(messages.auth.errors.field).toHaveProperty('passwordSecondFactor');
    }
  });
});
