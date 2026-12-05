// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { localeCookieName } from '@/i18n/config';
import { LanguageSwitcher } from '../LanguageSwitcher';

// La navigation de next-intl dépend du routeur de Next.js : on la remplace par un lien simple
// qui construit l'adresse /<langue><page>, comme le ferait le vrai composant.
vi.mock('next-intl', () => ({ useLocale: () => 'fr' }));
const address = vi.hoisted(() => ({ query: '' }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(address.query) }));
vi.mock('@/i18n/navigation', () => ({
  usePathname: () => '/search',
  Link: ({
    href,
    locale,
    onClick,
    children,
    ...rest
  }: ComponentProps<'a'> & { href: string; locale: string }) => (
    <a
      {...rest}
      href={`/${locale}${href}`}
      onClick={(event) => {
        event.preventDefault();
        onClick?.(event);
      }}
    >
      {children}
    </a>
  ),
}));

afterEach(() => {
  cleanup();
  address.query = '';
  document.cookie = `${localeCookieName}=; Path=/; Max-Age=0`;
});

describe('LanguageSwitcher', () => {
  it('propose les cinq langues, chacune nommée dans sa propre langue', () => {
    render(<LanguageSwitcher label="Langue" />);
    const nav = screen.getByRole('navigation', { name: 'Langue' });

    expect(
      within(nav)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['Français', 'English', 'Español', 'Português', 'العربية']);
  });

  it('déclare la langue de chaque lien pour les lecteurs d’écran', () => {
    render(<LanguageSwitcher label="Langue" />);

    const langs = screen.getAllByRole('link').map((link) => link.getAttribute('lang'));
    expect(langs).toEqual(['fr', 'en', 'es', 'pt', 'ar']);
    expect(screen.getByRole('link', { name: 'العربية' }).getAttribute('hreflang')).toBe('ar');
  });

  it('conserve la page courante dans chaque lien', () => {
    render(<LanguageSwitcher label="Langue" />);

    const hrefs = screen.getAllByRole('link').map((link) => link.getAttribute('href'));
    expect(hrefs).toEqual(['/fr/search', '/en/search', '/es/search', '/pt/search', '/ar/search']);
  });

  it('conserve aussi les paramètres de l’adresse : sinon la page de retour d’un paiement devient introuvable (prompt 27)', () => {
    address.query = 'ref=PAY-0123456789ABCDEF0123';
    render(<LanguageSwitcher label="Langue" />);

    expect(screen.getByRole('link', { name: 'English' }).getAttribute('href')).toBe(
      '/en/search?ref=PAY-0123456789ABCDEF0123',
    );
  });

  it('indique la langue courante et elle seule', () => {
    render(<LanguageSwitcher label="Langue" />);

    expect(screen.getByRole('link', { name: 'Français' }).getAttribute('aria-current')).toBe(
      'true',
    );
    expect(screen.getByRole('link', { name: 'English' }).getAttribute('aria-current')).toBeNull();
    expect(document.querySelectorAll('[aria-current]')).toHaveLength(1);
  });

  it('mémorise le choix de langue au clic', async () => {
    render(<LanguageSwitcher label="Langue" />);

    await userEvent.click(screen.getByRole('link', { name: 'Português' }));

    expect(document.cookie).toContain(`${localeCookieName}=pt`);
  });
});
