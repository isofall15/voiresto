import { describe, expect, it } from 'vitest';
import {
  IMAGE_MAX_BYTES,
  PASSWORD_MAX_BYTES,
  checkImage,
  checkImageFile,
  coordinatesSchema,
  detectImageType,
  dialCodeSchema,
  e164Schema,
  emailSchema,
  imageBytesSchema,
  imageUploadMetadataSchema,
  latitudeSchema,
  longitudeSchema,
  nationalNumberSchema,
  normalizePhoneInput,
  passwordSchema,
  passwordWithConfirmationSchema,
  phoneNumberSchema,
  phoneNumberSchemaFor,
  slugSchema,
  uuidSchema,
} from '../index';

/** Codes de problème d'un schéma pour une valeur (« custom » : son message est le code). */
function codes(
  schema: {
    safeParse: (value: unknown) => {
      success: boolean;
      error?: { issues: Array<{ code: string; message: string }> };
    };
  },
  value: unknown,
) {
  const result = schema.safeParse(value);
  return result.success
    ? []
    : (result.error?.issues.map((issue) =>
        issue.code === 'custom' ? issue.message : issue.code,
      ) ?? []);
}

describe('emailSchema', () => {
  it('normalise : espaces retirés, minuscules', () => {
    expect(emailSchema.parse('  Awa.Diop@Exemple.SN ')).toBe('awa.diop@exemple.sn');
  });

  it.each([
    '',
    'awa',
    'awa@',
    '@exemple.sn',
    'awa@exemple',
    'awa @exemple.sn',
    'awa@@exemple.sn',
    'a'.repeat(250) + '@x.sn',
    42,
    null,
    undefined,
  ])('refuse %j', (value) => {
    expect(emailSchema.safeParse(value).success).toBe(false);
  });

  it('accepte une adresse de 254 caractères au plus', () => {
    const local = 'a'.repeat(64);
    const domain = `${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(58)}.sn`;
    const email = `${local}@${domain}`;

    expect(email.length).toBeLessThanOrEqual(254);
    expect(emailSchema.safeParse(email).success).toBe(true);
  });
});

describe('téléphone : E.164 et longueurs', () => {
  it.each(['+221771234567', '+33612345678', '+14155552671', '+1234567'])(
    'E.164 accepte %s',
    (value) => {
      expect(e164Schema.parse(value)).toBe(value);
    },
  );

  it('accepte les séparateurs usuels et le préfixe 00, puis normalise', () => {
    expect(e164Schema.parse('+221 77 123 45 67')).toBe('+221771234567');
    expect(e164Schema.parse('(+221) 77-123-45-67')).toBe('+221771234567');
    expect(e164Schema.parse('00221771234567')).toBe('+221771234567');
    expect(normalizePhoneInput(' 00 33 6 12 ')).toBe('+33612');
  });

  it.each([
    '',
    '771234567',
    '+0123456789',
    '+12345',
    '+1234567890123456',
    '+22177abc4567',
    '++221771234567',
    '+221-',
    12,
    null,
  ])('E.164 refuse %j', (value) => {
    expect(e164Schema.safeParse(value).success).toBe(false);
  });

  it('indicatif : 1 à 4 chiffres sans « + », premier chiffre non nul', () => {
    for (const ok of ['1', '33', '221', '1242'])
      expect(dialCodeSchema.safeParse(ok).success).toBe(true);
    for (const bad of ['', '0', '+221', '12345', '22a', '221 ']) {
      // « 221 » avec espace final est rogné : valide ; les autres sont refusés.
      expect(dialCodeSchema.safeParse(bad).success, bad).toBe(bad === '221 ');
    }
  });

  it('numéro national : 4 à 14 chiffres, séparateurs retirés', () => {
    expect(nationalNumberSchema.parse('77 123 45 67')).toBe('771234567');
    for (const bad of ['123', '1'.repeat(15), '77a123456', ''])
      expect(nationalNumberSchema.safeParse(bad).success).toBe(false);
  });

  it('téléphone d’un restaurant : 7 à 15 chiffres au total', () => {
    expect(
      phoneNumberSchema.safeParse({ dialCode: '221', nationalNumber: '771234567' }).success,
    ).toBe(true);
    expect(codes(phoneNumberSchema, { dialCode: '221', nationalNumber: '123' })).toContain(
      'invalid_format',
    );
    expect(codes(phoneNumberSchema, { dialCode: '1', nationalNumber: '1234' })).toContain(
      'total_length',
    );
    expect(
      codes(phoneNumberSchema, { dialCode: '1242', nationalNumber: '12345678901234' }),
    ).toContain('total_length');
  });

  it('applique la longueur nationale propre au pays quand elle est fournie', () => {
    const schema = phoneNumberSchemaFor({ '221': { min: 9, max: 9 } });

    expect(schema.safeParse({ dialCode: '221', nationalNumber: '771234567' }).success).toBe(true);
    expect(codes(schema, { dialCode: '221', nationalNumber: '77123456' })).toContain(
      'country_length',
    );
    expect(codes(schema, { dialCode: '221', nationalNumber: '7712345678' })).toContain(
      'country_length',
    );
    // Un pays sans règle connue garde seulement les bornes générales (aucune longueur n'est inventée).
    expect(schema.safeParse({ dialCode: '33', nationalNumber: '612345678' }).success).toBe(true);
  });

  it('refuse un champ inconnu (schéma strict)', () => {
    expect(
      phoneNumberSchema.safeParse({ dialCode: '221', nationalNumber: '771234567', extra: 1 })
        .success,
    ).toBe(false);
  });
});

