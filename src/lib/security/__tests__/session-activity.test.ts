import { describe, expect, it } from 'vitest';
import { hmacHex } from '../hash';
import {
  ACTIVITY_REFRESH_INTERVAL_MS,
  ADMIN_IDLE_SECONDS,
  DEFAULT_SESSION_MAX_AGE_DAYS,
  RESTAURATEUR_IDLE_SECONDS,
  decodeActivity,
  encodeActivity,
  evaluateSession,
  idleLimitSecondsFor,
  parseSessionMaxAgeDays,
  sessionMaxAgeSeconds,
  shouldRefreshActivity,
  startActivity,
  touchActivity,
  type SessionActivity,
} from '../session-activity';

const KEY = 'cle-de-signature-d-essai-0123456789abcdef';
const OTHER_KEY = 'une-autre-cle-de-signature-0123456789abcdef';
const USER = '3f8b2d4e-9a1c-4d5b-8e7f-0a1b2c3d4e5f';
const OTHER_USER = '7c2a9e10-5b3d-4f6a-9c8e-1d2f3a4b5c6d';
const T0 = 1_800_000_000_000;
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const MAX_AGE = 30 * 24 * 60 * 60;

const restaurateur = (): SessionActivity => startActivity(USER, ['restaurateur'], T0);
const admin = (): SessionActivity => startActivity(USER, ['admin'], T0);

describe('limite d’inactivité selon le rôle', () => {
  it('restaurateur : 7 jours ; administrateur et superadministrateur : 30 minutes', () => {
    expect(RESTAURATEUR_IDLE_SECONDS).toBe(7 * 24 * 60 * 60);
    expect(ADMIN_IDLE_SECONDS).toBe(30 * 60);
    expect(idleLimitSecondsFor(['restaurateur'])).toBe(RESTAURATEUR_IDLE_SECONDS);
    expect(idleLimitSecondsFor([])).toBe(RESTAURATEUR_IDLE_SECONDS);
    expect(idleLimitSecondsFor(['visitor'])).toBe(RESTAURATEUR_IDLE_SECONDS);
    expect(idleLimitSecondsFor(['admin'])).toBe(ADMIN_IDLE_SECONDS);
    expect(idleLimitSecondsFor(['superadmin'])).toBe(ADMIN_IDLE_SECONDS);
  });

  it('la limite la plus stricte l’emporte quand le compte a plusieurs rôles', () => {
    expect(idleLimitSecondsFor(['restaurateur', 'admin'])).toBe(ADMIN_IDLE_SECONDS);
  });
});

describe('durée absolue maximale configurable', () => {
  it('valeur par défaut : 30 jours', () => {
    expect(DEFAULT_SESSION_MAX_AGE_DAYS).toBe(30);
    expect(parseSessionMaxAgeDays(undefined)).toBe(30);
    expect(sessionMaxAgeSeconds(undefined)).toBe(30 * 24 * 60 * 60);
  });

  it('accepte un entier de 1 à 365 jours (texte de l’environnement ou nombre)', () => {
    expect(parseSessionMaxAgeDays('7')).toBe(7);
    expect(parseSessionMaxAgeDays(' 14 ')).toBe(14);
    expect(parseSessionMaxAgeDays('365')).toBe(365);
    expect(parseSessionMaxAgeDays(1)).toBe(1);
    expect(sessionMaxAgeSeconds('2')).toBe(2 * 24 * 60 * 60);
  });

  it.each(['', '  ', '0', '-3', '366', '1.5', 'abc', '7 jours', 'NaN', 'Infinity', 0, 400, 2.5])(
    '%j est refusé : valeur par défaut',
    (raw) => {
      expect(parseSessionMaxAgeDays(raw)).toBe(30);
    },
  );
});

describe('expiration d’inactivité', () => {
  it('restaurateur : valable à 6 jours 23 h d’inactivité, expirée après 7 jours', () => {
    const activity = restaurateur();

    expect(evaluateSession(activity, T0 + 6 * DAY + 23 * HOUR, { userId: USER, maxAgeSeconds: MAX_AGE * 2 })).toEqual({
      valid: true,
    });
    expect(
      evaluateSession(activity, T0 + 7 * DAY, { userId: USER, maxAgeSeconds: MAX_AGE * 2 }),
    ).toEqual({ valid: true });
    expect(
      evaluateSession(activity, T0 + 7 * DAY + SECOND, { userId: USER, maxAgeSeconds: MAX_AGE * 2 }),
    ).toEqual({ valid: false, reason: 'idle' });
  });

  it('administrateur : valable à 29 minutes d’inactivité, expirée après 30 minutes', () => {
    const activity = admin();

    expect(evaluateSession(activity, T0 + 29 * MINUTE, { userId: USER, maxAgeSeconds: MAX_AGE })).toEqual({
      valid: true,
    });
    expect(evaluateSession(activity, T0 + 30 * MINUTE, { userId: USER, maxAgeSeconds: MAX_AGE })).toEqual({
      valid: true,
    });
    expect(
      evaluateSession(activity, T0 + 30 * MINUTE + SECOND, { userId: USER, maxAgeSeconds: MAX_AGE }),
    ).toEqual({ valid: false, reason: 'idle' });
  });

  it('une activité récente repousse l’expiration (fenêtre glissante)', () => {
    const touched = touchActivity(admin(), T0 + 25 * MINUTE);

    // 40 minutes après le début, mais 15 minutes après la dernière activité.
    expect(evaluateSession(touched, T0 + 40 * MINUTE, { userId: USER, maxAgeSeconds: MAX_AGE })).toEqual({
      valid: true,
    });
    expect(evaluateSession(touched, T0 + 56 * MINUTE, { userId: USER, maxAgeSeconds: MAX_AGE })).toEqual({
      valid: false,
      reason: 'idle',
    });
  });

});

