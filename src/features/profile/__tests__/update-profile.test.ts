import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UnauthenticatedError } from '@/lib/security/errors';
import { setLogSink, type LogEntry } from '@/lib/security/logger';
import { MemoryRateLimiter, type RateLimiter } from '@/lib/security/rate-limit';

vi.mock('server-only', () => ({}));

const USER_ID = '3f8b2d4e-9a1c-4d5b-8e7f-0a1b2c3d4e5f';
const OTHER_ID = '7c2a9e10-5b3d-4f6a-9c8e-1d2f3a4b5c6d';
const HMAC_KEY = 'essai-cle-hmac-00000000000000000000000';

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

// Client Supabase DE L'UTILISATEUR (la base applique la RLS) : un double qui enregistre la requête de modification.
type Call = { table: string; payload?: unknown; eq?: [string, unknown] };
let calls: Call[];
let outcome: { data: { id: string } | null; error: { code: string; message: string } | null };
const updateUser = vi.fn();
const supabase = {
  auth: { updateUser },
  from: (table: string) => ({
    update: (payload: unknown) => {
      const call: Call = { table, payload };
      calls.push(call);
      return {
        eq: (column: string, value: unknown) => {
          call.eq = [column, value];
          return { select: () => ({ maybeSingle: async () => outcome }) };
        },
      };
    },
  }),
};

// Garde : l'appelant est le titulaire USER_ID, sauf si le test dit le contraire.
const requireUser = vi.fn();
vi.mock('@/lib/security/guards', () => ({
  requireUser,
  requireRole: vi.fn(),
  requirePermission: vi.fn(),
  assertRestaurantOwnership: vi.fn(),
}));

const auditLog = vi.fn<(entry: Record<string, unknown>) => Promise<boolean>>();
vi.mock('@/lib/security/audit', () => ({ auditLog }));

const { updateProfileAction } = await import('../actions/update-profile');

const valid = { fullName: 'Awa Diop', phone: '+221 77 123 45 67', preferredLocale: 'en' as const };
let logged: LogEntry[];

beforeEach(() => {
  limiter = new MemoryRateLimiter();
  calls = [];
  outcome = { data: { id: USER_ID }, error: null };
  updateUser.mockReset().mockResolvedValue({ data: {}, error: null });
  requireUser.mockReset().mockResolvedValue({ userId: USER_ID, roles: ['restaurateur'], supabase });
  auditLog.mockReset().mockResolvedValue(true);
  logged = [];
  setLogSink((_level, line) => logged.push(JSON.parse(line) as LogEntry));
});

afterEach(() => {
  // Aucun nom, aucun téléphone dans les journaux du serveur ni dans l'audit.
  const text = JSON.stringify({ logged, audit: auditLog.mock.calls });
  for (const secret of ['Awa Diop', '221771234567', '+221 77']) {
    expect(text, `les journaux ou l’audit contiennent « ${secret} »`).not.toContain(secret);
  }
  setLogSink();
});