describe('coordonnées GPS', () => {
  it('accepte des nombres et des chaînes décimales, arrondis à 6 décimales', () => {
    expect(coordinatesSchema.parse({ latitude: 14.6928, longitude: -17.4467 })).toEqual({
      latitude: 14.6928,
      longitude: -17.4467,
    });
    expect(coordinatesSchema.parse({ latitude: '14.69281234', longitude: '-17.4467' })).toEqual({
      latitude: 14.692812,
      longitude: -17.4467,
    });
  });

  it('accepte les bornes exactes', () => {
    for (const [latitude, longitude] of [
      [90, 180],
      [-90, -180],
      [90, -180],
      [-90, 180],
    ]) {
      expect(coordinatesSchema.safeParse({ latitude, longitude }).success).toBe(true);
    }
  });

  it.each([90.000001, -90.000001, 91, 200, 1e6])('latitude hors bornes : %s', (value) => {
    expect(codes(latitudeSchema, value)).toEqual([value < 0 ? 'too_small' : 'too_big']);
  });

  it.each([180.000001, -180.5, 360, 1e6])('longitude hors bornes : %s', (value) => {
    expect(codes(longitudeSchema, value)).toEqual([value < 0 ? 'too_small' : 'too_big']);
  });

  it('une latitude de 120 (latitude et longitude probablement inversées) est refusée', () => {
    expect(coordinatesSchema.safeParse({ latitude: -17.4467, longitude: 14.6928 }).success).toBe(
      true,
    );
    expect(coordinatesSchema.safeParse({ latitude: 120, longitude: 14.6928 }).success).toBe(false);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'refuse %s',
    (value) => {
      expect(latitudeSchema.safeParse(value).success).toBe(false);
    },
  );

  it.each([
    '',
    ' ',
    'abc',
    '1e2',
    '14,69',
    '14.',
    '.5',
    '--5',
    '14.69abc',
    '0x10',
    'NaN',
    'Infinity',
    '1 4',
  ])('refuse la chaîne %j (jamais convertie en 0 ni en nombre approximatif)', (value) => {
    expect(latitudeSchema.safeParse(value).success).toBe(false);
  });

  it('refuse null, undefined, un objet et un booléen', () => {
    for (const value of [null, undefined, {}, [], true])
      expect(latitudeSchema.safeParse(value).success).toBe(false);
  });

  it('refuse le point (0, 0), valeur par défaut d’un GPS en échec', () => {
    expect(codes(coordinatesSchema, { latitude: 0, longitude: 0 })).toContain('null_island');
    expect(coordinatesSchema.safeParse({ latitude: 0, longitude: 0.1 }).success).toBe(true);
  });

  it('refuse un champ manquant ou inconnu', () => {
    expect(coordinatesSchema.safeParse({ latitude: 14.69 }).success).toBe(false);
    expect(
      coordinatesSchema.safeParse({ latitude: 14.69, longitude: -17.44, altitude: 3 }).success,
    ).toBe(false);
  });
});

describe('identifiants', () => {
  it('uuid : accepte un uuid et le normalise en minuscules', () => {
    expect(uuidSchema.parse(' 4B7E9A31-5C2D-4E6F-9A8B-1C3D5E7F9A0B ')).toBe(
      '4b7e9a31-5c2d-4e6f-9a8b-1c3d5e7f9a0b',
    );
  });

  it.each([
    '',
    '12',
    'pas-un-uuid',
    '4b7e9a31-5c2d-4e6f-9a8b-1c3d5e7f9a0',
    '4b7e9a31-5c2d-4e6f-9a8b-1c3d5e7f9a0bb',
    "4b7e9a31-5c2d-4e6f-9a8b-1c3d5e7f9a0b'; drop table x;--",
    12,
    null,
  ])('uuid : refuse %j', (value) => {
    expect(uuidSchema.safeParse(value).success).toBe(false);
  });

  it('slug : minuscules, chiffres, tirets isolés, 3 à 80 caractères', () => {
    expect(slugSchema.parse('Chez-Awa-Dakar')).toBe('chez-awa-dakar');
    for (const bad of [
      'ab',
      '-abc',
      'abc-',
      'a--b',
      'a b c',
      'é-cole',
      'a/b',
      '../etc',
      'x'.repeat(81),
      '',
    ]) {
      expect(slugSchema.safeParse(bad).success, bad).toBe(false);
    }
    expect(slugSchema.safeParse('x'.repeat(80)).success).toBe(true);
  });
});

// Règle du prompt 10 (remplace celle de la phase 9) : 8 caractères au moins, dont une lettre et un chiffre.
// Justification des cinq assertions adaptées (aucune n'est supprimée ni affaiblie sans raison) : le seuil passe de 10 à 8
// caractères et l'exigence d'une lettre et d'un chiffre s'ajoute ; les cas limites sont déplacés autour des nouveaux
// seuils, et le mot de passe de 72 octets exactement reçoit le chiffre désormais exigé.
describe('mot de passe', () => {
  it('accepte un mot de passe long, tel quel (jamais modifié)', () => {
    const password = '  Une phrase de passe très longue 2026  ';

    expect(passwordSchema.parse(password)).toBe(password);
  });

  it('refuse un mot de passe trop court, en donnant le code', () => {
    expect(codes(passwordSchema, 'court')).toContain('too_small');
    expect(codes(passwordSchema, '1234567')).toContain('too_small');
    expect(codes(passwordSchema, 'abcde1')).toContain('too_small');
    // Exactement 8 caractères, avec une lettre et un chiffre : accepté.
    expect(passwordSchema.safeParse('1234567x').success).toBe(true);
    expect(passwordSchema.safeParse('1234567x90').success).toBe(true);
  });

  it('exige au moins une lettre et au moins un chiffre', () => {
    expect(codes(passwordSchema, '98765432')).toContain('no_letter');
    expect(codes(passwordSchema, 'abcdefghij')).toContain('no_digit');
    expect(codes(passwordSchema, 'Une phrase sans chiffre')).toContain('no_digit');
    expect(passwordSchema.safeParse('abcdefg1').success).toBe(true);
    expect(passwordSchema.safeParse('1abcdefg').success).toBe(true);
    // Lettres et chiffres au sens de Supabase Auth (« letters_digits ») : A à Z et 0 à 9.
    expect(codes(passwordSchema, 'éééééééé1')).toContain('no_letter');
  });

  it('limite à 72 octets (pas 72 caractères)', () => {
    expect(passwordSchema.safeParse('a'.repeat(PASSWORD_MAX_BYTES - 2) + 'b1').success).toBe(true);
    expect(codes(passwordSchema, 'a'.repeat(PASSWORD_MAX_BYTES + 1) + 'b')).toContain('too_long');
    // 40 caractères « é » = 80 octets : trop long bien que court en caractères.
    expect(codes(passwordSchema, 'é'.repeat(40))).toContain('too_long');
  });

  it('refuse un seul caractère répété et les mots de passe courants, quelle que soit la casse', () => {
    expect(codes(passwordSchema, 'aaaaaaaaaaaa')).toContain('repeated_character');
    expect(codes(passwordSchema, 'PassWord1')).toContain('too_common');
    expect(codes(passwordSchema, '1234567890')).toContain('too_common');
    expect(codes(passwordSchema, 'AZERTYUIOP')).toContain('too_common');
  });

  it('refuse le nom de la marque suivi de chiffres, ancien comme nouveau', () => {
    expect(codes(passwordSchema, 'Voiresto123')).toContain('too_common');
    expect(codes(passwordSchema, 'Nearesto123')).toContain('too_common');
  });

  it.each([null, undefined, 12345678901, {}, ['x']])('refuse %j', (value) => {
    expect(passwordSchema.safeParse(value).success).toBe(false);
  });

  it('exige la confirmation identique', () => {
    expect(
      passwordWithConfirmationSchema.safeParse({
        password: 'MotDePasse-2026!',
        confirmPassword: 'MotDePasse-2026!',
      }).success,
    ).toBe(true);
    expect(
      codes(passwordWithConfirmationSchema, {
        password: 'MotDePasse-2026!',
        confirmPassword: 'MotDePasse-2025!',
      }),
    ).toContain('mismatch');
    expect(
      passwordWithConfirmationSchema.safeParse({
        password: 'MotDePasse-2026!',
        confirmPassword: 'x',
        extra: 1,
      }).success,
    ).toBe(false);
  });
});

/** Premiers octets réels de chaque format. */
const JPEG = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d];
const WEBP = [0x52, 0x49, 0x46, 0x46, 0x1a, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50];
const text = (value: string) => Array.from(new TextEncoder().encode(value));
const bytes = (values: number[]) => new Uint8Array(values);

