import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLogSink, type LogEntry } from '@/lib/security/logger';
import { MemoryRateLimiter, type RateLimiter } from '@/lib/security/rate-limit';
import {
  RESTAURATEUR_IDLE_SECONDS,
  SESSION_ACTIVITY_COOKIE,
  decodeActivity,
} from '@/lib/security/session-activity';
import {
  decodePending,
  encodePending,
  PENDING_COOKIE_NAME,
} from '../services/pending-verification';

vi.mock('server-only', () => ({}));

const HMAC_KEY = 'essai-cle-hmac-00000000000000000000000';
const EMAIL = 'awa@exemple.test';
const PASSWORD = 'Essai-2026-mdp';
const CODE = '482916';

// Doubles des services liés à l'environnement : contexte de la requête et limiteur de débit.
let limiter: RateLimiter = new MemoryRateLimiter();
vi.mock('@/lib/security/services', () => ({
  getHmacKey: () => HMAC_KEY,
  getRateLimiter: () => limiter,
  getRequestContext: async () => ({
    requestId: 'req_essai',
    ip: '41.82.10.5',
    ipHash: 'b'.repeat(64),
    origin: null,
    fetchSite: null,
  }),
}));

// Cookies de la requête : une simple table, avec les options du dernier cookie écrit.
const cookieJar = new Map<string, string>();
let lastCookieOptions: Record<string, unknown> = {};
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (cookieJar.has(name) ? { name, value: cookieJar.get(name) } : undefined),
    set: (name: string, value: string, options: Record<string, unknown>) => {
      cookieJar.set(name, value);
      lastCookieOptions = options;
    },
    delete: (name: string) => {
      cookieJar.delete(name);
    },
  }),
}));
vi.mock('@/lib/env/server', () => ({ serverEnv: { APP_ENV: 'local' } }));

// Service d'authentification (Supabase Auth) : trois appels, simulés.
const authClient = {
  signUp: vi.fn(),
  verifyOtp: vi.fn(),
  resend: vi.fn(),
};
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: authClient }) }));

// Rôles du compte qui vient d'être vérifié (lecture de la base, simulée) : la vérification ouvre une session dont la limite
// d'inactivité dépend du rôle.
vi.mock('@/lib/security/identity', () => ({
  loadIdentity: async () => ({ active: true, roles: ['restaurateur'] }),
}));

const auditLog = vi.fn<(entry: Record<string, unknown>) => Promise<boolean>>();
vi.mock('@/lib/security/audit', () => ({ auditLog }));

const { signUpAction } = await import('../actions/sign-up');
const { verifyEmailAction } = await import('../actions/verify-email');
const { resendCodeAction } = await import('../actions/resend-code');

/** Erreur du service d'authentification : son message cite l'adresse et le mot de passe, pour prouver qu'ils ne fuient pas. */
const authError = (status: number, code: string) => ({
  name: 'AuthApiError',
  status,
  code,
  message: `échec pour ${EMAIL} avec ${PASSWORD}`,
});

const validInput = {
  fullName: 'Awa Diop',
  email: EMAIL,
  phone: '+221 77 123 45 67',
  password: PASSWORD,
  confirmPassword: PASSWORD,
};

let logged: LogEntry[];

function pending() {
  return decodePending(cookieJar.get(PENDING_COOKIE_NAME), HMAC_KEY, Date.now());
}

/** Pose le cookie de vérification en cours, envoyé il y a `ageSeconds` secondes. */
function setPending(ageSeconds: number, email = EMAIL) {
  cookieJar.set(
    PENDING_COOKIE_NAME,
    encodePending({ email, sentAt: Date.now() - ageSeconds * 1000 }, HMAC_KEY),
  );
}

beforeEach(() => {
  limiter = new MemoryRateLimiter();
  cookieJar.clear();
  lastCookieOptions = {};
  authClient.signUp.mockReset().mockResolvedValue({ data: {}, error: null });
  authClient.verifyOtp.mockReset().mockResolvedValue({
    data: { user: { id: '00000000-0000-4000-8000-000000000001' }, session: { access_token: 'x' } },
    error: null,
  });
  authClient.resend.mockReset().mockResolvedValue({ data: {}, error: null });
  auditLog.mockReset().mockResolvedValue(true);
  logged = [];
  setLogSink((_level, line) => logged.push(JSON.parse(line) as LogEntry));
});

