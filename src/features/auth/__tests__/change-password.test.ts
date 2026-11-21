import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UnauthenticatedError } from '@/lib/security/errors';
import { setLogSink, type LogEntry } from '@/lib/security/logger';
import { MemoryRateLimiter, type RateLimiter } from '@/lib/security/rate-limit';

vi.mock('server-only', () => ({}));

const HMAC_KEY = 'essai-cle-hmac-00000000000000000000000';
const EMAIL = 'awa@exemple.test';
const CURRENT = 'Ancien-2026-mdp';
const NEW_PASSWORD = 'Nouveau-2026-mdp';
const USER_ID = '3f8b2d4e-9a1c-4d5b-8e7f-0a1b2c3d4e5f';
const MINUTE = 60_000;

let now = 1_000_000;
let limiter: RateLimiter = new MemoryRateLimiter(() => now);
vi.mock('@/lib/security/services', () => ({
  getHmacKey: () => HMAC_KEY,
  hashWithServerKey: (value: string) => `hash:${value}`,
  getRateLimiter: () => limiter,
  getRequestContext: async () => ({
    requestId: 'req_essai',
    ip: '41.82.10.5',
    ipHash: 'b'.repeat(64),
    origin: null,
    fetchSite: null,
  }),
}));

// Client Supabase DE L'UTILISATEUR (session du navigateur) : identité, changement du mot de passe, révocation des autres sessions.
const calls: string[] = [];
const userAuth = { getUser: vi.fn(), updateUser: vi.fn(), signOut: vi.fn() };
const supabase = { auth: userAuth };

// Client ÉPHÉMÈRE (sans cookie) : contrôle du mot de passe actuel par une connexion, puis révocation de cette session de contrôle.
const probeAuth = { signInWithPassword: vi.fn(), signOut: vi.fn() };
vi.mock('@/lib/supabase/stateless', () => ({ createStatelessClient: () => ({ auth: probeAuth }) }));

const requireUser = vi.fn();
vi.mock('@/lib/security/guards', () => ({
  requireUser,
  requireRole: vi.fn(),
  requirePermission: vi.fn(),
  assertRestaurantOwnership: vi.fn(),
}));

const auditLog = vi.fn<(entry: Record<string, unknown>) => Promise<boolean>>();
vi.mock('@/lib/security/audit', () => ({ auditLog }));

const { changePasswordAction } = await import('../actions/change-password');

const authError = (status: number, code: string) => ({
  name: 'AuthApiError',
  status,
  code,
  message: `échec pour ${EMAIL} avec ${CURRENT} et ${NEW_PASSWORD}`,
});

const input = { currentPassword: CURRENT, password: NEW_PASSWORD, confirmPassword: NEW_PASSWORD };
let logged: LogEntry[];

beforeEach(() => {
  now = 1_000_000;
  limiter = new MemoryRateLimiter(() => now);
  calls.length = 0;
  requireUser.mockReset().mockResolvedValue({ userId: USER_ID, roles: ['restaurateur'], supabase });
  userAuth.getUser.mockReset().mockImplementation(async () => {
    calls.push('getUser');
    return { data: { user: { id: USER_ID, email: EMAIL } }, error: null };
  });
  userAuth.updateUser.mockReset().mockImplementation(async () => {
    calls.push('updateUser');
    return { data: { user: { id: USER_ID } }, error: null };
  });
  userAuth.signOut.mockReset().mockImplementation(async (options?: { scope?: string }) => {
    calls.push(`signOut:${options?.scope}`);
    return { error: null };
  });
  probeAuth.signInWithPassword.mockReset().mockImplementation(async () => {
    calls.push('probe:signIn');
    return { data: { user: { id: USER_ID }, session: { access_token: 'x' } }, error: null };
  });
  probeAuth.signOut.mockReset().mockImplementation(async () => {
    calls.push('probe:signOut');
    return { error: null };
  });
  auditLog.mockReset().mockResolvedValue(true);
  logged = [];
  setLogSink((_level, line) => logged.push(JSON.parse(line) as LogEntry));
});

afterEach(() => {
  // Aucun mot de passe (ancien ou nouveau), aucune adresse e-mail dans les journaux du serveur ni dans l'audit.
  const text = JSON.stringify({ logged, audit: auditLog.mock.calls });
  for (const secret of [EMAIL, CURRENT, NEW_PASSWORD, 'awa@', 'exemple.test']) {
    expect(text, `les journaux ou l’audit contiennent « ${secret} »`).not.toContain(secret);
  }
  setLogSink();
});

