// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import fr from '@/messages/fr.json';
import type { SearchState } from '../services/use-search';

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={`/fr${href}`} {...rest}>
      {children}
    </a>
  ),
}));

const { SearchResults } = await import('../components/SearchResults');

const failed = (error: SearchState['error']): SearchState => ({
  status: 'error',
  results: [],
  hasMore: false,
  more: 'idle',
  error,
  approximate: null,
});

function setOnline(value: boolean) {
  vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(value);
}

function renderResults(state: SearchState, onRetry = vi.fn()) {
  const view = render(
    <NextIntlClientProvider locale="fr" messages={{ search: fr.search }}>
      <SearchResults state={state} onLoadMore={() => undefined} onRetry={onRetry} />
    </NextIntlClientProvider>,
  );
  return { ...view, onRetry };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('SearchResults : état hors connexion (préparé pour l’application installable)', () => {
  it('échec réseau navigateur hors connexion : message « Vous êtes hors connexion » avec reprise', async () => {
    setOnline(false);
    const { onRetry } = renderResults(failed('NETWORK'));

    expect(screen.getByRole('heading', { level: 3, name: fr.search.offline.title })).toBeTruthy();
    expect(screen.getByText(fr.search.offline.hint)).toBeTruthy();
    expect(screen.queryByText(fr.search.results.error)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: fr.search.offline.retry }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('échec réseau alors que le navigateur se croit connecté : l’erreur ordinaire, avec « Réessayer »', () => {
    setOnline(true);
    renderResults(failed('NETWORK'));

    expect(screen.getByText(fr.search.results.error)).toBeTruthy();
    expect(screen.queryByText(fr.search.offline.title)).toBeNull();
  });

  it('une autre erreur (serveur, quota) n’est jamais présentée comme une absence de connexion', () => {
    setOnline(false);
    renderResults(failed('RATE_LIMITED'));

    expect(screen.getByText(fr.search.results.tooMany)).toBeTruthy();
    expect(screen.queryByText(fr.search.offline.title)).toBeNull();
  });

  it('au retour du réseau, la recherche échouée est relancée UNE fois, toute seule', () => {
    setOnline(false);
    const { onRetry } = renderResults(failed('NETWORK'));
    expect(onRetry).not.toHaveBeenCalled();

    act(() => {
      setOnline(true);
      window.dispatchEvent(new Event('online'));
    });

    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('ne relance rien au retour du réseau si la recherche n’avait pas échoué faute de réseau', () => {
    setOnline(false);
    const { onRetry } = renderResults({ ...failed(null), status: 'ready' });

    act(() => {
      setOnline(true);
      window.dispatchEvent(new Event('online'));
    });

    expect(onRetry).not.toHaveBeenCalled();
  });
});
