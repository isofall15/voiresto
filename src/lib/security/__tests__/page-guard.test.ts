import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ForbiddenError,
  SessionExpiredError,
  UnauthenticatedError,
  type AppError,
} from '../errors';
import { PATHNAME_HEADER } from '../headers';

vi.mock('server-only', () => ({}));

const requireUser = vi.fn();
vi.mock('../guards', () => ({ requireUser }));

let pathnameHeader: string | null = null;
vi.mock('next/headers', () => ({
  headers: async () => ({
    get: (name: string) => (name === PATHNAME_HEADER ? pathnameHeader : null),
  }),
}));

/** `redirect()` de Next.js ne rend jamais la main : le double lève une erreur qui porte la destination. */
class Redirected extends Error {
  constructor(readonly target: unknown) {
    super('redirection');
  }
}
const redirect = vi.fn((target: unknown) => {
  throw new Redirected(target);
});
vi.mock('@/i18n/navigation', () => ({ redirect }));

const { requireUserOrRedirect } = await import('../page-guard');

const context = { userId: 'u1', roles: ['restaurateur'], supabase: {} };

async function destinationOf(promise: Promise<unknown>): Promise<unknown> {
  const failure = await promise.catch((error: unknown) => error);
  expect(failure).toBeInstanceOf(Redirected);
  return (failure as Redirected).target;
}

beforeEach(() => {
  requireUser.mockReset().mockResolvedValue(context);
  redirect.mockClear();
  pathnameHeader = null;
});

describe('requireUserOrRedirect : garde d’une page ou d’un gabarit privé', () => {
  it('session valable : retourne le contexte d’authentification', async () => {
    await expect(requireUserOrRedirect('fr')).resolves.toBe(context);
    expect(redirect).not.toHaveBeenCalled();
  });

  it('sans session valable : redirection vers la connexion de la langue, avec l’adresse de retour et le motif', async () => {
    requireUser.mockRejectedValue(new UnauthenticatedError('aucune session'));
    pathnameHeader = '/fr/dashboard/profile';

    // Le motif accompagne TOUTE redirection de la garde : le proxy, qui a laissé passer la requête, ferme alors la session au
    // lieu de renvoyer la connexion vers le tableau de bord (boucle de redirections).
    expect(await destinationOf(requireUserOrRedirect('fr'))).toEqual({
      href: { pathname: '/login', query: { returnTo: '/fr/dashboard/profile', reason: 'expired' } },
      locale: 'fr',
    });
  });

  it('session expirée selon la politique : même redirection (reason=expired)', async () => {
    requireUser.mockRejectedValue(new SessionExpiredError('idle'));
    pathnameHeader = '/en/dashboard';

    expect(await destinationOf(requireUserOrRedirect('en'))).toEqual({
      href: { pathname: '/login', query: { returnTo: '/en/dashboard', reason: 'expired' } },
      locale: 'en',
    });
  });

  it.each([
    ['absent', null],
    ['adresse absolue', 'https://evil.example/fr/dashboard'],
    ['sans protocole', '//evil.example'],
    ['hors liste blanche', '/fr/login'],
    ['remontée d’arborescence', '/fr/dashboard/../admin'],
    ['paramètres', '/fr/dashboard?next=//evil.example'],
    ['encodage', '/fr/dashboard/%2e%2e'],
  ])('chemin transmis par le proxy %s : aucune adresse de retour, le motif reste', async (_label, value) => {
    requireUser.mockRejectedValue(new UnauthenticatedError('aucune session'));
    pathnameHeader = value;

    expect(await destinationOf(requireUserOrRedirect('ar'))).toEqual({
      href: { pathname: '/login', query: { reason: 'expired' } },
      locale: 'ar',
    });
  });

  it('compte suspendu (droit insuffisant) : l’erreur remonte à la page d’erreur, jamais une redirection', async () => {
    requireUser.mockRejectedValue(new ForbiddenError('Compte suspendu'));

    await expect(requireUserOrRedirect('fr')).rejects.toBeInstanceOf(ForbiddenError);
    expect(redirect).not.toHaveBeenCalled();
  });

  it('lecture impossible : l’erreur remonte (l’accès n’est jamais accordé par défaut)', async () => {
    const failure: Error = new Error('base injoignable');
    requireUser.mockRejectedValue(failure);

    await expect(requireUserOrRedirect('fr')).rejects.toBe(failure);
    expect(redirect).not.toHaveBeenCalled();
  });

  it('SessionExpiredError est un cas particulier de « non authentifié »', () => {
    const expired: AppError = new SessionExpiredError('missing');

    expect(expired).toBeInstanceOf(UnauthenticatedError);
    expect(expired.code).toBe('UNAUTHENTICATED');
  });
});
