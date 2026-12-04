// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/components/ui/__tests__/axe';
import fr from '@/messages/fr.json';
import { dish, restaurantSnapshot, service } from './snapshot';

vi.mock('next-intl/server', async () => {
  const { fakeTranslations } = await import('./translations');
  const messages = (await import('@/messages/fr.json')).default;
  return { getTranslations: (namespace?: string) => fakeTranslations(namespace)(), getMessages: async () => messages };
});
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={`/fr${href}`} {...rest}>
      {children}
    </a>
  ),
}));
/* eslint-disable @next/next/no-img-element -- double de next/image */
vi.mock('next/image', () => ({
  default: ({ src, alt, priority }: { src: string; alt: string; priority?: boolean }) => (
    <img src={src} alt={alt} data-priority={String(Boolean(priority))} />
  ),
}));
/* eslint-enable @next/next/no-img-element */

// `OpenNow` est un composant SERVEUR asynchrone (il lit les messages) : le rendu de test du navigateur ne sait pas l'attendre. Double
// synchrone qui rend directement l'îlot client (l'enveloppe serveur a son propre test, OpenNow.test.tsx).
vi.mock('../components/OpenNow', async () => {
  const { OpenNowIndicator } = await import('../components/OpenNowIndicator');
  return {
    OpenNow: ({ timezone, services }: { timezone: string; services: { kind: string; startTime: string | null; endTime: string | null }[] }) => (
      <OpenNowIndicator timezone={timezone} services={services as never} />
    ),
  };
});