describe('updateProfileAction : modification de MON profil', () => {
  it('écrit nom, téléphone (E.164) et langue, uniquement sur la ligne de la session', async () => {
    const result = await updateProfileAction(valid);

    expect(result).toEqual({ ok: true, data: { userId: USER_ID } });
    expect(calls).toEqual([
      {
        table: 'profiles',
        payload: { full_name: 'Awa Diop', phone: '+221771234567', preferred_locale: 'en' },
        eq: ['id', USER_ID],
      },
    ]);
  });

  it('recopie la langue choisie dans le compte : les e-mails d’authentification la suivent', async () => {
    await updateProfileAction({ ...valid, preferredLocale: 'ar' });

    expect(updateUser).toHaveBeenCalledOnce();
    expect(updateUser).toHaveBeenCalledWith({ data: { locale: 'ar' } });
  });

  it.each([
    ['erreur renvoyée', () => updateUser.mockResolvedValue({ data: {}, error: { code: 'unexpected_failure', message: 'Awa Diop' } })],
    ['service injoignable', () => updateUser.mockRejectedValue(new Error('fetch failed pour Awa Diop'))],
  ])('recopie impossible (%s) : le profil reste enregistré, l’échec est journalisé sans détail', async (_label, fail) => {
    fail();

    const result = await updateProfileAction(valid);

    expect(result).toEqual({ ok: true, data: { userId: USER_ID } });
    expect(logged.some((entry) => entry.event === 'profile.email_locale_not_synced')).toBe(true);
  });

  it('profil non modifié (RLS) : la langue du compte n’est pas touchée', async () => {
    outcome = { data: null, error: null };

    await updateProfileAction(valid);

    expect(updateUser).not.toHaveBeenCalled();
  });

  it('téléphone vidé : la colonne est mise à nul', async () => {
    await updateProfileAction({ ...valid, phone: '' });

    expect((calls[0]?.payload as { phone: unknown }).phone).toBeNull();
  });

  it('l’identifiant visé est TOUJOURS celui de la session : aucune valeur du navigateur ne le change', async () => {
    requireUser.mockResolvedValue({ userId: OTHER_ID, roles: ['restaurateur'], supabase });

    await updateProfileAction(valid);

    expect(calls[0]?.eq).toEqual(['id', OTHER_ID]);
  });

  it.each([
    ['id', USER_ID],
    ['userId', OTHER_ID],
    ['email', 'autre@exemple.test'],
    ['isActive', false],
    ['role', 'superadmin'],
  ])('un champ « %s » envoyé par le navigateur est refusé : rien n’est écrit', async (name, value) => {
    const result = await updateProfileAction({ ...valid, [name]: value });

    expect(result).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(calls).toHaveLength(0);
  });

  it.each([
    ['nom vide', { ...valid, fullName: '' }],
    ['téléphone sans indicatif', { ...valid, phone: '771234567' }],
    ['langue inconnue', { ...valid, preferredLocale: 'xx' }],
  ])('%s : refus de validation, avec le code du problème par champ', async (_label, input) => {
    const result = await updateProfileAction(input);

    expect(result).toMatchObject({ ok: false, error: { code: 'VALIDATION', fieldErrors: expect.any(Object) } });
    expect(calls).toHaveLength(0);
  });

  it('la base ne modifie aucune ligne (compte suspendu, RLS) : « introuvable », rien de plus', async () => {
    outcome = { data: null, error: null };

    const result = await updateProfileAction(valid);

    expect(result).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
  });

  it('erreur de la base : réponse générique avec un identifiant, jamais le détail ni les valeurs', async () => {
    outcome = { data: null, error: { code: '42501', message: 'permission refusée pour Awa Diop' } };

    const result = await updateProfileAction(valid);

    expect(result).toMatchObject({ ok: false, error: { code: 'INTERNAL', errorId: expect.stringMatching(/^err_/) } });
    expect(JSON.stringify(result)).not.toContain('permission');
    expect(logged.some((entry) => JSON.stringify(entry).includes('42501'))).toBe(true);
  });

  it('sans session valable : « non authentifié », rien n’est écrit', async () => {
    requireUser.mockRejectedValue(new UnauthenticatedError('aucune session'));

    const result = await updateProfileAction(valid);

    expect(result).toMatchObject({ ok: false, error: { code: 'UNAUTHENTICATED' } });
    expect(calls).toHaveLength(0);
  });

  it('limite de débit des écritures : soixante par minute', async () => {
    for (let attempt = 1; attempt <= 60; attempt++) await updateProfileAction(valid);

    const blocked = await updateProfileAction(valid);

    expect(blocked).toMatchObject({ ok: false, error: { code: 'RATE_LIMITED' } });
    expect(calls).toHaveLength(60);
  });

  it('consigne l’action dans l’audit, sans aucune valeur du profil', async () => {
    await updateProfileAction(valid);

    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'profile.update',
        resourceType: 'profile',
        resourceId: USER_ID,
        outcome: 'success',
        actorId: USER_ID,
      }),
    );
  });

  it('un accès refusé est lui aussi consigné', async () => {
    requireUser.mockRejectedValue(new UnauthenticatedError('aucune session'));

    await updateProfileAction(valid);

    expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({ action: 'profile.update', outcome: 'denied' }));
  });
});