afterEach(() => {
  // Quel que soit le test : aucune donnée personnelle, aucun mot de passe, aucun code dans les journaux du serveur.
  const text = JSON.stringify(logged);
  for (const secret of [EMAIL, PASSWORD, CODE, 'Awa Diop', '221771234567', '+221 77']) {
    expect(text, `le journal contient « ${secret} »`).not.toContain(secret);
  }
  setLogSink();
});

describe('signUpAction', () => {
  it('crée le compte avec le nom et le téléphone en métadonnées, sans aucun rôle', async () => {
    const result = await signUpAction(validInput);

    expect(result).toEqual({ ok: true, data: { next: 'verify-email' } });
    expect(authClient.signUp).toHaveBeenCalledOnce();
    expect(authClient.signUp).toHaveBeenCalledWith({
      email: EMAIL,
      password: PASSWORD,
      options: { data: { full_name: 'Awa Diop', phone: '+221771234567' } },
    });
  });

  it('la langue des écrans est enregistrée avec le compte (e-mails dans cette langue)', async () => {
    await signUpAction({ ...validInput, locale: 'ar' });

    const call = authClient.signUp.mock.calls[0]?.[0] as { options: { data: object } };
    expect(call.options.data).toEqual({ full_name: 'Awa Diop', phone: '+221771234567', locale: 'ar' });
  });

  it('une langue hors de la liste est refusée : aucun compte créé', async () => {
    const result = await signUpAction({ ...validInput, locale: 'de' as unknown as 'fr' });

    expect(result).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(authClient.signUp).not.toHaveBeenCalled();
  });

  it('sans téléphone : aucune clé « phone » dans les métadonnées', async () => {
    await signUpAction({ ...validInput, phone: '' });

    const call = authClient.signUp.mock.calls[0]?.[0] as { options: { data: object } };
    expect(call.options.data).toEqual({ full_name: 'Awa Diop' });
  });

  it('normalise l’adresse e-mail avant l’envoi (minuscules, sans espaces)', async () => {
    await signUpAction({ ...validInput, email: '  AWA@Exemple.TEST ' });

    expect((authClient.signUp.mock.calls[0]?.[0] as { email: string }).email).toBe(EMAIL);
  });

  it('écrit le cookie de vérification en cours : signé, réservé au serveur, avec l’heure d’envoi', async () => {
    const before = Date.now();
    await signUpAction(validInput);

    const stored = pending();
    expect(stored?.email).toBe(EMAIL);
    expect(stored?.sentAt).toBeGreaterThanOrEqual(before);
    expect(lastCookieOptions).toMatchObject({ httpOnly: true, sameSite: 'lax', path: '/' });
    expect(lastCookieOptions.maxAge).toBe(24 * 60 * 60);
  });

  it('inscrit dans le journal d’audit, sans donnée personnelle', async () => {
    await signUpAction(validInput);

    expect(auditLog).toHaveBeenCalledOnce();
    const entry = auditLog.mock.calls[0]?.[0] ?? {};
    expect(entry).toMatchObject({
      action: 'user.signup_requested',
      resourceType: 'user',
      outcome: 'success',
    });
    expect(JSON.stringify(entry)).not.toContain(EMAIL);
  });

  it('adresse déjà inscrite : MÊME réponse qu’une nouvelle inscription, même cookie (rien n’est révélé)', async () => {
    const fresh = await signUpAction(validInput);
    const freshCookie = pending();
    cookieJar.clear();
    authClient.signUp.mockResolvedValue({ data: {}, error: authError(422, 'user_already_exists') });

    const existing = await signUpAction(validInput);

    expect(existing).toEqual(fresh);
    expect(pending()?.email).toBe(freshCookie?.email);
  });

  it('adresse déjà inscrite (« email_exists ») : même réponse', async () => {
    authClient.signUp.mockResolvedValue({ data: {}, error: authError(422, 'email_exists') });

    expect(await signUpAction(validInput)).toEqual({ ok: true, data: { next: 'verify-email' } });
  });

  it('compte non vérifié qui recommence : le service renvoie le code, la réponse est la même', async () => {
    authClient.signUp.mockResolvedValue({ data: { user: { identities: [{}] } }, error: null });

    expect(await signUpAction(validInput)).toEqual({ ok: true, data: { next: 'verify-email' } });
  });

  it('mot de passe jugé faible par le service : erreur de champ « too_weak »', async () => {
    authClient.signUp.mockResolvedValue({ data: {}, error: authError(422, 'weak_password') });

    const result = await signUpAction(validInput);

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION', fieldErrors: { password: ['too_weak'] } },
    });
    expect(cookieJar.size).toBe(0);
  });

  it('limite du service d’authentification : « RATE_LIMITED » avec un délai', async () => {
    authClient.signUp.mockResolvedValue({
      data: {},
      error: authError(429, 'over_email_send_rate_limit'),
    });

    const result = await signUpAction(validInput);

    expect(result).toMatchObject({ ok: false, error: { code: 'RATE_LIMITED' } });
    expect(result.ok === false && result.error.retryAfterSeconds).toBeGreaterThan(0);
  });

  it('erreur inattendue du service : réponse générique avec identifiant, rien de technique ni de personnel', async () => {
    authClient.signUp.mockResolvedValue({ data: {}, error: authError(500, 'unexpected_failure') });

    const result = await signUpAction(validInput);

    expect(result).toMatchObject({ ok: false, error: { code: 'INTERNAL' } });
    expect(JSON.stringify(result)).not.toContain(EMAIL);
    expect(JSON.stringify(result)).not.toContain(PASSWORD);
    expect(JSON.stringify(result)).not.toContain('unexpected_failure');
    expect(logged.some((line) => line.event === 'request_failed')).toBe(true);
  });

  it('une panne réseau (exception) donne la même réponse générique', async () => {
    authClient.signUp.mockRejectedValue(new Error(`fetch failed pour ${EMAIL}`));

    const result = await signUpAction(validInput);

    expect(result).toMatchObject({ ok: false, error: { code: 'INTERNAL' } });
  });

  it.each([
    ['mots de passe différents', { confirmPassword: 'Autre-2026-mdp' }],
    ['e-mail invalide', { email: 'pas-un-email' }],
    ['rôle dans la saisie (élévation de privilège)', { role: 'superadmin' }],
    ['champ inconnu', { isAdmin: true }],
  ])('%s : refusé par la validation, le service n’est jamais appelé', async (_label, override) => {
    const result = await signUpAction({ ...validInput, ...override });

    expect(result).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(authClient.signUp).not.toHaveBeenCalled();
    expect(cookieJar.size).toBe(0);
  });

  it('les erreurs de validation ne portent que des codes, jamais les valeurs saisies', async () => {
    const result = await signUpAction({
      ...validInput,
      email: 'pas-un-email',
      password: 'court',
      confirmPassword: 'court',
    });

    expect(result.ok).toBe(false);
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain('pas-un-email');
    expect(serialized).not.toContain('court');
  });

  it('limite par adresse e-mail : cinq inscriptions par heure, la sixième est refusée quelle que soit l’IP', async () => {
    for (let attempt = 0; attempt < 5; attempt++) {
      expect((await signUpAction(validInput)).ok).toBe(true);
    }

    const sixth = await signUpAction(validInput);

    expect(sixth).toMatchObject({ ok: false, error: { code: 'RATE_LIMITED' } });
    expect(authClient.signUp).toHaveBeenCalledTimes(5);
  });

  it('limite par adresse IP : dix inscriptions par heure, la onzième est refusée même avec une autre adresse e-mail', async () => {
    for (let attempt = 0; attempt < 10; attempt++) {
      const result = await signUpAction({ ...validInput, email: `awa${attempt}@exemple.test` });
      expect(result.ok, `inscription ${attempt + 1}`).toBe(true);
    }

    const eleventh = await signUpAction({ ...validInput, email: 'autre@exemple.test' });

    expect(eleventh).toMatchObject({ ok: false, error: { code: 'RATE_LIMITED' } });
    expect(authClient.signUp).toHaveBeenCalledTimes(10);
  });

  it('limiteur de débit en panne : l’inscription est refusée (repli fermé)', async () => {
    limiter = {
      consume: () => Promise.reject(new Error('magasin indisponible')),
    };

    const result = await signUpAction(validInput);

    expect(result).toMatchObject({ ok: false, error: { code: 'RATE_LIMITED' } });
    expect(authClient.signUp).not.toHaveBeenCalled();
  });
});

