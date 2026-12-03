import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ForbiddenError } from '@/lib/security/errors';
import { MemoryRateLimiter, type RateLimiter } from '@/lib/security/rate-limit';
import { parseAuditFilters } from '../audit/schemas/audit-filters';
import { queryOf } from '../schemas/list-params';
import { parseUserFilters, sanitizeSearch } from '../users/schemas/user-filters';

vi.mock('server-only', () => ({}));

let limiter: RateLimiter = new MemoryRateLimiter();
vi.mock('@/lib/security/services', () => ({
  getHmacKey: () => 'essai-cle-hmac-00000000000000000000000',
  getRateLimiter: () => limiter,
  getRequestContext: async () => ({
    requestId: 'req_essai',
    ip: '41.82.10.5',
    ipHash: 'b'.repeat(64),
    origin: null,
    fetchSite: null,
  }),
}));

const requirePermission = vi.fn();
vi.mock('@/lib/security/guards', () => ({
  requireUser: vi.fn(),
  requireRole: vi.fn(),
  requirePermission,
  assertRestaurantOwnership: vi.fn(),
}));
vi.mock('@/lib/security/audit', () => ({ auditLog: vi.fn() }));
vi.mock('@/lib/env/server', () => ({ serverEnv: { APP_ENV: 'production' } }));

const jar = new Map<string, { value: string; options: Record<string, unknown> }>();
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => jar.get(name),
    set: (name: string, value: string, options: Record<string, unknown>) =>
      jar.set(name, { value, options }),
    delete: (name: string) => jar.delete(name),
  }),
}));

const redirect = vi.fn();
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  redirect,
}));
vi.mock('@/i18n/navigation', () => ({
  getPathname: ({ href, locale }: { href: { pathname: string; query: Record<string, string> }; locale: string }) => {
    const query = new URLSearchParams(href.query).toString();
    return `/${locale}${href.pathname}${query ? `?${query}` : ''}`;
  },
}));

const { searchUsersAction } = await import('../users/actions/search-users');
const { searchAuditAction } = await import('../audit/actions/search-audit');
const { recallSearch } = await import('../services/search-memory');

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  // Champ propre à Next.js dans un formulaire sans JavaScript : il est ignoré.
  data.set('$ACTION_ID_essai', '');
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
}

const EMAIL = 'awa-essai@exemple.test';

beforeEach(() => {
  jar.clear();
  redirect.mockReset();
  limiter = new MemoryRateLimiter();
  requirePermission.mockReset().mockResolvedValue({ userId: 'u', roles: ['admin'], supabase: {} });
});

describe('le texte tapé (nom ou adresse e-mail) ne va jamais dans l’adresse de la page', () => {
  it('comptes : adresse sans le texte, avec le témoin et les autres filtres', async () => {
    await searchUsersAction(
      form({ locale: 'fr', q: EMAIL, role: 'admin', status: '', from: '2026-01-01', to: 'hier' }),
    );

    expect(requirePermission).toHaveBeenCalledWith('users:read');
    const [[target]] = redirect.mock.calls as [[string]];
    expect(target).toBe('/fr/admin/users?role=admin&from=2026-01-01&s=1');
    expect(decodeURIComponent(target)).not.toContain('exemple.test');
    const cookie = jar.get('nearesto-admin-users-search');
    expect(cookie?.value).toBe(EMAIL);
    expect(cookie?.options).toMatchObject({ httpOnly: true, secure: true, maxAge: 1800 });
  });

  it('journal : l’auteur tapé reste lui aussi côté serveur', async () => {
    await searchAuditAction(form({ locale: 'en', actor: EMAIL, action: 'role.grant', from: '', to: '' }));

    expect(requirePermission).toHaveBeenCalledWith('audit:read');
    expect(redirect).toHaveBeenCalledWith('/en/admin/audit?action=role.grant&s=1');
    expect(jar.get('nearesto-admin-audit-search')?.value).toBe(EMAIL);
  });

  it('une recherche vide oublie le texte précédent et retire le témoin', async () => {
    jar.set('nearesto-admin-users-search', { value: EMAIL, options: {} });

    await searchUsersAction(form({ locale: 'fr', q: '  ', role: '', status: '', from: '', to: '' }));

    expect(redirect).toHaveBeenCalledWith('/fr/admin/users');
    expect(jar.size).toBe(0);
  });

  it('le texte n’est appliqué qu’avec le témoin', async () => {
    jar.set('nearesto-admin-users-search', { value: 'Awa', options: {} });

    expect(await recallSearch('users', { s: '1' })).toBe('Awa');
    expect(await recallSearch('users', {})).toBe('');
    expect(await recallSearch('audit', { s: '1' })).toBe('');
  });

  it('les filtres ignorent un texte glissé dans l’adresse', () => {
    expect(parseUserFilters({ q: EMAIL }).q).toBeUndefined();
    expect(parseAuditFilters({ actor: EMAIL }).actor).toBeUndefined();
    expect(parseUserFilters({}, 'Awa').q).toBe('Awa');
    expect(parseAuditFilters({}, ' Awa-Essai@Exemple.test ').actor).toBe(EMAIL);
  });

  it('les liens de pagination portent le témoin, jamais le texte', () => {
    expect(queryOf({ role: 'admin', status: undefined }, true)).toEqual({ role: 'admin', s: '1' });
    expect(queryOf({ role: 'admin' })).toEqual({ role: 'admin' });
  });

  it('sans la permission, aucune redirection et aucun texte gardé', async () => {
    requirePermission.mockRejectedValue(new ForbiddenError('Permission manquante'));

    await expect(
      searchUsersAction(form({ locale: 'fr', q: EMAIL, role: '', status: '', from: '', to: '' })),
    ).rejects.toThrow('FORBIDDEN');
    expect(redirect).not.toHaveBeenCalled();
    expect(jar.size).toBe(0);
  });
});

describe('filtres des listes', () => {
  it('retire les caractères qui ont un sens dans un filtre', () => {
    expect(sanitizeSearch('a%b*c\\d"e(f)g,h')).toBe('a b c d e f g h');
    expect(sanitizeSearch('  Awa \n Diop ')).toBe('Awa Diop');
    expect(sanitizeSearch('x'.repeat(300))).toHaveLength(100);
  });

  it('ignore toute valeur invalide au lieu de la transmettre', () => {
    expect(
      parseUserFilters({ role: 'root', status: 'x', from: '2026-02-30', to: 'x', page: '-4' }),
    ).toEqual({ page: 1 });
    expect(parseAuditFilters({ action: 'DROP TABLE', from: 'x', page: 'abc' })).toEqual({ page: 1 });
  });
});
