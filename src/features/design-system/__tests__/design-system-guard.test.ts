import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Vérifie la garde de la page de démonstration : visible en développement, 404 en production.
// (Le parcours réel, serveur de développement et serveur de production, est dans tests/e2e.)
const requireLocale = vi.fn(async () => 'fr');

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));
vi.mock('@/i18n/request-locale', () => ({ requireLocale }));
// Les composants serveur de mise en page lisent les traductions : inutiles pour tester la garde.
vi.mock('@/components/layout/Header', () => ({ Header: () => null }));
vi.mock('@/components/layout/Footer', () => ({ Footer: () => null }));

const params = Promise.resolve({ locale: 'fr' });

beforeEach(() => requireLocale.mockClear());
afterEach(() => vi.unstubAllEnvs());

describe('garde de /[locale]/design-system', () => {
  it('rend la page en développement', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const { default: Page } = await import('@/app/[locale]/design-system/page');
    const { default: Layout } = await import('@/app/[locale]/design-system/layout');

    await expect(Page({ params })).resolves.toBeTruthy();
    await expect(Layout({ params, children: null })).resolves.toBeTruthy();
    expect(requireLocale).toHaveBeenCalledTimes(2);
  });

  it('renvoie une erreur 404 en production, avant toute autre lecture', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const { default: Page } = await import('@/app/[locale]/design-system/page');
    const { default: Layout } = await import('@/app/[locale]/design-system/layout');

    await expect(Page({ params })).rejects.toThrow('NEXT_NOT_FOUND');
    await expect(Layout({ params, children: null })).rejects.toThrow('NEXT_NOT_FOUND');
    expect(requireLocale).not.toHaveBeenCalled();
  });

  it('demande aux moteurs de recherche de ne pas indexer la page', async () => {
    const { metadata } = await import('@/app/[locale]/design-system/layout');

    expect(metadata.robots).toEqual({ index: false, follow: false });
  });
});