describe('images : type réel par signature binaire', () => {
  it.each([
    ['JPEG', JPEG, 'image/jpeg'],
    ['PNG', PNG, 'image/png'],
    ['WebP', WEBP, 'image/webp'],
  ])('reconnaît un %s', (_name, head, mime) => {
    expect(detectImageType(bytes(head))).toBe(mime);
  });

  it.each([
    ['du texte', text('Bonjour, ceci est un texte')],
    ['un SVG', text('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')],
    ['du HTML', text('<!doctype html><script>alert(1)</script>')],
    ['un GIF', text('GIF89a......')],
    [
      'un exécutable Windows',
      [0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00, 0x04, 0x00, 0x00, 0x00],
    ],
    [
      'un exécutable Linux',
      [0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00],
    ],
    ['un script PHP', text('<?php system($_GET["c"]); ?>')],
    ['une archive ZIP', [0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00, 0x08, 0x00, 0x00, 0x00]],
    [
      'un RIFF qui n’est pas du WebP (WAV)',
      [0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45],
    ],
    ['un PNG tronqué', PNG.slice(0, 5)],
    ['un fichier vide', []],
  ])('ne reconnaît pas %s', (_name, head) => {
    expect(detectImageType(bytes(head))).toBeNull();
  });

  it('checkImage : un faux type est refusé même avec une bonne extension et un type annoncé flatteur', () => {
    // « photo.png » annoncé « image/png », mais le contenu est du texte (script, HTML...).
    expect(
      checkImage({
        head: bytes(text('<script>alert(1)</script>')),
        size: 30,
        declaredType: 'image/png',
      }),
    ).toEqual({
      ok: false,
      code: 'unsupported_type',
    });
  });

  it('checkImage : un vrai JPEG annoncé comme PNG est refusé (type falsifié)', () => {
    expect(checkImage({ head: bytes(JPEG), size: 5000, declaredType: 'image/png' })).toEqual({
      ok: false,
      code: 'type_mismatch',
    });
  });

  it('checkImage : accepte un vrai fichier au type annoncé ou sans type annoncé', () => {
    expect(checkImage({ head: bytes(PNG), size: 5000, declaredType: 'image/png' })).toEqual({
      ok: true,
      mimeType: 'image/png',
    });
    expect(checkImage({ head: bytes(WEBP), size: 5000 })).toEqual({
      ok: true,
      mimeType: 'image/webp',
    });
    expect(checkImage({ head: bytes(JPEG), size: 5000, declaredType: 'IMAGE/JPEG' })).toEqual({
      ok: true,
      mimeType: 'image/jpeg',
    });
  });

  it('checkImage : taille vide ou trop grande', () => {
    expect(checkImage({ head: bytes(PNG), size: 0 })).toEqual({ ok: false, code: 'empty' });
    expect(checkImage({ head: bytes(PNG), size: IMAGE_MAX_BYTES + 1 })).toEqual({
      ok: false,
      code: 'too_large',
    });
    expect(checkImage({ head: bytes(PNG), size: IMAGE_MAX_BYTES }).ok).toBe(true);
    expect(checkImage({ head: bytes(PNG), size: 2000, maxBytes: 1000 })).toEqual({
      ok: false,
      code: 'too_large',
    });
  });

  it('checkImageFile : ne lit que les premiers octets d’un fichier reçu', async () => {
    const good = new Blob([bytes([...PNG, ...new Array(100).fill(1)])], { type: 'image/png' });
    expect(await checkImageFile(good)).toEqual({ ok: true, mimeType: 'image/png' });

    const forged = new Blob(['<svg onload=alert(1)>'], { type: 'image/png' });
    expect(await checkImageFile(forged)).toEqual({ ok: false, code: 'unsupported_type' });

    const mismatch = new Blob([bytes([...JPEG, 1, 2, 3])], { type: 'image/webp' });
    expect(await checkImageFile(mismatch)).toEqual({ ok: false, code: 'type_mismatch' });

    expect(await checkImageFile(new Blob([]))).toEqual({ ok: false, code: 'empty' });
  });

  it('imageBytesSchema (synchrone) : porte le code du contrôle', () => {
    expect(imageBytesSchema.safeParse(bytes([...PNG, 1, 2, 3])).success).toBe(true);
    expect(codes(imageBytesSchema, bytes(text('<svg></svg>')))).toContain('unsupported_type');
    expect(codes(imageBytesSchema, new Uint8Array(0))).toContain('empty');
    expect(imageBytesSchema.safeParse('pas des octets').success).toBe(false);
  });

  it('métadonnées d’envoi : types et taille bornés', () => {
    expect(
      imageUploadMetadataSchema.safeParse({ declaredType: 'image/webp', size: 1000 }).success,
    ).toBe(true);
    for (const bad of [
      { declaredType: 'image/svg+xml', size: 1000 },
      { declaredType: 'image/gif', size: 1000 },
      { declaredType: 'text/html', size: 1000 },
      { declaredType: 'image/png', size: 0 },
      { declaredType: 'image/png', size: IMAGE_MAX_BYTES + 1 },
      { declaredType: 'image/png', size: 1.5 },
      { declaredType: 'image/png', size: 1000, nom: 'photo.png' },
    ]) {
      expect(imageUploadMetadataSchema.safeParse(bad).success).toBe(false);
    }
  });
});