describe('verifyEmailAction', () => {
  it('bon code : adresse vérifiée, cookie effacé, audit avec l’identifiant du compte', async () => {
    setPending(5);

    const result = await verifyEmailAction({ code: CODE });

    expect(result).toEqual({
      ok: true,
      data: { status: 'verified', userId: '00000000-0000-4000-8000-000000000001' },
    });
    expect(authClient.verifyOtp).toHaveBeenCalledWith({
      email: EMAIL,
      token: CODE,
      type: 'signup',
    });
    expect(cookieJar.has(PENDING_COOKIE_NAME)).toBe(false);
    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'user.email_verified',
        resourceId: '00000000-0000-4000-8000-000000000001',
        outcome: 'success',
      }),
    );
  });

  it('bon code : le suivi d’activité de la session est créé (cookie signé, httpOnly, limite de 7 jours)', async () => {
    setPending(5);
    const before = Date.now();

    await verifyEmailAction({ code: CODE });

    // La vérification OUVRE une session : sans ce cookie, la garde la refuserait (politique d'expiration, phase 11).
    const stored = decodeActivity(cookieJar.get(SESSION_ACTIVITY_COOKIE), HMAC_KEY);
    expect(stored).toMatchObject({
      userId: '00000000-0000-4000-8000-000000000001',
      idleLimitSeconds: RESTAURATEUR_IDLE_SECONDS,
    });
    expect(stored?.startedAt).toBeGreaterThanOrEqual(before);
    expect(stored?.lastActivity).toBe(stored?.startedAt);
    expect(lastCookieOptions).toMatchObject({
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 30 * 24 * 60 * 60,
    });
  });

  it('mauvais code : aucune session, donc aucun suivi d’activité', async () => {
    setPending(5);
    authClient.verifyOtp.mockResolvedValue({
      data: { user: null, session: null },
      error: authError(403, 'otp_expired'),
    });

    await verifyEmailAction({ code: CODE });

    expect(cookieJar.has(SESSION_ACTIVITY_COOKIE)).toBe(false);
  });

  it('l’adresse vérifiée vient du cookie signé, jamais de la saisie', async () => {
    setPending(5, 'titulaire@exemple.test');

    await verifyEmailAction({ code: CODE });

    expect((authClient.verifyOtp.mock.calls[0]?.[0] as { email: string }).email).toBe(
      'titulaire@exemple.test',
    );
  });

  it('une adresse envoyée dans la saisie est refusée (champ inconnu)', async () => {
    setPending(5);

    const result = await verifyEmailAction({ code: CODE, email: 'victime@exemple.test' });

    expect(result).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(authClient.verifyOtp).not.toHaveBeenCalled();
  });

  it('sans cookie : « no_pending », le service n’est jamais appelé', async () => {
    const result = await verifyEmailAction({ code: CODE });

    expect(result).toEqual({ ok: true, data: { status: 'no_pending' } });
    expect(authClient.verifyOtp).not.toHaveBeenCalled();
  });

  it('cookie falsifié (autre clé) : « no_pending »', async () => {
    cookieJar.set(
      PENDING_COOKIE_NAME,
      encodePending({ email: 'victime@exemple.test', sentAt: Date.now() }, 'une-autre-cle'),
    );

    expect(await verifyEmailAction({ code: CODE })).toEqual({
      ok: true,
      data: { status: 'no_pending' },
    });
    expect(authClient.verifyOtp).not.toHaveBeenCalled();
  });

  it('mauvais code, envoyé il y a peu : « invalid_code »', async () => {
    setPending(30);
    authClient.verifyOtp.mockResolvedValue({ data: {}, error: authError(403, 'otp_expired') });

    expect(await verifyEmailAction({ code: '000000' })).toEqual({
      ok: true,
      data: { status: 'invalid_code' },
    });
    expect(cookieJar.has(PENDING_COOKIE_NAME)).toBe(true);
  });

  it('code refusé, envoyé il y a plus de dix minutes : « expired_code »', async () => {
    setPending(11 * 60);
    authClient.verifyOtp.mockResolvedValue({ data: {}, error: authError(403, 'otp_expired') });

    expect(await verifyEmailAction({ code: CODE })).toEqual({
      ok: true,
      data: { status: 'expired_code' },
    });
  });

  it('à la limite : encore « invalid_code » à 9 minutes 59, « expired_code » à 10 minutes 01', async () => {
    authClient.verifyOtp.mockResolvedValue({ data: {}, error: authError(403, 'otp_expired') });

    setPending(9 * 60 + 59);
    expect(await verifyEmailAction({ code: CODE })).toMatchObject({
      data: { status: 'invalid_code' },
    });
    limiter = new MemoryRateLimiter();
    setPending(10 * 60 + 1);
    expect(await verifyEmailAction({ code: CODE })).toMatchObject({
      data: { status: 'expired_code' },
    });
  });

  it.each(['', '12345', '1234567', 'abcdef', '123 456', '12345a'])(
    'code mal formé « %s » : refusé par la validation, le service n’est pas appelé',
    async (code) => {
      setPending(5);

      const result = await verifyEmailAction({ code });

      expect(result).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
      expect(authClient.verifyOtp).not.toHaveBeenCalled();
    },
  );

  it('cinq essais erronés puis blocage : le sixième est refusé même avec le bon code', async () => {
    setPending(30);
    authClient.verifyOtp.mockResolvedValue({ data: {}, error: authError(403, 'otp_expired') });

    for (let attempt = 0; attempt < 5; attempt++) {
      const result = await verifyEmailAction({ code: String(100000 + attempt) });
      expect(result, `essai ${attempt + 1}`).toEqual({
        ok: true,
        data: { status: 'invalid_code' },
      });
    }
    authClient.verifyOtp.mockResolvedValue({
      data: { user: { id: 'u' }, session: { access_token: 'x' } },
      error: null,
    });

    const sixth = await verifyEmailAction({ code: CODE });

    expect(sixth).toMatchObject({ ok: false, error: { code: 'RATE_LIMITED' } });
    expect(authClient.verifyOtp).toHaveBeenCalledTimes(5);
    expect(sixth.ok === false && sixth.error.retryAfterSeconds).toBeGreaterThan(0);
  });

  it('le blocage est PAR ADRESSE E-MAIL : une autre adresse n’est pas bloquée', async () => {
    setPending(30);
    authClient.verifyOtp.mockResolvedValue({ data: {}, error: authError(403, 'otp_expired') });
    for (let attempt = 0; attempt < 5; attempt++)
      await verifyEmailAction({ code: String(100000 + attempt) });

    setPending(30, 'autre@exemple.test');
    const other = await verifyEmailAction({ code: '654321' });

    expect(other).toEqual({ ok: true, data: { status: 'invalid_code' } });
  });

  it('limite du service d’authentification : « RATE_LIMITED »', async () => {
    setPending(30);
    authClient.verifyOtp.mockResolvedValue({
      data: {},
      error: authError(429, 'over_request_rate_limit'),
    });

    expect(await verifyEmailAction({ code: CODE })).toMatchObject({
      ok: false,
      error: { code: 'RATE_LIMITED' },
    });
  });

  it('erreur inattendue du service : réponse générique, rien de personnel dans la réponse ni les journaux', async () => {
    setPending(30);
    authClient.verifyOtp.mockResolvedValue({
      data: {},
      error: authError(500, 'unexpected_failure'),
    });

    const result = await verifyEmailAction({ code: CODE });

    expect(result).toMatchObject({ ok: false, error: { code: 'INTERNAL' } });
    expect(JSON.stringify(result)).not.toContain(EMAIL);
  });

  it('succès sans session : erreur interne, le cookie est conservé', async () => {
    setPending(30);
    authClient.verifyOtp.mockResolvedValue({ data: { user: null, session: null }, error: null });

    const result = await verifyEmailAction({ code: CODE });

    expect(result).toMatchObject({ ok: false, error: { code: 'INTERNAL' } });
    expect(cookieJar.has(PENDING_COOKIE_NAME)).toBe(true);
  });
});

