import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ForbiddenError, SecondFactorRequiredError } from '../errors';

// Garde des pages d'administration (prompt 20) : redirection vers la double authentification, sinon « introuvable ».

vi.mock('server-only', () => ({}));

const requireAdmin = vi.fn();
const requirePermission = vi.fn();
const requireUserOrRedirect = vi.fn();
vi.mock('../guards', () => ({ requireAdmin, requirePermission }));
vi.mock('../page-guard', () => ({ requireUserOrRedirect }));

class Redirected extends Error {
  constructor(readonly target: unknown) {
    super('redirection');
  }
}
class NotFound extends Error {}
vi.mock('@/i18n/navigation', () => ({
  redirect: (target: unknown) => {
    throw new Redirected(target);
  },
}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new NotFound();
  },
}));

const { requireAdminOrRedirect } = await import('../admin-page-guard');

const context = { userId: 'u1', roles: ['admin'], supabase: {} };

beforeEach(() => {
  requireUserOrRedirect.mockReset().mockResolvedValue(context);
  requireAdmin.mockReset().mockResolvedValue(context);
  requirePermission.mockReset().mockResolvedValue(context);
});

describe('requireAdminOrRedirect', () => {
  it('administrateur autorisé : retourne le contexte, après la permission précise demandée', async () => {
    await expect(requireAdminOrRedirect('fr', 'audit:read')).resolves.toBe(context);

    expect(requirePermission).toHaveBeenCalledWith('audit:read');
  });

  it('sans permission demandée (gabarit) : seul le compte d’administration est exigé', async () => {
    await requireAdminOrRedirect('fr');

    expect(requireAdmin).toHaveBeenCalled();
    expect(requirePermission).not.toHaveBeenCalled();
  });

  it('un seul facteur : redirection vers la double authentification de la langue', async () => {
    requireAdmin.mockRejectedValue(new SecondFactorRequiredError());

    const failure = await requireAdminOrRedirect('ar', 'users:read').catch((error: unknown) => error);

    expect((failure as Redirected).target).toEqual({ href: '/admin/mfa', locale: 'ar' });
    expect(requirePermission).not.toHaveBeenCalled();
  });

  it.each([
    ['compte qui n’est pas administrateur', requireAdmin],
    ['permission absente', requirePermission],
  ])('%s : « introuvable », sans détail', async (_label, guard) => {
    guard.mockRejectedValue(new ForbiddenError('détail interne'));

    await expect(requireAdminOrRedirect('fr', 'users:read')).rejects.toBeInstanceOf(NotFound);
  });

  it('une panne remonte telle quelle : l’accès n’est jamais accordé par défaut', async () => {
    const failure: Error = new Error('base injoignable');
    requirePermission.mockRejectedValue(failure);

    await expect(requireAdminOrRedirect('fr', 'users:read')).rejects.toBe(failure);
  });
});