describe('changePasswordAction : changement depuis « Mon profil »', () => {
  it('réussite : le mot de passe actuel est contrôlé, le nouveau enregistré, les AUTRES sessions révoquées (dans cet ordre)', async () => {
    const result = await changePasswordAction(input);

    expect(result).toEqual({ ok: true, data: { status: 'changed', userId: USER_ID } });
    // Contrôle avec l'adresse du COMPTE (lue auprès du service), jamais une valeur du navigateur.
    expect(probeAuth.signInWithPassword).toHaveBeenCalledExactlyOnceWith({
      email: EMAIL,
      password: CURRENT,
    });
    expect(userAuth.updateUser).toHaveBeenCalledExactlyOnceWith({ password: NEW_PASSWORD });
    expect(userAuth.signOut).toHaveBeenCalledExactlyOnceWith({ scope: 'others' });
    expect(calls).toEqual([
      'getUser',
      'probe:signIn',
      'probe:signOut',
      'updateUser',
      'signOut:others',
    ]);
  });

  it('la session ouverte pour le contrôle est révoquée tout de suite, et ne touche pas à la session du navigateur', async () => {
    await changePasswordAction(input);

    expect(probeAuth.signOut).toHaveBeenCalledExactlyOnceWith({ scope: 'local' });
    // La session du navigateur n'est révoquée que par « others » : jamais « global » ni « local ».
    expect(userAuth.signOut).not.toHaveBeenCalledWith({ scope: 'global' });
    expect(userAuth.signOut).not.toHaveBeenCalledWith({ scope: 'local' });
  });

  it('écrit « user.password_changed » dans l’audit avec l’acteur et la ressource, sans mot de passe ni adresse', async () => {
    await changePasswordAction(input);

    expect(auditLog).toHaveBeenCalledOnce();
    expect(auditLog.mock.calls[0]?.[0]).toMatchObject({
      action: 'user.password_changed',
      resourceType: 'user',
      resourceId: USER_ID,
      actorId: USER_ID,
      outcome: 'success',
    });
  });

  it('mot de passe actuel INCORRECT : erreur de champ « incorrect », rien n’est modifié, aucune session révoquée, le refus est consigné', async () => {
    probeAuth.signInWithPassword.mockResolvedValue({
      data: { user: null, session: null },
      error: authError(400, 'invalid_credentials'),
    });

    const result = await changePasswordAction(input);

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION', fieldErrors: { currentPassword: ['incorrect'] } },
    });
    expect(userAuth.updateUser).not.toHaveBeenCalled();
    expect(userAuth.signOut).not.toHaveBeenCalled();
    expect(probeAuth.signOut).not.toHaveBeenCalled();
    expect(auditLog).toHaveBeenCalledOnce();
    expect(auditLog.mock.calls[0]?.[0]).toMatchObject({
      action: 'user.password_change_failed',
      resourceId: USER_ID,
      actorId: USER_ID,
      outcome: 'denied',
    });
  });

  it('cinq essais par quinze minutes et par compte : le sixième est refusé MÊME avec le bon mot de passe actuel', async () => {
    probeAuth.signInWithPassword.mockResolvedValue({
      data: { user: null, session: null },
      error: authError(400, 'invalid_credentials'),
    });
    for (let i = 0; i < 5; i++) await changePasswordAction(input);
    probeAuth.signInWithPassword.mockClear();
    probeAuth.signInWithPassword.mockResolvedValue({
      data: { user: { id: USER_ID }, session: { access_token: 'x' } },
      error: null,
    });

    const sixth = await changePasswordAction(input);

    expect(sixth).toMatchObject({ ok: false, error: { code: 'RATE_LIMITED' } });
    if (!sixth.ok) expect(sixth.error.retryAfterSeconds).toBeGreaterThan(0);
    expect(probeAuth.signInWithPassword).not.toHaveBeenCalled();
    expect(userAuth.updateUser).not.toHaveBeenCalled();

    // La limite se libère après quinze minutes.
    now += 16 * MINUTE;
    expect(await changePasswordAction(input)).toMatchObject({ ok: true });
  });

  it('la limite est par compte : un autre compte n’est pas bloqué', async () => {
    probeAuth.signInWithPassword.mockResolvedValue({
      data: { user: null, session: null },
      error: authError(400, 'invalid_credentials'),
    });
    for (let i = 0; i < 5; i++) await changePasswordAction(input);
    requireUser.mockResolvedValue({
      userId: '7c2a9e10-5b3d-4f6a-9c8e-1d2f3a4b5c6d',
      roles: ['restaurateur'],
      supabase,
    });
    probeAuth.signInWithPassword.mockResolvedValue({
      data: { user: { id: USER_ID }, session: { access_token: 'x' } },
      error: null,
    });

    expect(await changePasswordAction(input)).toMatchObject({ ok: true });
  });

  it('un nouveau mot de passe trop faible (refusé par le service) : erreur de champ, aucune session révoquée', async () => {
    userAuth.updateUser.mockResolvedValue({
      data: { user: null },
      error: authError(422, 'weak_password'),
    });

    const result = await changePasswordAction(input);

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION', fieldErrors: { password: ['too_weak'] } },
    });
    expect(userAuth.signOut).not.toHaveBeenCalled();
    expect(auditLog).not.toHaveBeenCalled();
  });

  it('un nouveau mot de passe identique à l’ancien est refusé par le schéma, avant tout appel au service', async () => {
    const result = await changePasswordAction({
      currentPassword: NEW_PASSWORD,
      password: NEW_PASSWORD,
      confirmPassword: NEW_PASSWORD,
    });

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION', fieldErrors: { password: ['same_as_current'] } },
    });
    expect(userAuth.getUser).not.toHaveBeenCalled();
    expect(probeAuth.signInWithPassword).not.toHaveBeenCalled();
  });

  it('refus par le schéma : confirmation différente, règle non respectée, mot de passe actuel vide, champ inconnu (identifiant, adresse)', async () => {
    const cases = [
      { ...input, confirmPassword: 'Autre-2026-mdp' },
      { ...input, password: 'court', confirmPassword: 'court' },
      { ...input, currentPassword: '' },
      { ...input, userId: '7c2a9e10-5b3d-4f6a-9c8e-1d2f3a4b5c6d' },
      { ...input, email: 'victime@exemple.test' },
    ];

    for (const bad of cases) {
      expect(await changePasswordAction(bad)).toMatchObject({
        ok: false,
        error: { code: 'VALIDATION' },
      });
    }
    expect(probeAuth.signInWithPassword).not.toHaveBeenCalled();
    expect(userAuth.updateUser).not.toHaveBeenCalled();
  });

  it('exige une session : sans utilisateur connecté (ou session expirée), rien n’est contrôlé ni modifié', async () => {
    requireUser.mockRejectedValue(new UnauthenticatedError('Aucun utilisateur authentifié'));

    const result = await changePasswordAction(input);

    expect(result).toMatchObject({ ok: false, error: { code: 'UNAUTHENTICATED' } });
    expect(probeAuth.signInWithPassword).not.toHaveBeenCalled();
    expect(userAuth.updateUser).not.toHaveBeenCalled();
  });

  it('le compte visé est celui de la session : aucune adresse du navigateur n’est utilisée pour le contrôle', async () => {
    userAuth.getUser.mockResolvedValue({
      data: { user: { id: USER_ID, email: 'titulaire@exemple.test' } },
      error: null,
    });

    await changePasswordAction(input);

    expect(probeAuth.signInWithPassword).toHaveBeenCalledWith({
      email: 'titulaire@exemple.test',
      password: CURRENT,
    });
  });

  it('compte sans adresse lisible (service d’authentification qui ne la renvoie pas) : refus, rien n’est contrôlé', async () => {
    userAuth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });

    const result = await changePasswordAction(input);

    expect(result).toMatchObject({ ok: false, error: { code: 'UNAUTHENTICATED' } });
    expect(probeAuth.signInWithPassword).not.toHaveBeenCalled();
  });

  it('limite du service d’authentification pendant le contrôle : « trop de tentatives », jamais un détail ; rien n’est modifié', async () => {
    probeAuth.signInWithPassword.mockResolvedValue({
      data: { user: null, session: null },
      error: authError(429, 'over_request_rate_limit'),
    });

    const result = await changePasswordAction(input);

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'RATE_LIMITED', retryAfterSeconds: 60 },
    });
    expect(userAuth.updateUser).not.toHaveBeenCalled();
  });

  it('un échec de la révocation de la session de contrôle est journalisé (warn) sans changer le résultat', async () => {
    probeAuth.signOut.mockResolvedValue({ error: authError(500, 'unexpected_failure') });

    const result = await changePasswordAction(input);

    expect(result).toEqual({ ok: true, data: { status: 'changed', userId: USER_ID } });
    expect(
      logged.find((entry) => entry.event === 'password_check_session_not_revoked'),
    ).toMatchObject({ level: 'warn' });
  });

  it('la révocation des autres sessions est retentée ; son échec persistant est journalisé (error) sans annuler le changement', async () => {
    userAuth.signOut.mockImplementation(async (options?: { scope?: string }) => {
      calls.push(`signOut:${options?.scope}`);
      return { error: authError(500, 'unexpected_failure') };
    });

    const result = await changePasswordAction(input);

    expect(result).toEqual({ ok: true, data: { status: 'changed', userId: USER_ID } });
    expect(calls.filter((call) => call === 'signOut:others')).toHaveLength(3);
    expect(logged.find((entry) => entry.event === 'session_revocation_failed')).toMatchObject({
      level: 'error',
    });
  });
});