describe('changement de rôle depuis la connexion : il faut se reconnecter', () => {
  it('un restaurateur promu administrateur doit se reconnecter, même s’il vient d’être actif', () => {
    const activity = restaurateur();

    expect(
      evaluateSession(activity, T0 + SECOND, {
        userId: USER,
        roleIdleSeconds: ADMIN_IDLE_SECONDS,
        maxAgeSeconds: MAX_AGE,
      }),
    ).toEqual({ valid: false, reason: 'role_changed' });
  });

  it('un administrateur rétrogradé doit se reconnecter lui aussi', () => {
    expect(
      evaluateSession(admin(), T0 + SECOND, {
        userId: USER,
        roleIdleSeconds: RESTAURATEUR_IDLE_SECONDS,
        maxAgeSeconds: MAX_AGE,
      }),
    ).toEqual({ valid: false, reason: 'role_changed' });
  });

  it('même limite que celle des rôles actuels : la session reste valable', () => {
    expect(
      evaluateSession(admin(), T0 + 10 * MINUTE, {
        userId: USER,
        roleIdleSeconds: ADMIN_IDLE_SECONDS,
        maxAgeSeconds: MAX_AGE,
      }),
    ).toEqual({ valid: true });
    expect(
      evaluateSession(restaurateur(), T0 + 3 * DAY, {
        userId: USER,
        roleIdleSeconds: RESTAURATEUR_IDLE_SECONDS,
        maxAgeSeconds: MAX_AGE,
      }),
    ).toEqual({ valid: true });
  });

  it('sans rôles à comparer (le proxy ne les connaît pas), seule la limite du cookie s’applique', () => {
    expect(evaluateSession(admin(), T0 + 29 * MINUTE, { userId: USER, maxAgeSeconds: MAX_AGE })).toEqual({
      valid: true,
    });
    expect(evaluateSession(admin(), T0 + 31 * MINUTE, { userId: USER, maxAgeSeconds: MAX_AGE })).toEqual({
      valid: false,
      reason: 'idle',
    });
  });
});

describe('durée absolue maximale', () => {
  it('une session trop ancienne expire même si elle est active', () => {
    const active = touchActivity(restaurateur(), T0 + 30 * DAY - MINUTE);

    expect(
      evaluateSession(active, T0 + 30 * DAY, { userId: USER, maxAgeSeconds: MAX_AGE }),
    ).toEqual({ valid: true });
    expect(
      evaluateSession(active, T0 + 30 * DAY + SECOND, { userId: USER, maxAgeSeconds: MAX_AGE }),
    ).toEqual({ valid: false, reason: 'max_age' });
  });

  it('la durée absolue est configurable : trois jours', () => {
    const active = touchActivity(restaurateur(), T0 + 3 * DAY - MINUTE);

    expect(
      evaluateSession(active, T0 + 3 * DAY + SECOND, {
        userId: USER,
        maxAgeSeconds: sessionMaxAgeSeconds('3'),
      }),
    ).toEqual({ valid: false, reason: 'max_age' });
  });
});

describe('cookie absent ou d’un autre compte', () => {
  it('sans cookie d’activité : refus par défaut', () => {
    expect(evaluateSession(null, T0, { userId: USER, maxAgeSeconds: MAX_AGE })).toEqual({
      valid: false,
      reason: 'missing',
    });
  });

  it('le cookie d’un autre compte n’est jamais valable', () => {
    expect(
      evaluateSession(restaurateur(), T0 + SECOND, { userId: OTHER_USER, maxAgeSeconds: MAX_AGE }),
    ).toEqual({ valid: false, reason: 'wrong_user' });
  });
});

describe('renouvellement de l’activité', () => {
  it('n’est écrit que si la dernière écriture date d’au moins une minute', () => {
    const activity = restaurateur();

    expect(ACTIVITY_REFRESH_INTERVAL_MS).toBe(60_000);
    expect(shouldRefreshActivity(activity, T0 + 59_999)).toBe(false);
    expect(shouldRefreshActivity(activity, T0 + 60_000)).toBe(true);
  });

  it('touchActivity ne change ni le compte, ni le début, ni la limite', () => {
    const activity = admin();
    const touched = touchActivity(activity, T0 + 5 * MINUTE);

    expect(touched).toEqual({ ...activity, lastActivity: T0 + 5 * MINUTE });
  });
});

