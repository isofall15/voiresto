// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/components/ui/__tests__/axe';
import { MobileNav } from '../MobileNav';

vi.mock('@/i18n/navigation', async () => {
  const { FakeLink } = await import('./layout-mocks');
  return { Link: FakeLink };
});

afterEach(cleanup);

const items = [
  { href: '/', label: 'Accueil' },
  { href: '/search', label: 'Recherche', icon: 'location' },
  { href: '/dashboard', label: 'Espace professionnel', icon: 'user' },
] as const;

function setup() {
  return render(
    <MobileNav openLabel="Ouvrir le menu" navLabel="Navigation du menu" items={items} />,
  );
}

describe('MobileNav', () => {
  it('est un menu natif (details) : aucun JavaScript nécessaire', () => {
    const { container } = setup();

    expect(container.querySelector('details > summary')).not.toBeNull();
  });

  it('nomme son bouton d’ouverture et le rend de 48 px de côté', () => {
    const { container } = setup();

    const summary = container.querySelector('summary');
    expect(summary?.getAttribute('aria-label')).toBe('Ouvrir le menu');
    expect(summary?.className).toContain('size-12');
    expect(summary?.querySelector('svg')).not.toBeNull();
  });

  it('liste les liens du menu, chacun de 48 px de haut au moins', () => {
    setup();

    const links = screen.getAllByRole('link', { hidden: true });
    expect(links.map((link) => link.textContent)).toEqual([
      'Accueil',
      'Recherche',
      'Espace professionnel',
    ]);
    for (const link of links) expect(link.className).toContain('min-h-12');
  });

  it('accompagne les actions importantes d’un pictogramme', () => {
    setup();

    const search = screen.getByRole('link', { name: 'Recherche', hidden: true });
    const space = screen.getByRole('link', { name: 'Espace professionnel', hidden: true });
    expect(search.querySelector('svg')).not.toBeNull();
    expect(space.querySelector('svg')).not.toBeNull();
  });

  it('disparaît dès la largeur « md », où la navigation s’affiche en ligne', () => {
    const { container } = setup();

    expect(container.querySelector('details')?.className).toContain('md:hidden');
  });

  it('positionne le panneau en fin de ligne, quel que soit le sens d’écriture', () => {
    const { container } = setup();

    const panel = container.querySelector('nav');
    expect(panel?.className).toContain('end-0');
    expect(panel?.className).not.toMatch(/\b(left|right)-/);
  });

  it('ne présente aucune violation d’accessibilité', async () => {
    const { container } = setup();

    await expectNoA11yViolations(container);
  });
});