const { RestaurantPage } = await import('../components/RestaurantPage');
const { RestaurantMenusPage } = await import('../components/RestaurantMenusPage');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(new Date('2026-11-24T12:30:00Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

async function renderPage(patch: Parameters<typeof restaurantSnapshot>[0] = {}) {
  const page = await RestaurantPage({ restaurant: restaurantSnapshot(patch), locale: 'fr' });
  return render(
    <NextIntlClientProvider locale="fr" messages={fr}>
      {page}
    </NextIntlClientProvider>,
  );
}

async function renderMenus(patch: Parameters<typeof restaurantSnapshot>[0] = {}) {
  const page = await RestaurantMenusPage({ restaurant: restaurantSnapshot(patch), locale: 'fr' });
  return render(
    <NextIntlClientProvider locale="fr" messages={fr}>
      {page}
    </NextIntlClientProvider>,
  );
}

describe('page publique d’un restaurant', () => {
  it('affiche le nom (seul titre de premier niveau), la localisation en texte et un seul repère principal', async () => {
    await renderPage();

    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1, name: 'Chez Awa' })).toBeTruthy();
    expect(screen.getByText('Plateau, Dakar, Sénégal')).toBeTruthy();
    // Aucune carte interactive : ni cadre intégré, ni script.
    expect(document.querySelector('iframe, canvas, script')).toBeNull();
  });

  it('WhatsApp et appel : liens générés, WhatsApp dans un nouvel onglet protégé', async () => {
    await renderPage();

    const whatsapp = screen.getByRole('link', { name: 'Écrire sur WhatsApp à Chez Awa' });
    expect(whatsapp.getAttribute('href')).toBe('https://wa.me/221771234567');
    expect(whatsapp.getAttribute('target')).toBe('_blank');
    expect(whatsapp.getAttribute('rel')).toBe('noopener noreferrer');
    expect(whatsapp.className).toContain('bg-green-700');
    expect(whatsapp.querySelector('svg')).not.toBeNull();
    const call = screen.getByRole('link', { name: 'Appeler Chez Awa' });
    expect(call.getAttribute('href')).toBe('tel:+221771234567');
    // Le numéro lisible reste affiché pour pouvoir le recopier, de gauche à droite même en arabe.
    expect(screen.getByText('+221 77 123 45 67').getAttribute('dir')).toBe('ltr');
  });

  it('un numéro inutilisable n’affiche aucun bouton de contact (jamais de lien cassé)', async () => {
    await renderPage({ phoneNumber: 'abc' });

    expect(screen.queryByRole('link', { name: /WhatsApp/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /Appeler/ })).toBeNull();
  });

  it('horaires des QUATRE services : ceux qui ne sont pas proposés sont dits tels, la fin le lendemain est signalée', async () => {
    await renderPage();

    const hours = screen.getByRole('region', { name: 'Horaires' });
    const rows = within(hours).getAllByRole('listitem');
    expect(rows).toHaveLength(4);
    const byService = (kind: string) => rows.find((row) => row.getAttribute('data-service') === kind)!;
    expect(byService('lunch').textContent).toContain('11:00 – 15:00');
    expect(byService('dinner').textContent).toContain('22:00 – 02:00');
    expect(byService('dinner').textContent).toContain('jusqu’au lendemain');
    expect(byService('breakfast').textContent).toContain('Non proposé');
    expect(byService('snack').textContent).toContain('Non proposé');
  });

  it('un service actif sans horaires : « Horaires non précisés »', async () => {
    await renderPage({ services: [service('lunch')] });

    const lunch = within(screen.getByRole('region', { name: 'Horaires' })).getAllByRole('listitem').find((row) => row.getAttribute('data-service') === 'lunch')!;
    expect(lunch.textContent).toContain('Horaires non précisés');
  });

  it('aperçu des menus : quatre plats au plus par service (MenuSection) et un lien vers tous les menus', async () => {
    await renderPage();

    const lunch = document.querySelector('section[data-category="lunch"]')!;
    expect(within(lunch as HTMLElement).getAllByRole('article')).toHaveLength(4);
    const dinner = document.querySelector('section[data-category="dinner"]')!;
    expect(within(dinner as HTMLElement).getAllByRole('article')).toHaveLength(1);
    const all = screen.getByRole('link', { name: 'Voir tous les menus de Chez Awa' });
    expect(all.getAttribute('href')).toBe('/fr/restaurants/chez-awa-k3j9x2/menus');
  });

  it('sans aucun plat : une phrase claire, pas de lien vers les menus', async () => {
    await renderPage({ services: [service('lunch', { startTime: '11:00', endTime: '15:00' })] });

    expect(screen.getByText('Ce restaurant n’a pas encore publié de menu.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Voir tous les menus/ })).toBeNull();
  });

  it('galerie : photo principale prioritaire, vignettes en liens protégés', async () => {
    await renderPage();

    const gallery = screen.getByRole('region', { name: 'Photos du restaurant' });
    const hero = within(gallery).getByRole('img', { name: 'Photo 1 de Chez Awa' });
    expect(hero.getAttribute('src')).toBe('https://exemple.test/p1.webp');
    expect(hero.getAttribute('data-priority')).toBe('true');
    const thumbnails = within(within(gallery).getByRole('list', { name: 'Autres photos' })).getAllByRole('link');
    expect(thumbnails).toHaveLength(2);
    for (const link of thumbnails) {
      expect(link.getAttribute('target')).toBe('_blank');
      expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    }
    expect(within(gallery).getByRole('img', { name: 'Photo 2 de Chez Awa' }).getAttribute('data-priority')).toBe('false');
  });

  it('sans photo : un cadre neutre avec pictogramme et nom accessible', async () => {
    await renderPage({ photos: [] });

    expect(screen.getByRole('img', { name: 'Aucune photo pour le moment' })).toBeTruthy();
  });

  it('une description n’est JAMAIS interprétée : balises, gestionnaires et liens restent du texte', async () => {
    const hostile = 'Bienvenue <script>window.__pwned = 1</script> <img src=x onerror="window.__pwned = 2">\n[lien](javascript:window.__pwned=3)';
    await renderPage({
      name: 'Chez <b>Awa</b>',
      description: hostile,
      services: [service('lunch', { startTime: '11:00', endTime: '15:00', menus: [dish(1, { name: '<i>Plat</i>', description: '<a href="javascript:alert(1)">piège</a>' })] })],
    });

    expect(document.querySelector('script')).toBeNull();
    expect(document.querySelector('main img[onerror]')).toBeNull();
    expect(document.querySelector('main b, main i')).toBeNull();
    expect(document.querySelector('a[href^="javascript"]')).toBeNull();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Chez <b>Awa</b>');
    expect(screen.getByText(/<script>window.__pwned = 1<\/script>/)).toBeTruthy();
    expect(screen.getByText('<a href="javascript:alert(1)">piège</a>')).toBeTruthy();
    expect((window as unknown as { __pwned?: number }).__pwned).toBeUndefined();
  });

  it('« ouvert maintenant » : calculé avec l’heure du restaurant, après l’hydratation', async () => {
    await renderPage();

    // 12:30 à Dakar : le déjeuner (11:00 – 15:00) est en cours.
    const status = screen.getByRole('status');
    expect(status.textContent).toContain('Ouvert maintenant');
    expect(status.textContent).toContain('jusqu’à 15:00');
  });

  it('ne contient aucune donnée privée : le cliché public n’en a pas, le HTML non plus', async () => {
    const { container } = await renderPage();

    for (const secret of ['owner', 'email', 'subscription', 'expires', 'is_publicly_visible', 'latitude', 'longitude', 'service_role']) {
      expect(container.innerHTML.toLowerCase(), secret).not.toContain(secret.toLowerCase());
    }
  });

  it('ne présente aucune violation d’accessibilité', async () => {
    const { container } = await renderPage();

    await expectNoA11yViolations(container);
  });
});

describe('page publique des menus', () => {
  it('montre les QUATRE services, tous les plats de ceux qui en ont, une explication pour les autres', async () => {
    await renderMenus();

    expect(screen.getByRole('heading', { level: 1, name: 'Menus de Chez Awa' })).toBeTruthy();
    for (const kind of ['breakfast', 'lunch', 'snack', 'dinner']) {
      expect(document.querySelectorAll(`section[data-category="${kind}"]`), kind).toHaveLength(1);
    }
    expect(within(document.querySelector('section[data-category="lunch"]') as HTMLElement).getAllByRole('article')).toHaveLength(6);
    expect(document.querySelector('section[data-category="lunch"]')!.textContent).toContain('11:00 – 15:00');
    expect(document.querySelector('section[data-category="breakfast"]')!.textContent).toContain('Ce service n’est pas proposé.');
  });

  it('un service actif sans plat garde ses horaires et dit « Aucun plat pour ce service. »', async () => {
    await renderMenus({ services: [service('snack', { startTime: '16:00', endTime: '18:00' })] });

    const snack = document.querySelector('section[data-category="snack"]')!;
    expect(snack.textContent).toContain('16:00 – 18:00');
    expect(snack.textContent).toContain('Aucun plat pour ce service.');
  });

  it('retour vers le restaurant, contacts, et aucune violation d’accessibilité', async () => {
    const { container } = await renderMenus();

    expect(screen.getByRole('link', { name: 'Retour à Chez Awa' }).getAttribute('href')).toBe('/fr/restaurants/chez-awa-k3j9x2');
    expect(screen.getByRole('link', { name: 'Écrire sur WhatsApp à Chez Awa' }).getAttribute('href')).toBe('https://wa.me/221771234567');
    expect(screen.getByRole('link', { name: 'Appeler Chez Awa' }).getAttribute('href')).toBe('tel:+221771234567');
    await expectNoA11yViolations(container);
  });
});

describe('textes du restaurateur dans leur langue (prompt 23)', () => {
  const about = () => document.querySelector('section[aria-labelledby="restaurant-about"] > div') as HTMLElement;
  const dishBlock = () => screen.getByRole('heading', { name: 'Plat 1' }).closest('[dir]') as HTMLElement;

  it('la description et les plats portent la langue du restaurant et son sens, pas ceux de l’écran', async () => {
    await renderPage({ primaryLocale: 'ar' });

    expect(about().getAttribute('lang')).toBe('ar');
    expect(about().getAttribute('dir')).toBe('rtl');
    expect(dishBlock().getAttribute('lang')).toBe('ar');
    expect(dishBlock().getAttribute('dir')).toBe('rtl');
  });

  it('page des menus : même règle', async () => {
    await renderMenus({ primaryLocale: 'es' });

    expect(dishBlock().getAttribute('lang')).toBe('es');
    expect(dishBlock().getAttribute('dir')).toBe('ltr');
  });

  it('langue inconnue : le navigateur devine le sens d’après le texte', async () => {
    await renderPage({ primaryLocale: undefined });

    expect(about().getAttribute('dir')).toBe('auto');
    expect(about().getAttribute('lang')).toBeNull();
  });
});
