// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/components/ui/__tests__/axe';
import fr from '@/messages/fr.json';

vi.mock('next-intl/server', async () => {
  const { fakeTranslations } = await import('./translations');
  const messages = (await import('@/messages/fr.json')).default;
  return { getTranslations: (namespace?: string) => fakeTranslations(namespace)(), getMessages: async () => messages };
});
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, prefetch, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => (
    <a href={`/fr${href}`} data-prefetch={prefetch === false ? 'off' : undefined} {...rest}>
      {children}
    </a>
  ),
}));
/* eslint-disable @next/next/no-img-element -- double de next/image */
vi.mock('next/image', () => ({
  default: ({ src, alt, className }: { src: { src?: string } | string; alt: string; className?: string }) => (
    <img src={typeof src === 'string' ? src : (src.src ?? '')} alt={alt} className={className} />
  ),
}));
/* eslint-enable @next/next/no-img-element */
// L'îlot « restaurants proches » a son propre test (NearbyRestaurants.test.tsx) ; ici, seule la page est éprouvée.
vi.mock('../components/NearbyRestaurants', () => ({
  NearbyRestaurants: () => <section aria-label="Près de vous" data-island="nearby" />,
}));

const { HomePage } = await import('../components/HomePage');

beforeEach(() => undefined);
afterEach(cleanup);

async function renderHome() {
  const page = await HomePage({ locale: 'fr' });
  return render(
    <NextIntlClientProvider locale="fr" messages={fr}>
      {page}
    </NextIntlClientProvider>,
  );
}

describe('page d’accueil (remplace la page provisoire du prompt 2)', () => {
  it('affiche le titre principal « Voiresto » et la phrase d’accroche, sans la mention provisoire', async () => {
    await renderHome();

    expect(screen.getByRole('heading', { level: 1, name: 'Voiresto' })).toBeTruthy();
    expect(screen.getByText(fr.home.description)).toBeTruthy();
    expect(screen.queryByText(/provisoire/i)).toBeNull();
  });

  it('écrit les deux slogans du logo en texte, sans en faire des titres', async () => {
    await renderHome();

    for (const sentence of ['Découvrez • Savourez • Partagez', 'Votre guide culinaire en Afrique']) {
      expect(screen.getByText(sentence).tagName).toBe('P');
    }
    expect(screen.queryByText(/RESTAURANT MAPS/i)).toBeNull();
  });

  it('expose un seul repère principal et un seul titre de premier niveau', async () => {
    await renderHome();

    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });

  it('présente le service en trois phrases au plus (accroche comprise)', async () => {
    const { container } = await renderHome();

    const sentences = [fr.home.description, fr.publicPages.home.intro].join(' ').split(/[.!?]\s+|[.!?]$/).filter((part) => part.trim() !== '');
    expect(sentences.length).toBeLessThanOrEqual(3);
    expect(container.textContent).toContain(fr.publicPages.home.intro);
  });

  it('le logo de l’accueil est décoratif (le titre porte déjà le nom) et jamais déformé', async () => {
    const { container } = await renderHome();

    const logo = container.querySelector('img[alt="Voiresto"]')!;
    expect(logo.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(logo.className).toContain('w-auto');
  });

  it('la barre de recherche est un formulaire HTML (GET) vers la page de recherche de la langue', async () => {
    await renderHome();

    const form = screen.getByRole('search');
    expect(form.getAttribute('method')).toBe('get');
    expect(form.getAttribute('action')).toBe('/fr/search');
    const input = within(form).getByRole('searchbox', { name: 'Nom du restaurant' });
    expect(input.getAttribute('name')).toBe('q');
    expect(input.getAttribute('minlength')).toBe('3');
    expect(input.getAttribute('maxlength')).toBe('60');
    expect((input as HTMLInputElement).required).toBe(true);
    expect(within(form).getByRole('button', { name: 'Rechercher' }).getAttribute('type')).toBe('submit');
  });

  it('l’îlot des restaurants proches est monté, avec un lien vers la recherche complète', async () => {
    const { container } = await renderHome();

    expect(container.querySelector('[data-island="nearby"]')).not.toBeNull();
    expect(screen.getByRole('link', { name: 'Recherche par pays, ville ou quartier' }).getAttribute('href')).toBe('/fr/search');
  });

  it('un SEUL bouton d’accent or par écran : l’accès à l’espace professionnel', async () => {
    const { container } = await renderHome();

    const gold = Array.from(container.querySelectorAll('a, button')).filter((element) => element.className.toString().includes('bg-gold'));
    expect(gold).toHaveLength(1);
    expect(gold[0]!.textContent).toBe('Espace professionnel');
    expect(gold[0]!.getAttribute('href')).toBe('/fr/dashboard');
    // Légèreté sur réseau faible : le visiteur ne précharge pas (en arrière-plan) l'espace réservé aux restaurateurs.
    expect(gold[0]!.getAttribute('data-prefetch')).toBe('off');
  });

  it('titres de niveau 2 en vert 800 (design system), aucune valeur arbitraire', async () => {
    const { container } = await renderHome();

    for (const heading of screen.getAllByRole('heading', { level: 2 })) expect(heading.className).toContain('text-green-800');
    expect(container.innerHTML).not.toMatch(/class="[^"]*\[[^\]]+\]/);
  });

  it('ne présente aucune violation d’accessibilité', async () => {
    const { container } = await renderHome();

    await expectNoA11yViolations(container);
  });
});
