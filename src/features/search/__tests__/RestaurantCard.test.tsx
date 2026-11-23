// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/components/ui/__tests__/axe';
import fr from '@/messages/fr.json';
import type { SearchResultView } from '../types/search';

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={`/fr${href}`} {...rest}>
      {children}
    </a>
  ),
}));
/* eslint-disable @next/next/no-img-element -- double de next/image : le test ne regarde que les attributs */
vi.mock('next/image', () => ({
  default: ({ src, alt, unoptimized }: { src: string; alt: string; unoptimized?: boolean }) => (
    <img src={src} alt={alt} data-unoptimized={String(Boolean(unoptimized))} />
  ),
}));
/* eslint-enable @next/next/no-img-element */

const { RestaurantCard } = await import('../components/RestaurantCard');

const t = fr.search.card;
const txt = (text: string) => text.replace(/ /g, ' ');

const restaurant = (patch: Partial<SearchResultView> = {}): SearchResultView => ({
  id: '7a000000-0000-4000-8000-000000000001',
  slug: 'chez-awa',
  name: 'Chez Awa',
  thumbnailUrl: 'https://exemple.test/storage/v1/object/sign/restaurant-photos/a/b.webp?token=abc',
  distanceMeters: 237,
  phoneCountryCode: '221',
  phoneNumber: '77 123 45 67',
  ...patch,
});

function renderCard(
  props: Partial<Parameters<typeof RestaurantCard>[0]> = {},
  locale: 'fr' | 'en' = 'fr',
  messages: unknown = fr,
) {
  return render(
    <NextIntlClientProvider locale={locale} messages={messages as typeof fr}>
      <RestaurantCard restaurant={restaurant()} {...props} />
    </NextIntlClientProvider>,
  );
}

afterEach(cleanup);

describe('RestaurantCard : la carte publique d\'un restaurant', () => {
  it('affiche la photo principale (adresse signée, servie telle quelle), le nom, la distance et les deux boutons', () => {
    renderCard();
    const card = screen.getByRole('article');

    const image = within(card).getByRole('img', { name: txt(t.photoAlt.replace('{name}', 'Chez Awa')) });
    expect(image.getAttribute('src')).toContain('/sign/restaurant-photos/a/b.webp?token=abc');
    expect(image.getAttribute('data-unoptimized')).toBe('true');
    expect(within(card).getByRole('heading', { name: 'Chez Awa', level: 3 })).toBeTruthy();
    expect(within(card).getByText(/240\s?m/)).toBeTruthy();
    expect(within(card).getByRole('link', { name: txt(t.whatsappLabel.replace('{name}', 'Chez Awa')) })).toBeTruthy();
    expect(within(card).getByRole('link', { name: txt(t.menuLabel.replace('{name}', 'Chez Awa')) })).toBeTruthy();
  });

  it('WhatsApp : lien https://wa.me/ avec le numéro international nettoyé, nouvel onglet, rel noopener noreferrer', () => {
    renderCard();
    const link = screen.getByRole('link', { name: /WhatsApp/ });

    expect(link.getAttribute('href')).toBe('https://wa.me/221771234567');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    // Fond vert 700, texte blanc en gras, pictogramme WhatsApp (charte).
    expect(link.className).toMatch(/bg-green-700/);
    expect(link.className).toMatch(/text-white/);
    expect(link.className).toMatch(/font-bold/);
    expect(link.querySelector('svg')).not.toBeNull();
  });

  it('numéro mal formé : AUCUN bouton WhatsApp (jamais de lien cassé), le menu reste accessible', () => {
    renderCard({ restaurant: restaurant({ phoneNumber: '12ab34;', phoneCountryCode: '221' }) });

    expect(screen.queryByRole('link', { name: /WhatsApp/ })).toBeNull();
    expect(screen.getByRole('link', { name: /Voir le menu/ })).toBeTruthy();
  });

  it('« Voir le menu » : lien vers la page publique du restaurant', () => {
    renderCard();

    expect(screen.getByRole('link', { name: /Voir le menu/ }).getAttribute('href')).toBe('/fr/restaurants/chez-awa');
  });

  it('sans photo : un cadre neutre avec le pictogramme du restaurant et un texte alternatif', () => {
    renderCard({ restaurant: restaurant({ thumbnailUrl: null }) });

    expect(screen.getByRole('img', { name: t.noPhoto })).toBeTruthy();
  });

  it('distance : mètres sous 1 km, kilomètres au-delà, selon la langue', () => {
    renderCard({ restaurant: restaurant({ distanceMeters: 1234 }) });
    expect(screen.getByText(/1,2\s?km/)).toBeTruthy();
    cleanup();

    renderCard({ restaurant: restaurant({ distanceMeters: 1234 }) }, 'en', { search: { card: { ...t, distanceLabel: 'Distance: {distance}' } } });
    expect(screen.getByText(/1\.2\s?km/)).toBeTruthy();
  });

  it('jamais de distance quand elle est nulle (zone, localisation approximative) ou masquée', () => {
    renderCard({ restaurant: restaurant({ distanceMeters: null }) });
    expect(screen.queryByText(/\d\s?(m|km)\b/)).toBeNull();
    cleanup();

    renderCard({ showDistance: false });
    expect(screen.queryByText(/\d\s?(m|km)\b/)).toBeNull();
  });

  it('un nom venu des données est affiché comme TEXTE (jamais interprété comme du code)', () => {
    renderCard({ restaurant: restaurant({ name: '<img src=x onerror=alert(1)>' }) });

    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('<img src=x onerror=alert(1)>');
    expect(document.querySelector('img[onerror]')).toBeNull();
  });

  it('accessibilité : aucune violation (axe)', async () => {
    const { container } = renderCard();

    await expectNoA11yViolations(container);
  });

  it('cibles tactiles de 48 px au moins pour les deux boutons', () => {
    renderCard();

    for (const link of [screen.getByRole('link', { name: /WhatsApp/ }), screen.getByRole('link', { name: /Voir le menu/ })]) {
      expect(link.className).toMatch(/min-h-12/);
    }
  });
});