describe('resendCodeAction', () => {
  it('sans cookie : « no_pending », aucun envoi', async () => {
    expect(await resendCodeAction({})).toEqual({ ok: true, data: { status: 'no_pending' } });
    expect(authClient.resend).not.toHaveBeenCalled();
  });

  it('avant la fin des 60 secondes : refusé par le serveur avec le temps restant, aucun envoi', async () => {
    setPending(10);

    const result = await resendCodeAction({});

    expect(result).toMatchObject({ ok: false, error: { code: 'RATE_LIMITED' } });
    const wait = result.ok === false ? (result.error.retryAfterSeconds ?? 0) : 0;
    expect(wait).toBeGreaterThanOrEqual(49);
    expect(wait).toBeLessThanOrEqual(50);
    expect(authClient.resend).not.toHaveBeenCalled();
  });

  it('après 60 secondes : renvoie le code à l’adresse du cookie et rafraîchit l’heure d’envoi', async () => {
    setPending(61);
    const before = Date.now();

    const result = await resendCodeAction({});

    expect(result).toEqual({ ok: true, data: { status: 'sent', retryAfterSeconds: 60 } });
    expect(authClient.resend).toHaveBeenCalledWith({ type: 'signup', email: EMAIL });
    expect(pending()?.sentAt).toBeGreaterThanOrEqual(before);
  });

  it('un second renvoi aussitôt après est refusé (délai de 60 secondes imposé par le serveur)', async () => {
    setPending(61);
    await resendCodeAction({});

    const second = await resendCodeAction({});

    expect(second).toMatchObject({ ok: false, error: { code: 'RATE_LIMITED' } });
    expect(authClient.resend).toHaveBeenCalledOnce();
  });

  it('même un cookie vieilli ne permet pas deux renvois en une minute (limite par adresse e-mail)', async () => {
    setPending(61);
    await resendCodeAction({});
    setPending(61);

    const second = await resendCodeAction({});

    expect(second).toMatchObject({ ok: false, error: { code: 'RATE_LIMITED' } });
    expect(authClient.resend).toHaveBeenCalledOnce();
  });

  it('refuse toute entrée : l’adresse ne vient jamais du navigateur', async () => {
    setPending(61);

    const result = await resendCodeAction({ email: 'victime@exemple.test' });

    expect(result).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(authClient.resend).not.toHaveBeenCalled();
  });

  it('limite du service d’authentification : « RATE_LIMITED »', async () => {
    setPending(61);
    authClient.resend.mockResolvedValue({
      data: {},
      error: authError(429, 'over_email_send_rate_limit'),
    });

    expect(await resendCodeAction({})).toMatchObject({
      ok: false,
      error: { code: 'RATE_LIMITED' },
    });
  });

  it('erreur inattendue du service : réponse générique, cookie inchangé', async () => {
    setPending(61);
    const cookieBefore = cookieJar.get(PENDING_COOKIE_NAME);
    authClient.resend.mockResolvedValue({ data: {}, error: authError(500, 'unexpected_failure') });

    expect(await resendCodeAction({})).toMatchObject({ ok: false, error: { code: 'INTERNAL' } });
    expect(cookieJar.get(PENDING_COOKIE_NAME)).toBe(cookieBefore);
  });
});
