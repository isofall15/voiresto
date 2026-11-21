import { describe, expect, it } from 'vitest';
import { signInSchema } from '../schemas/sign-in';

const valid = { email: 'awa@exemple.test', password: 'Essai-2026-mdp', locale: 'fr' as const };

describe('signInSchema : connexion', () => {
  it('accepte une connexion complète, avec ou sans adresse de retour', () => {
    expect(signInSchema.parse(valid)).toEqual(valid);
    expect(signInSchema.parse({ ...valid, returnTo: '/fr/dashboard/profile' }).returnTo).toBe(
      '/fr/dashboard/profile',
    );
  });

  it('normalise l’adresse e-mail : espaces retirés, minuscules', () => {
    expect(signInSchema.parse({ ...valid, email: '  AWA@Exemple.TEST ' }).email).toBe('awa@exemple.test');
  });

  it('ne contrôle PAS la solidité du mot de passe : un ancien compte garde sa règle d’origine', () => {
    for (const password of ['a', '12345', 'aaaaaaaa', 'motdepasse']) {
      expect(signInSchema.safeParse({ ...valid, password }).success, password).toBe(true);
    }
  });

  it('le mot de passe n’est jamais modifié (espaces et casse conservés)', () => {
    expect(signInSchema.parse({ ...valid, password: '  Mot De Passe  ' }).password).toBe('  Mot De Passe  ');
  });

  it.each([
    ['adresse vide', { email: '' }],
    ['adresse sans arobase', { email: 'awa.exemple.test' }],
    ['adresse trop longue', { email: `${'a'.repeat(250)}@exemple.test` }],
    ['mot de passe vide', { password: '' }],
    ['mot de passe énorme (256 caractères au plus)', { password: 'a'.repeat(257) }],
    ['langue inconnue', { locale: 'xx' }],
    ['langue absente', { locale: undefined }],
    ['adresse de retour énorme', { returnTo: 'a'.repeat(201) }],
    ['adresse de retour qui n’est pas un texte', { returnTo: 42 }],
  ])('%s : refusé', (_label, change) => {
    expect(signInSchema.safeParse({ ...valid, ...change }).success).toBe(false);
  });

  it.each(['role', 'userId', 'isActive', 'redirectTo', 'next'])(
    'le champ « %s » est refusé (schéma strict)',
    (name) => {
      expect(signInSchema.safeParse({ ...valid, [name]: 'x' }).success).toBe(false);
    },
  );

  it('l’adresse de retour n’est PAS jugée ici : la liste blanche est appliquée par resolveReturnTo', () => {
    expect(signInSchema.safeParse({ ...valid, returnTo: 'https://evil.example' }).success).toBe(true);
  });
});
