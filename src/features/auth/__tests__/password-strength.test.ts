import { describe, expect, it } from 'vitest';
import { passwordStrength } from '../services/password-strength';

describe('indicateur de solidité du mot de passe', () => {
  it('ne montre rien pour un champ vide', () => {
    expect(passwordStrength('')).toBeNull();
  });

  it.each(['a', 'abc12', 'abcdefg', 'abcdefghij', '12345678', 'password1', 'aaaaaaaa'])(
    '« %s » ne respecte pas la règle : faible',
    (password) => {
      expect(passwordStrength(password)).toBe('weak');
    },
  );

  it.each(['abcdefg1', 'motdepasse2', 'Essai2026'])(
    '« %s » respecte la règle sans plus : moyen',
    (password) => {
      expect(passwordStrength(password)).toBe('medium');
    },
  );

  it.each(['Abcdefgh1-Tres-Long!', 'une phrase de passe 2026', 'Essai-2026-mdp-sûr'])(
    '« %s » cumule des atouts : solide',
    (password) => {
      expect(passwordStrength(password)).toBe('strong');
    },
  );

  it('12 caractères seuls ne suffisent pas à être solide', () => {
    expect(passwordStrength('abcdefghij12')).toBe('medium');
  });

  it('un mot de passe faible l’est même s’il est long (règle non respectée)', () => {
    expect(passwordStrength('abcdefghijklmnopqrstuvwxyz')).toBe('weak');
  });
});
