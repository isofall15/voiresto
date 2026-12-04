// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/components/ui/__tests__/axe';
import { Header } from '../Header';

vi.mock('next-intl', () => ({ useLocale: () => 'fr' }));

// Langues proposées au public (réglées par l'administration, prompt 22) : toutes par défaut.
const enabled = vi.hoisted(() => ({ locales: ['fr', 'en', 'es', 'pt', 'ar'] }));
vi.mock('@/lib/platform/public-settings', () => ({ getEnabledLocales: async () => enabled.locales }));

vi.mock('next-intl/server', async () => {
  const { fakeGetTranslations } = await import('./layout-mocks');
  return { getTranslations: (namespace?: string) => fakeGetTranslations(namespace)() };
});
vi.mock('@/i18n/navigation', async () => {
  const { FakeLink } = await import('./layout-mocks');
  return { Link: FakeLink, usePathname: () => '/search' };
});

afterEach(cleanup);

async function renderHeader() {
  return render(await Header());
}

describe('Header', () => {
  it('affiche le logo horizontal, qui ramène à l’accueil', async () => {
    await renderHeader();

    const logoLink = screen.getByRole('link', { name: 'Voiresto' });
    expect(logoLink.getAttribute('href')).toBe('/fr');
    expect(within(logoLink).getByRole('img').getAttribute('src')).toContain('logo-horizontal');
  });

  it('se termine par un filet or de 2 px (écho du cadre doré du logo)', async () => {
    await renderHeader();

    const classes = screen.getByRole('banner').className;
    expect(classes).toContain('border-b-2');
    expect(classes).toContain('border-gold-500');
    expect(classes).toContain('bg-white');
  });

  it('donne accès à l’espace professionnel avec un pictogramme et un nom accessible', async () => {
    await renderHeader();

    // Le même lien existe aussi dans le menu mobile : le premier est celui de l'en-tête.
    const [link] = screen.getAllByRole('link', { name: 'Espace professionnel' });
    if (!link) throw new Error('lien introuvable');
    expect(link.getAttribute('href')).toBe('/fr/dashboard');
    expect(link.querySelector('svg')).not.toBeNull();
    expect(link.className).toContain('min-h-12');
  });

  it('propose le choix de la langue', async () => {
    await renderHeader();

    const languages = screen.getByRole('navigation', { name: 'Langue' });
    expect(within(languages).getAllByRole('link')).toHaveLength(5);
  });

  it('ne propose pas une langue désactivée par l’administration', async () => {
    enabled.locales = ['fr', 'en'];
    await renderHeader();

    const languages = screen.getByRole('navigation', { name: 'Langue' });
    expect(within(languages).getAllByRole('link').map((link) => link.getAttribute('hreflang'))).toEqual(['fr', 'en']);
    enabled.locales = ['fr', 'en', 'es', 'pt', 'ar'];
  });

  it('propose un menu mobile ouvrable, de 48 px de côté', async () => {
    const { container } = await renderHeader();

    const summary = container.querySelector('summary');
    expect(summary?.getAttribute('aria-label')).toBe('Ouvrir le menu');
    expect(summary?.className).toContain('size-12');
    expect(container.querySelector('details')?.className).toContain('md:hidden');
  });

  it('distingue ses zones de navigation par des noms différents', async () => {
    await renderHeader();

    const names = screen
      .getAllByRole('navigation', { hidden: true })
      .map((nav) => nav.getAttribute('aria-label'));
    expect(new Set(names).size).toBe(names.length);
  });

  it('n’affiche jamais la signature anglaise du logo', async () => {
    const { container } = await renderHeader();

    expect(container.textContent?.toUpperCase()).not.toContain('RESTAURANT MAPS');
  });

  it('ne présente aucune violation d’accessibilité', async () => {
    const { container } = await renderHeader();

    await expectNoA11yViolations(container);
  });
});
