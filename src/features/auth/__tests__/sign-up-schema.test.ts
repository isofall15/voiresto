import { describe, expect, it } from 'vitest';
import { signUpSchema } from '../schemas/sign-up';
import { resendCodeSchema, verifyEmailSchema } from '../schemas/verify-email';
import { validateSignUp, type SignUpValues } from '../services/client-rules';

const VALID: SignUpValues = {
  fullName: 'Awa Diop',
  email: 'awa@exemple.test',
  phone: '',
  password: 'Essai-2026-mdp',
  confirmPassword: 'Essai-2026-mdp',
};

/** Champs en erreur d'après le schéma du SERVEUR (la référence), avec leurs codes de problème. */
function serverProblems(values: Record<string, unknown>): Record<string, string[]> {
  const result = signUpSchema.safeParse(values);
  if (result.success) return {};
  const problems: Record<string, string[]> = {};
  for (const issue of result.error.issues) {
    const field = issue.path.join('.') || '_';
    (problems[field] ??= []).push(issue.code === 'custom' ? issue.message : issue.code);
  }
  return problems;
}

describe('schéma d’inscription (serveur) : cas valides', () => {
  it('accepte les champs obligatoires seuls (téléphone absent)', () => {
    const withoutPhone: Partial<SignUpValues> = { ...VALID };
    delete withoutPhone.phone;

    const result = signUpSchema.parse(withoutPhone);

    expect(result.fullName).toBe('Awa Diop');
    expect(result.email).toBe('awa@exemple.test');
    expect(result.phone).toBeUndefined();
  });

  it.each([
    ['vide', ''],
    ['espaces', '   '],
    ['nul', null],
  ])('téléphone %s : traité comme absent', (_label, phone) => {
    expect(signUpSchema.parse({ ...VALID, phone }).phone).toBeUndefined();
  });

  it.each([
    ['+221771234567', '+221771234567'],
    ['+221 77 123 45 67', '+221771234567'],
    ['00221 77 123 45 67', '+221771234567'],
    ['+33 (6) 12 34 56 78', '+33612345678'],
    ['+1-202-555-0143', '+12025550143'],
  ])('téléphone %s : normalisé en %s', (phone, expected) => {
    expect(signUpSchema.parse({ ...VALID, phone }).phone).toBe(expected);
  });

  it('normalise le nom (espaces superflus) et l’adresse e-mail (minuscules, espaces retirés)', () => {
    const result = signUpSchema.parse({
      ...VALID,
      fullName: '  Awa   \t Diop  ',
      email: '  AWA@Exemple.TEST ',
    });

    expect(result.fullName).toBe('Awa Diop');
    expect(result.email).toBe('awa@exemple.test');
  });

  it.each([
    'Fatou Sow-Ndiaye',
    'José Gómez',
    'فاطمة الزهراء',
    "N'Diaye Oumar",
    'A',
    'a'.repeat(120),
  ])('accepte le nom « %s »', (fullName) => {
    expect(signUpSchema.safeParse({ ...VALID, fullName }).success).toBe(true);
  });

  it('ne modifie jamais le mot de passe (ni espaces coupés, ni normalisation)', () => {
    const password = ' Essai 2026 mdp ';

    expect(signUpSchema.parse({ ...VALID, password, confirmPassword: password }).password).toBe(
      password,
    );
  });
});

describe('schéma d’inscription (serveur) : chaque champ', () => {
  const longPassword = `A1${'é'.repeat(40)}`;

  it.each([
    ['nom vide', { fullName: '' }, 'fullName', 'too_small'],
    ['nom d’espaces', { fullName: '    ' }, 'fullName', 'too_small'],
    ['nom de 121 caractères', { fullName: 'a'.repeat(121) }, 'fullName', 'too_big'],
    [
      'nom avec caractère de contrôle',
      { fullName: 'Awa\u0007Diop' },
      'fullName',
      'invalid_characters',
    ],
    ['nom de type nombre', { fullName: 123 }, 'fullName', 'invalid_type'],
    ['nom absent', { fullName: undefined }, 'fullName', 'invalid_type'],
    ['e-mail sans arobase', { email: 'awa.exemple.test' }, 'email', 'invalid_format'],
    ['e-mail sans domaine', { email: 'awa@' }, 'email', 'invalid_format'],
    ['e-mail avec espace', { email: 'a wa@exemple.test' }, 'email', 'invalid_format'],
    ['e-mail trop long', { email: `${'a'.repeat(250)}@exemple.test` }, 'email', 'too_big'],
    ['e-mail absent', { email: undefined }, 'email', 'invalid_type'],
    ['téléphone sans indicatif', { phone: '771234567' }, 'phone', 'invalid_format'],
    ['téléphone trop court', { phone: '+221771' }, 'phone', 'invalid_format'],
    ['téléphone avec lettres', { phone: '+22177abc4567' }, 'phone', 'invalid_format'],
    ['téléphone de type nombre', { phone: 221771234567 }, 'phone', 'invalid_type'],
    [
      'mot de passe trop court',
      { password: 'Ab1', confirmPassword: 'Ab1' },
      'password',
      'too_small',
    ],
    [
      'mot de passe sans chiffre',
      { password: 'Motdepasse-long', confirmPassword: 'Motdepasse-long' },
      'password',
      'no_digit',
    ],
    [
      'mot de passe sans lettre',
      { password: '12345-67890', confirmPassword: '12345-67890' },
      'password',
      'no_letter',
    ],
    [
      'mot de passe courant',
      { password: 'Password1', confirmPassword: 'Password1' },
      'password',
      'too_common',
    ],
    [
      'mot de passe d’un seul caractère',
      { password: 'aaaaaaaaaa', confirmPassword: 'aaaaaaaaaa' },
      'password',
      'repeated_character',
    ],
    [
      'mot de passe de plus de 72 octets',
      { password: longPassword, confirmPassword: longPassword },
      'password',
      'too_long',
    ],
    [
      'confirmation différente',
      { confirmPassword: 'Autre-2026-mdp' },
      'confirmPassword',
      'mismatch',
    ],
    ['confirmation absente', { confirmPassword: undefined }, 'confirmPassword', 'invalid_type'],
  ])('%s : refusé avec le code « %s » sur « %s »', (_label, override, field, code) => {
    const problems = serverProblems({ ...VALID, ...override });

    expect(problems[field]).toContain(code);
  });

  it('exactement 8 caractères avec une lettre et un chiffre : accepté', () => {
    const password = 'abcdefg1';

    expect(signUpSchema.safeParse({ ...VALID, password, confirmPassword: password }).success).toBe(
      true,
    );
  });
});

