// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/components/ui/__tests__/axe';

// Bannière publique (prompt 22) : discrète, marquée « Publicité », jamais bloquante, sans script tiers.
/* eslint-disable @next/next/no-img-element -- double de next/image : le test ne regarde que les attributs */
vi.mock('next/image', () => ({
  default: ({ src, alt }: { src: string; alt: string }) => <img src={src} alt={alt} />,
}));
/* eslint-enable @next/next/no-img-element */

const { AdBanner } = await import('../components/AdBanner');

const ad = { advertiser: 'Annonceur d’essai', imageUrl: 'https://exemple.test/a.webp', href: 'https://exemple.com/' };
const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const answer = (body: unknown, ok = true) => fetchMock.mockResolvedValue({ ok, json: async () => body });

describe('AdBanner', () => {
  it('est marquée « Publicité » et ouvre le site de l’annonceur sans lui donner la main sur la page', async () => {
    answer({ ad });
    const { container } = render(<AdBanner placement="home_bottom" locale="fr" label="Publicité" />);

    const link = await screen.findByRole('link', { name: ad.advertiser });
    expect(screen.getByRole('complementary', { name: 'Publicité' })).toBeTruthy();
    expect(screen.getByText('Publicité')).toBeTruthy();
    expect(link.getAttribute('href')).toBe(ad.href);
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer sponsored');
    expect(container.querySelector('script, iframe')).toBeNull();
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/ads?placement=home_bottom&locale=fr');
    await expectNoA11yViolations(container);
  });

  it.each([
    ['aucune publicité', () => answer({ ad: null })],
    ['réponse en erreur', () => answer(null, false)],
    ['réseau coupé', () => fetchMock.mockRejectedValue(new TypeError('hors ligne'))],
  ])('%s : rien n’est affiché, pas même un emplacement vide', async (_name, arrange) => {
    arrange();
    const { container } = render(<AdBanner placement="search_bottom" locale="fr" label="Publicité" />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await Promise.resolve();
    expect(container.innerHTML).toBe('');
  });
});
