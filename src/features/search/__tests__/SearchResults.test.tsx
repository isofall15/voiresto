// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/components/ui/__tests__/axe';
import fr from '@/messages/fr.json';
import type { SearchState } from '../services/use-search';
import type { SearchResultView } from '../types/search';

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={`/fr${href}`} {...rest}>
      {children}
    </a>
  ),
}));
/* eslint-disable @next/next/no-img-element -- double de next/image */
vi.mock('next/image', () => ({
  default: ({ src, alt }: { src: string; alt: string }) => <img src={src} alt={alt} />,
}));
/* eslint-enable @next/next/no-img-element */

const { SearchResults } = await import('../components/SearchResults');

const t = fr.search;

const result = (index: number): SearchResultView => ({
  id: `7a000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
  slug: `resto-${index}`,
  name: `Resto ${index}`,
  thumbnailUrl: null,
  distanceMeters: 100 * index,
  phoneCountryCode: '221',
  phoneNumber: '771234567',
});

const list = (count: number) => Array.from({ length: count }, (_, index) => result(index + 1));

const state = (patch: Partial<SearchState> = {}): SearchState => ({
  status: 'ready',
  results: list(3),
  hasMore: false,
  more: 'idle',
  error: null,
  approximate: null,
  ...patch,
});

function renderResults(current: SearchState, handlers: { onLoadMore?: () => void; onRetry?: () => void } = {}) {
  return render(
    <NextIntlClientProvider locale="fr" messages={fr}>
      <SearchResults state={current} onLoadMore={handlers.onLoadMore ?? vi.fn()} onRetry={handlers.onRetry ?? vi.fn()} />
    </NextIntlClientProvider>,
  );
}

afterEach(cleanup);

describe('SearchResults', () => {
  it('rien à afficher tant qu\'aucune recherche n\'est lancée', () => {
    const { container } = renderResults(state({ status: 'idle', results: [] }));

    expect(container.textContent).toBe('');
  });

  it('chargement : annonce « Recherche en cours » et cartes fantômes (aucun résultat périmé)', () => {
    const { container } = renderResults(state({ status: 'loading', results: [] }));

    expect(screen.getByRole('status').textContent).toContain(t.results.loading);
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(screen.queryByRole('article')).toBeNull();
  });

  it('liste : une carte par restaurant, dans l\'ordre reçu (les plus proches en premier)', () => {
    renderResults(state({ results: list(4) }));

    const names = screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent);
    expect(names).toEqual(['Resto 1', 'Resto 2', 'Resto 3', 'Resto 4']);
    expect(screen.getByRole('list', { name: t.results.title })).toBeTruthy();
  });

  it('liste vide : explication et suggestion, jamais une page blanche', () => {
    renderResults(state({ results: [] }));

    expect(screen.getByRole('heading', { name: t.results.empty })).toBeTruthy();
    expect(screen.getByText(t.results.emptyHint)).toBeTruthy();
  });

  describe('« Voir plus » : les dix suivants', () => {
    it('affiché quand il reste des résultats, appelle le chargement', async () => {
      const onLoadMore = vi.fn();
      renderResults(state({ results: list(10), hasMore: true }), { onLoadMore });

      await userEvent.click(screen.getByRole('button', { name: t.results.more }));

      expect(onLoadMore).toHaveBeenCalledTimes(1);
    });

    it('absent quand il n\'y a plus de résultats', () => {
      renderResults(state({ results: list(10), hasMore: false }));

      expect(screen.queryByRole('button', { name: t.results.more })).toBeNull();
      expect(screen.getByText(t.results.end)).toBeTruthy();
    });

    it('inactif et annoncé pendant le chargement de la page suivante', () => {
      renderResults(state({ results: list(10), hasMore: true, more: 'loading' }));

      const button = screen.getByRole('button', { name: new RegExp(t.results.more) });
      expect((button as HTMLButtonElement).disabled).toBe(true);
      expect(button.getAttribute('aria-busy')).toBe('true');
    });

    it('échec du chargement suivant : la liste déjà affichée est conservée, avec un message et le bouton pour réessayer', () => {
      renderResults(state({ results: list(10), hasMore: true, more: 'error' }));

      expect(screen.getAllByRole('article')).toHaveLength(10);
      expect(screen.getByText(t.results.moreError)).toBeTruthy();
      expect(screen.getByRole('button', { name: t.results.more })).toBeTruthy();
    });

    it('profondeur maximale (50 résultats, plus de page) : invite à préciser la recherche', () => {
      renderResults(state({ results: list(50), hasMore: false }));

      expect(screen.getByText(t.results.limit.replace(/ /g, ' '))).toBeTruthy();
    });
  });

  describe('erreurs : message clair et possibilité de réessayer', () => {
    it('erreur réseau ou serveur', async () => {
      const onRetry = vi.fn();
      renderResults(state({ status: 'error', results: [], error: 'NETWORK' }), { onRetry });

      expect(screen.getByText(t.results.error)).toBeTruthy();
      await userEvent.click(screen.getByRole('button', { name: t.results.retry }));
      expect(onRetry).toHaveBeenCalledTimes(1);
    });

    it('trop de recherches (429)', () => {
      renderResults(state({ status: 'error', results: [], error: 'RATE_LIMITED' }));

      expect(screen.getByText(t.results.tooMany)).toBeTruthy();
    });

    it('localisation approximative indisponible (404) : on propose de chercher par zone, sans bouton « Réessayer »', () => {
      renderResults(state({ status: 'error', results: [], error: 'NOT_FOUND' }));

      expect(screen.getByText(t.approximate.unavailable)).toBeTruthy();
      expect(screen.queryByRole('button', { name: t.results.retry })).toBeNull();
    });
  });

  describe('localisation approximative', () => {
    it('annonce clairement que la position est approximative et que les distances ne sont pas affichées', () => {
      renderResults(
        state({ approximate: { city: 'Dakar' }, results: list(2).map((item) => ({ ...item, distanceMeters: null })) }),
      );

      expect(screen.getByText(/Dakar/)).toBeTruthy();
      expect(screen.getByText(/approximatif/)).toBeTruthy();
      // Aucune distance dans les cartes.
      expect(screen.queryByText(/\d\s?(m|km)\b/)).toBeNull();
    });

    it('sans ville connue : message générique', () => {
      renderResults(state({ approximate: { city: null } }));

      expect(screen.getByText(/approximatif/)).toBeTruthy();
    });
  });

  it('accessibilité : aucune violation (axe) pour la liste', async () => {
    const { container } = renderResults(state({ results: list(3), hasMore: true }));

    await expectNoA11yViolations(container);
  });
});