describe('schéma d’inscription (serveur) : champs inconnus refusés', () => {
  it.each([
    ['rôle', { role: 'superadmin' }],
    ['rôles', { roles: ['admin'] }],
    ['est administrateur', { isAdmin: true }],
    ['identifiant', { id: '00000000-0000-0000-0000-000000000001' }],
    ['état du compte', { isActive: false }],
    ['langue', { preferredLocale: 'fr' }],
  ])('un champ « %s » est refusé (aucune élévation de rôle par la saisie)', (_label, extra) => {
    const result = signUpSchema.safeParse({ ...VALID, ...extra });

    expect(result.success).toBe(false);
  });
});

describe('validation instantanée du navigateur = schéma du serveur', () => {
  // Une même table de cas : le navigateur (confort) et le serveur (référence) doivent signaler les MÊMES champs.
  const cases: Array<[string, SignUpValues]> = [
    ['valide', VALID],
    ['valide avec téléphone', { ...VALID, phone: '+221 77 123 45 67' }],
    ['nom vide', { ...VALID, fullName: '' }],
    ['nom trop long', { ...VALID, fullName: 'a'.repeat(121) }],
    ['nom avec caractère de contrôle', { ...VALID, fullName: 'Awa\u0007Diop' }],
    ['e-mail invalide', { ...VALID, email: 'awa.exemple.test' }],
    ['e-mail vide', { ...VALID, email: '' }],
    ['téléphone invalide', { ...VALID, phone: '771234567' }],
    ['mot de passe court', { ...VALID, password: 'Ab1', confirmPassword: 'Ab1' }],
    [
      'mot de passe sans chiffre',
      { ...VALID, password: 'Motdepasse-long', confirmPassword: 'Motdepasse-long' },
    ],
    [
      'mot de passe sans lettre',
      { ...VALID, password: '12345-67890', confirmPassword: '12345-67890' },
    ],
    ['mot de passe courant', { ...VALID, password: 'Password1', confirmPassword: 'Password1' }],
    ['mot de passe répété', { ...VALID, password: 'aaaaaaaaaa', confirmPassword: 'aaaaaaaaaa' }],
    ['confirmation différente', { ...VALID, confirmPassword: 'Autre-2026-mdp' }],
  ];

  it.each(cases)('%s', (_label, values) => {
    const client = Object.keys(validateSignUp(values)).sort();
    const server = Object.keys(serverProblems(values)).sort();

    expect(client).toEqual(server);
  });

  it('tout vide : le navigateur demande en plus la confirmation (le serveur ne peut pas distinguer une confirmation vide d’un mot de passe vide identique, déjà refusé)', () => {
    const empty = { fullName: '', email: '', phone: '', password: '', confirmPassword: '' };

    expect(Object.keys(validateSignUp(empty)).sort()).toEqual(
      [...Object.keys(serverProblems(empty)), 'confirmPassword'].sort(),
    );
  });

  it('un séparateur de ligne ou de paragraphe dans le nom est ramené à une simple espace', () => {
    const separator = String.fromCharCode(0x2028);

    expect(signUpSchema.parse({ ...VALID, fullName: `Awa${separator}Diop` }).fullName).toBe(
      'Awa Diop',
    );
  });
});

describe('schémas de vérification', () => {
  it('accepte exactement six chiffres', () => {
    expect(verifyEmailSchema.parse({ code: '012345' })).toEqual({ code: '012345' });
  });

  it.each(['', '12345', '1234567', '12345a', '123 456', ' 123456', '١٢٣٤٥٦', '12.456'])(
    'refuse le code « %s »',
    (code) => {
      expect(verifyEmailSchema.safeParse({ code }).success).toBe(false);
    },
  );

  it('refuse un champ inconnu : l’adresse ne vient jamais du navigateur', () => {
    expect(
      verifyEmailSchema.safeParse({ code: '123456', email: 'victime@exemple.test' }).success,
    ).toBe(false);
  });

  it('le renvoi n’accepte aucune entrée', () => {
    expect(resendCodeSchema.safeParse({}).success).toBe(true);
    expect(resendCodeSchema.safeParse({ email: 'victime@exemple.test' }).success).toBe(false);
  });
});