describe('cookie signé', () => {
  it('aller-retour : la valeur lue est celle qui a été écrite', () => {
    const activity = touchActivity(restaurateur(), T0 + 5 * MINUTE);

    expect(decodeActivity(encodeActivity(activity, KEY), KEY, T0 + 6 * MINUTE)).toEqual(activity);
  });

  it('une autre clé de signature : refusé', () => {
    expect(decodeActivity(encodeActivity(restaurateur(), KEY), OTHER_KEY, T0)).toBeNull();
  });

  it('sans clé : refusé (jamais de repli permissif)', () => {
    expect(decodeActivity(encodeActivity(restaurateur(), KEY), '', T0)).toBeNull();
  });

  it('charge utile modifiée (limite d’inactivité allongée, début rajeuni) : refusé', () => {
    const [payload, signature] = encodeActivity(admin(), KEY).split('.') as [string, string];
    const forged = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Record<
      string,
      unknown
    >;
    forged.i = RESTAURATEUR_IDLE_SECONDS;
    const forgedPayload = Buffer.from(JSON.stringify(forged), 'utf8').toString('base64url');

    expect(decodeActivity(`${forgedPayload}.${signature}`, KEY, T0)).toBeNull();
  });

  it('signature modifiée, tronquée ou absente : refusé', () => {
    const token = encodeActivity(restaurateur(), KEY);
    const [payload] = token.split('.') as [string, string];

    expect(decodeActivity(`${token.slice(0, -1)}0`, KEY, T0)).toBeNull();
    expect(decodeActivity(`${payload}.${'0'.repeat(10)}`, KEY, T0)).toBeNull();
    expect(decodeActivity(`${payload}.`, KEY, T0)).toBeNull();
    expect(decodeActivity(payload, KEY, T0)).toBeNull();
  });

  it('une signature produite pour un autre usage de la même clé n’est pas acceptée (préfixe de domaine)', () => {
    // Même charge utile, signée avec le préfixe de la vérification de l’adresse e-mail (autre usage de SECURITY_HMAC_KEY).
    const [payload] = encodeActivity(restaurateur(), KEY).split('.') as [string, string];
    const otherDomain = `${payload}.${hmacHex(KEY, `pending-verification:${payload}`)}`;
    const noDomain = `${payload}.${hmacHex(KEY, payload)}`;

    expect(decodeActivity(otherDomain, KEY, T0)).toBeNull();
    expect(decodeActivity(noDomain, KEY, T0)).toBeNull();
    expect(decodeActivity(`${payload}.${hmacHex(KEY, `session-activity:${payload}`)}`, KEY, T0)).toEqual(
      restaurateur(),
    );
  });

  it.each([undefined, '', '.', '..', 'a.b.c', 'pas-un-cookie', 'e30.e30'])('%j : refusé', (token) => {
    expect(decodeActivity(token, KEY, T0)).toBeNull();
  });

  it.each([
    ['identifiant mal formé', { u: 'pas-un-uuid', s: T0, a: T0, i: 60 }],
    ['champ inconnu', { u: USER, s: T0, a: T0, i: 60, role: 'superadmin' }],
    ['champ manquant', { u: USER, s: T0, a: T0 }],
    ['limite négative', { u: USER, s: T0, a: T0, i: -1 }],
    ['heure non entière', { u: USER, s: T0 + 0.5, a: T0, i: 60 }],
    ['texte à la place d’un nombre', { u: USER, s: 'hier', a: T0, i: 60 }],
  ])('charge utile signée mais invalide (%s) : refusé', (_label, value) => {
    // Signée avec la VRAIE clé et le bon préfixe : seule la validation du contenu peut la refuser.
    const payload = Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
    const token = `${payload}.${hmacHex(KEY, `session-activity:${payload}`)}`;

    expect(decodeActivity(token, KEY, T0)).toBeNull();
  });

  it('une heure dans le futur (au-delà d’une minute de dérive) est refusée', () => {
    const future = { ...restaurateur(), startedAt: T0 + 10 * MINUTE, lastActivity: T0 + 10 * MINUTE };

    expect(decodeActivity(encodeActivity(future, KEY), KEY, T0)).toBeNull();
    expect(decodeActivity(encodeActivity(future, KEY), KEY, T0 + 10 * MINUTE)).toEqual(future);
  });

  it('une dernière activité antérieure au début de la session est refusée', () => {
    const odd = { ...restaurateur(), lastActivity: T0 - MINUTE };

    expect(decodeActivity(encodeActivity(odd, KEY), KEY, T0)).toBeNull();
  });
});
