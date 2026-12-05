// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppLink } from '../AppLink';

// Liens économes (prompt 26) : rien n'est téléchargé avant l'appui, et l'appui reçoit un retour immédiat.

const state = vi.hoisted(() => ({ pending: false }));

vi.mock('next/link', () => ({ useLinkStatus: () => ({ pending: state.pending }) }));
vi.mock('next-intl/navigation', () => ({
  createNavigation: () => ({
    Link: ({ href, prefetch, children, ...rest }: { href: string; prefetch?: boolean; children?: ReactNode }) => (
      <a href={href} data-prefetch={String(prefetch)} {...rest}>
        {children}
      </a>
    ),
  }),
}));

afterEach(() => {
  cleanup();
  state.pending = false;
});

describe('AppLink', () => {
  it('ne télécharge aucune page à l’avance, sauf demande explicite', () => {
    const { rerender } = render(<AppLink href="/search">Recherche</AppLink>);
    expect(screen.getByRole('link', { name: 'Recherche' }).getAttribute('data-prefetch')).toBe('false');

    rerender(
      <AppLink href="/search" prefetch>
        Recherche
      </AppLink>,
    );
    expect(screen.getByRole('link', { name: 'Recherche' }).getAttribute('data-prefetch')).toBe('true');
  });

  it('ne montre rien tant qu’aucune navigation n’est en cours', () => {
    render(<AppLink href="/search">Recherche</AppLink>);
    expect(screen.queryByTestId('link-pending')).toBeNull();
  });

  it('montre une barre décorative pendant l’arrivée de la page, sans changer le nom du lien', () => {
    state.pending = true;
    render(<AppLink href="/search">Recherche</AppLink>);
    const bar = screen.getByTestId('link-pending');
    expect(bar.getAttribute('aria-hidden')).toBe('true');
    expect(bar.className).toContain('motion-reduce:animate-none');
    expect(screen.getByRole('link', { name: 'Recherche' }).contains(bar)).toBe(true);
  });
});
