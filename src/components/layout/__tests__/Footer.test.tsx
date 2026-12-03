// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/components/ui/__tests__/axe';
import { Footer } from '../Footer';

vi.mock('next-intl/server', async () => {
  const { fakeGetTranslations } = await import('./layout-mocks');
  return { getTranslations: (namespace?: string) => fakeGetTranslations(namespace)() };
});
vi.mock('@/i18n/navigation', async () => {
  const { FakeLink } = await import('./layout-mocks');
  return { Link: FakeLink };
});

afterEach(cleanup);

async function renderFooter() {
  return render(await Footer());
}

describe('Footer', () => {
  it('a un fond vert 900 et un texte blanc', async () => {
    await renderFooter();

    const classes = screen.getByRole('contentinfo').className;
    expect(classes).toContain('bg-green-900');
    expect(classes).toContain('text-white');
  });

  it('affiche le logo monochrome blanc', async () => {
    await renderFooter();

    expect(screen.getByRole('img', { name: 'Voiresto' }).getAttribute('src')).toContain(
      'logo-white',
    );
  });

  it('colore les liens en or 300, soulignés, avec un anneau de focus doré lisible sur le fond vert', async () => {
    await renderFooter();

    const links = within(
      screen.getByRole('navigation', { name: 'Liens du pied de page' }),
    ).getAllByRole('link');
    expect(links).toHaveLength(3);
    for (const link of links) {
      expect(link.className).toContain('text-gold-300');
      expect(link.className).toContain('underline');
      expect(link.className).toContain('focus-visible:outline-gold-300');
      expect(link.className).toContain('min-h-12');
    }
  });

  it('affiche la mention de droits avec l’année courante', async () => {
    await renderFooter();

    expect(
      screen.getByText(`© ${new Date().getFullYear()} Voiresto. Tous droits réservés.`),
    ).not.toBeNull();
  });

  it('n’affiche jamais la signature anglaise du logo', async () => {
    const { container } = await renderFooter();

    expect(container.textContent?.toUpperCase()).not.toContain('RESTAURANT MAPS');
  });

  it('ne présente aucune violation d’accessibilité', async () => {
    const { container } = await renderFooter();

    await expectNoA11yViolations(container);
  });
});
