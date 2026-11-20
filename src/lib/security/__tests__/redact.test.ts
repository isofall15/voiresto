import { describe, expect, it } from 'vitest';
import { REDACTED, isSensitiveKey, redact, scrubString } from '../redact';

// Faux jeton JWT construit à l'exécution : un jeton écrit en clair dans le dépôt serait (à juste titre) signalé par l'analyse
// des secrets, qui ne tolère que les valeurs d'essai.
const base64url = (text: string) => Buffer.from(text).toString('base64url');
const fakeJwt = [
  base64url('{"alg":"HS256"}'),
  base64url('{"sub":"123"}'),
  base64url('signature-essai'),
].join('.');

describe('isSensitiveKey : le nom d’un champ évoque une donnée sensible', () => {
  it.each([
    'email',
    'userEmail',
    'user_email',
    'phone',
    'phoneNumber',
    'whatsapp',
    'password',
    'newPassword',
    'token',
    'accessToken',
    'refresh_token',
    'authorization',
    'cookie',
    'cookies',
    'x-api-key',
    'apiKey',
    'secret',
    'latitude',
    'longitude',
    'lat',
    'lng',
    'ip',
    'clientIp',
    'address',
    'otp',
  ])('%s est sensible', (name) => {
    expect(isSensitiveKey(name)).toBe(true);
  });

  it.each([
    'ipHash',
    'emailHash',
    'userId',
    'requestId',
    'errorId',
    'code',
    'status',
    'route',
    'durationMs',
    'position',
    'name',
    'action',
    'emailCount',
  ])('%s n’est pas sensible (identifiant, empreinte ou donnée neutre)', (name) => {
    expect(isSensitiveKey(name)).toBe(false);
  });
});

describe('scrubString : les valeurs qui ont la forme d’une donnée personnelle', () => {
  it('remplace une adresse e-mail', () => {
    expect(scrubString('échec pour awa.diop+test@exemple.sn depuis le formulaire')).toBe(
      `échec pour ${REDACTED} depuis le formulaire`,
    );
  });

  it('remplace un jeton JWT et un en-tête Bearer', () => {
    const jwt = fakeJwt;
    expect(scrubString(`jeton ${jwt} refusé`)).toBe(`jeton ${REDACTED} refusé`);
    expect(scrubString('Authorization: Bearer abcdefghijklmnop.qrst')).toBe(
      `Authorization: Bearer ${REDACTED}`,
    );
  });

  it('remplace un numéro de téléphone international ou long', () => {
    expect(scrubString('appel de +221 77 123 45 67 reçu')).toBe(`appel de ${REDACTED} reçu`);
    expect(scrubString('numéro 771234567 saisi')).toBe(`numéro ${REDACTED} saisi`);
  });

  it('remplace un couple de coordonnées précises', () => {
    expect(scrubString('position 14.6928, -17.4467 reçue')).toBe(`position ${REDACTED} reçue`);
  });

  it('remplace une clé d’API reconnaissable à son préfixe', () => {
    expect(scrubString('clé sb_secret_essai0123456789abcdef refusée')).toBe(
      `clé ${REDACTED} refusée`,
    );
  });

  it('laisse intact un texte sans donnée personnelle', () => {
    const text = 'restaurant 4f0c suspendu par l’administrateur, version 2.3.1';
    expect(scrubString(text)).toBe(text);
  });
});

describe('redact : copie expurgée d’une valeur quelconque', () => {
  it('remplace les champs sensibles quelle que soit leur valeur, y compris en profondeur', () => {
    const result = redact({
      action: 'login',
      user: { id: 'u1', email: 'awa@exemple.sn', phone: '+221771234567' },
      headers: { cookie: 'sb=abc', authorization: 'Bearer x' },
      location: { latitude: 14.6928, longitude: -17.4467 },
      ipHash: 'a'.repeat(64),
    });

    expect(result).toEqual({
      action: 'login',
      user: { id: 'u1', email: REDACTED, phone: REDACTED },
      headers: { cookie: REDACTED, authorization: REDACTED },
      location: { latitude: REDACTED, longitude: REDACTED },
      ipHash: 'a'.repeat(64),
    });
  });

  it('nettoie aussi les textes libres d’un champ innocent', () => {
    expect(redact({ message: 'compte awa@exemple.sn introuvable' })).toEqual({
      message: `compte ${REDACTED} introuvable`,
    });
  });

  it('garde lisibles les identifiants de corrélation, même numériques (empreinte d’erreur de Next.js)', () => {
    expect(
      redact({ errorId: '3892014471', digest: '1234567890123', requestId: 'req_ab12cd34' }),
    ).toEqual({
      errorId: '3892014471',
      digest: '1234567890123',
      requestId: 'req_ab12cd34',
    });
  });

  it('mais un identifiant de corrélation qui contient une donnée personnelle est nettoyé', () => {
    expect(redact({ errorId: 'awa@exemple.sn' })).toEqual({ errorId: REDACTED });
  });

  it('ne modifie jamais l’original', () => {
    const original = { email: 'awa@exemple.sn', nested: { token: 'secret-123' } };
    redact(original);

    expect(original).toEqual({ email: 'awa@exemple.sn', nested: { token: 'secret-123' } });
  });

  it('expurge un tableau et ne garde que les 50 premiers éléments', () => {
    const result = redact(Array.from({ length: 80 }, (_, index) => ({ email: `${index}@x.sn` })));

    expect(result).toHaveLength(50);
    expect((result as Array<{ email: string }>)[0]).toEqual({ email: REDACTED });
  });

  it('sérialise une erreur (nom, message et trace expurgés)', () => {
    const error = new Error('échec pour awa@exemple.sn');
    const result = redact(error) as { name: string; message: string; stack: string };

    expect(result.name).toBe('Error');
    expect(result.message).toBe(`échec pour ${REDACTED}`);
    expect(result.stack).not.toContain('awa@exemple.sn');
  });

  it('conserve le code et l’empreinte portés par une erreur', () => {
    const error = Object.assign(new Error('x'), { code: '23505', digest: '4242' });

    expect(redact(error)).toMatchObject({ code: '23505', digest: '4242' });
  });

  it('coupe les références circulaires et la profondeur excessive', () => {
    const circular: Record<string, unknown> = { nom: 'a' };
    circular.self = circular;
    expect(redact(circular)).toEqual({ nom: 'a', self: '[circulaire]' });

    let deep: Record<string, unknown> = { fin: 1 };
    for (let level = 0; level < 10; level++) deep = { suite: deep };
    expect(JSON.stringify(redact(deep))).toContain('[profondeur]');
  });

  it('ne renvoie jamais les en-têtes bruts d’une requête', () => {
    expect(redact(new Headers({ cookie: 'sb=abc' }))).toBe(REDACTED);
  });

  it('borne la longueur des textes', () => {
    expect((redact('x'.repeat(5000)) as string).length).toBe(2000);
  });

  it('traite les valeurs simples', () => {
    expect(redact(null)).toBeNull();
    expect(redact(undefined)).toBeUndefined();
    expect(redact(12)).toBe(12);
    expect(redact(true)).toBe(true);
    expect(redact(BigInt(10))).toBe('10');
    expect(redact(new Date('2026-11-20T10:00:00Z'))).toBe('2026-11-20T10:00:00.000Z');
    expect(redact(() => 1)).toBeUndefined();
  });
});
