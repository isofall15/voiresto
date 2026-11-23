// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/components/ui/__tests__/axe';
import fr from '@/messages/fr.json';
import { RESTAURANT_STATUSES, SUBSCRIPTION_STATUSES, type RestaurantSummary } from '../types/restaurant';

const { archiveRestaurantAction, refresh } = vi.hoisted(() => ({
  archiveRestaurantAction: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock('@/i18n/navigation', () => ({
  useRouter: () => ({ refresh, push: vi.fn() }),
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('../actions/archive-restaurant', () => ({ archiveRestaurantAction }));
// next/image sans serveur d'images : le test ne regarde que les attributs de l'image.
/* eslint-disable @next/next/no-img-element -- double de next/image : le test ne regarde que les attributs */
vi.mock('next/image', () => ({
  default: ({ src, alt, unoptimized }: { src: string; alt: string; unoptimized?: boolean }) => (
    <img src={src} alt={alt} data-unoptimized={String(Boolean(unoptimized))} />
  ),
}));
/* eslint-enable @next/next/no-img-element */

const { RestaurantStatusBadge, SubscriptionBadge } = await import('../components/StatusBadges');
const { RestaurantCard } = await import('../components/RestaurantCard');
const { RestaurantsSection } = await import('../components/RestaurantsSection');
const { ArchiveRestaurant } = await import('../components/ArchiveRestaurant');

const txt = (text: string) => text.replace(/ /g, ' ');

function renderWithMessages(node: React.ReactNode) {
  return render(
    <NextIntlClientProvider
      locale="fr"
      messages={{ manageRestaurants: fr.manageRestaurants, auth: { errors: fr.auth.errors } }}
    >
      {node}
    </NextIntlClientProvider>,
  );
}

const restaurant = (patch: Partial<RestaurantSummary> = {}): RestaurantSummary => ({
  id: 'r-1',
  name: 'Chez Awa',
  status: 'pending_payment',
  subscriptionStatus: 'pending',
  photo: null,
  ...patch,
});

// jsdom n'implémente pas l'élément <dialog> modal : on simule showModal() et close().
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});

beforeEach(() => {
  archiveRestaurantAction.mockReset();
  refresh.mockReset();
});
afterEach(cleanup);

describe('badges de statut : icône, couleur et texte', () => {
  it.each(RESTAURANT_STATUSES)('statut « %s » : texte traduit, pictogramme et teinte', (status) => {
    const { container } = renderWithMessages(<RestaurantStatusBadge status={status} />);

    const badge = screen.getByText(fr.manageRestaurants.status[status]);
    expect(badge.closest('[data-status]')?.getAttribute('data-status')).toBe(status);
    // Un pictogramme accompagne toujours le texte (la couleur ne porte jamais seule le sens).
    expect(container.querySelector('svg')).not.toBeNull();
  });

  it('les six statuts ont six pictogrammes différents', () => {
    const shapes = RESTAURANT_STATUSES.map((status) => {
      const { container, unmount } = renderWithMessages(<RestaurantStatusBadge status={status} />);
      const markup = container.querySelector('svg')?.innerHTML ?? '';
      unmount();
      return markup;
    });

    expect(new Set(shapes).size).toBe(RESTAURANT_STATUSES.length);
  });

  it.each(SUBSCRIPTION_STATUSES)('abonnement « %s » : texte traduit et pictogramme', (status) => {
    const { container } = renderWithMessages(<SubscriptionBadge status={status} />);

    expect(screen.getByText(fr.manageRestaurants.subscription[status])).toBeTruthy();
    expect(container.querySelector('svg')).not.toBeNull();
  });

  it('actif = teinte « succès », suspendu = teinte « erreur », attente de paiement = teinte « alerte »', () => {
    const { container } = renderWithMessages(
      <>
        <RestaurantStatusBadge status="active" />
        <RestaurantStatusBadge status="suspended" />
        <RestaurantStatusBadge status="pending_payment" />
      </>,
    );

    const classes = Array.from(container.querySelectorAll('[data-status]')).map((node) => node.className);
    expect(classes[0]).toContain('bg-success-bg');
    expect(classes[1]).toContain('bg-error-bg');
    expect(classes[2]).toContain('bg-warning-bg');
  });
});

describe('RestaurantCard', () => {
  it('montre le nom, le statut et l’abonnement ; la carte entière mène à la fiche', async () => {
    const { container } = renderWithMessages(<RestaurantCard restaurant={restaurant()} />);

    const link = screen.getByRole('link', { name: 'Chez Awa' });
    expect(link.getAttribute('href')).toBe('/dashboard/restaurants/r-1');
    expect(screen.getByText(fr.manageRestaurants.status.pending_payment)).toBeTruthy();
    expect(screen.getByText(fr.manageRestaurants.subscription.pending)).toBeTruthy();
    await expectNoA11yViolations(container);
  });

  it('affiche la photo principale par le composant d’image (adresse signée, sans optimiseur) avec son texte alternatif', () => {
    renderWithMessages(
      <RestaurantCard restaurant={restaurant({ photo: { url: 'https://exemple.test/sign/a.webp?token=t', alt: 'Chez Awa' } })} />,
    );

    const image = screen.getByAltText('Chez Awa');
    expect(image.getAttribute('src')).toContain('/sign/a.webp');
    expect(image.getAttribute('data-unoptimized')).toBe('true');
  });

  it('sans photo : cadre neutre avec le pictogramme du restaurant et un texte alternatif', () => {
    renderWithMessages(<RestaurantCard restaurant={restaurant()} />);

    expect(screen.getByRole('img', { name: fr.manageRestaurants.list.noPhoto })).toBeTruthy();
  });
});

describe('RestaurantsSection', () => {
  it('état vide illustré : titre, phrase courte et bouton d’ajout bien visible', async () => {
    const { container } = renderWithMessages(<RestaurantsSection restaurants={[]} />);

    expect(screen.getByRole('heading', { name: txt(fr.manageRestaurants.list.emptyTitle) })).toBeTruthy();
    expect(screen.getAllByRole('link', { name: fr.manageRestaurants.list.add })).toHaveLength(1);
    expect(screen.getByRole('link', { name: fr.manageRestaurants.list.add }).getAttribute('href')).toBe(
      '/dashboard/restaurants/new',
    );
    expect(container.querySelector('svg')).not.toBeNull();
    await expectNoA11yViolations(container);
  });

  it('plusieurs restaurants : une carte chacun (aucune limite), bouton d’ajout, pas d’état vide', () => {
    const many = Array.from({ length: 7 }, (_, index) =>
      restaurant({ id: `r-${index}`, name: `Restaurant ${index}`, status: 'active', subscriptionStatus: 'active' }),
    );

    renderWithMessages(<RestaurantsSection restaurants={many} />);

    expect(screen.getAllByRole('article')).toHaveLength(7);
    expect(screen.queryByText(txt(fr.manageRestaurants.list.emptyTitle))).toBeNull();
    expect(screen.getByRole('link', { name: fr.manageRestaurants.list.add })).toBeTruthy();
  });
});

describe('ArchiveRestaurant : confirmation explicite', () => {
  const t = fr.manageRestaurants.archive;

  it('un premier clic n’archive rien : il ouvre la fenêtre de confirmation', async () => {
    const u = userEvent.setup();
    renderWithMessages(<ArchiveRestaurant restaurantId="r-1" />);

    await u.click(screen.getByRole('button', { name: t.open }));

    expect(archiveRestaurantAction).not.toHaveBeenCalled();
    expect(await screen.findByText(t.text)).toBeTruthy();
  });

  it('« Oui, archiver » envoie la confirmation explicite puis rafraîchit la fiche', async () => {
    const u = userEvent.setup();
    archiveRestaurantAction.mockResolvedValue({ ok: true, data: { restaurantId: 'r-1' } });
    renderWithMessages(<ArchiveRestaurant restaurantId="r-1" />);
    await u.click(screen.getByRole('button', { name: t.open }));

    await u.click(await screen.findByRole('button', { name: t.confirm }));

    await waitFor(() => expect(archiveRestaurantAction).toHaveBeenCalledWith({ restaurantId: 'r-1', confirm: true }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it('« Non, garder » ferme la fenêtre sans rien archiver', async () => {
    const u = userEvent.setup();
    renderWithMessages(<ArchiveRestaurant restaurantId="r-1" />);
    await u.click(screen.getByRole('button', { name: t.open }));
    const dialog = await screen.findByRole('dialog');

    await u.click(within(dialog).getByRole('button', { name: t.cancel, hidden: true }));

    expect(archiveRestaurantAction).not.toHaveBeenCalled();
  });

  it('une erreur du serveur est signalée sans détail technique', async () => {
    const u = userEvent.setup();
    archiveRestaurantAction.mockResolvedValue({ ok: false, error: { code: 'FORBIDDEN', errorId: 'err_1' } });
    renderWithMessages(<ArchiveRestaurant restaurantId="r-1" />);
    await u.click(screen.getByRole('button', { name: t.open }));

    await u.click(await screen.findByRole('button', { name: t.confirm }));

    expect(await screen.findByText(fr.auth.errors.form.generic)).toBeTruthy();
    expect(refresh).not.toHaveBeenCalled();
  });
});
