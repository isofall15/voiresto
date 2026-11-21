import { describe, expect, it } from 'vitest';
import { profileUpdateSchema } from '../schemas/profile';

const valid = { fullName: 'Awa Diop', phone: '+221771234567', preferredLocale: 'fr' as const };

describe('profileUpdateSchema : champs acceptés', () => {
  it('accepte un profil complet', () => {
    expect(profileUpdateSchema.parse(valid)).toEqual(valid);
  });

  it('réduit les espaces du nom (même normalisation que l’inscription)', () => {
    expect(profileUpdateSchema.parse({ ...valid, fullName: '  Awa    Diop  ' }).fullName).toBe('Awa Diop');
  });

  it('téléphone facultatif : absent, nul ou vide donne « aucun »', () => {
    for (const phone of [undefined, null, '', '   ']) {
      expect(profileUpdateSchema.parse({ ...valid, phone }).phone).toBeUndefined();
    }
  });

  it('téléphone : séparateurs tolérés, résultat au format E.164', () => {
    expect(profileUpdateSchema.parse({ ...valid, phone: '+221 77 123 45 67' }).phone).toBe('+221771234567');
  });

  it.each(['fr', 'en', 'es', 'pt', 'ar'])('langue préférée « %s » : acceptée', (preferredLocale) => {
    expect(profileUpdateSchema.parse({ ...valid, preferredLocale }).preferredLocale).toBe(preferredLocale);
  });
});

describe('profileUpdateSchema : champs refusés', () => {
  it.each([
    ['nom vide', { fullName: '' }],
    ['nom d’espaces', { fullName: '   ' }],
    ['nom trop long', { fullName: 'a'.repeat(121) }],
    ['nom avec caractère de contrôle', { fullName: 'Awa\u0000Diop' }],
    ['nom qui n’est pas un texte', { fullName: 42 }],
    ['téléphone national sans indicatif', { phone: '771234567' }],
    ['téléphone trop court', { phone: '+22177' }],
    ['téléphone avec des lettres', { phone: '+22177abc4567' }],
    ['langue inconnue', { preferredLocale: 'xx' }],
    ['langue en majuscules', { preferredLocale: 'FR' }],
    ['langue absente', { preferredLocale: undefined }],
  ])('%s : refusé', (_label, change) => {
    expect(profileUpdateSchema.safeParse({ ...valid, ...change }).success).toBe(false);
  });

  it('le nom est obligatoire', () => {
    expect(profileUpdateSchema.safeParse({ phone: valid.phone, preferredLocale: 'fr' }).success).toBe(false);
  });
});

describe('profileUpdateSchema : un navigateur ne peut viser que les trois champs modifiables (schéma strict)', () => {
  it.each([
    ['id', '3f8b2d4e-9a1c-4d5b-8e7f-0a1b2c3d4e5f'],
    ['userId', '3f8b2d4e-9a1c-4d5b-8e7f-0a1b2c3d4e5f'],
    ['email', 'autre@exemple.test'],
    ['isActive', true],
    ['is_active', true],
    ['role', 'superadmin'],
    ['roles', ['admin']],
    ['full_name', 'Autre'],
    ['createdAt', '2026-01-01'],
  ])('le champ « %s » est refusé, pas ignoré', (name, value) => {
    const result = profileUpdateSchema.safeParse({ ...valid, [name]: value });

    expect(result.success).toBe(false);
  });
});
