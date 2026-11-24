// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fr from '@/messages/fr.json';
import type { PaymentRow, SubscriptionCardData } from '../types/subscription';

vi.mock('server-only', () => ({}));
vi.mock('next-intl/server', async () => {
  const { fakeTranslations } = await import('./translations');
  return { getTranslations: (namespace?: string) => fakeTranslations(namespace)() };
});
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const listOwnerPayments = vi.fn();
const listSubscriptionCards = vi.fn();
vi.mock('../queries/list-payments', () => ({ listOwnerPayments }));
vi.mock('../queries/list-subscriptions', () => ({ listSubscriptionCards }));

// Les cartes et l'historique sont des composants serveur asynchrones, testés à part : ici on ne vérifie que l'assemblage.
vi.mock('../components/SubscriptionCard', () => ({
  SubscriptionCard: ({ card }: { card: SubscriptionCardData }) => <article>{card.name}</article>,
}));
vi.mock('../components/PaymentHistory', () => ({
  PaymentHistory: ({ payments }: { payments: PaymentRow[] }) => (
    <section data-testid="history">{payments.length}</section>
  ),
}));

const { SubscriptionsScreen } = await import('../components/SubscriptionsScreen');

const card = (name: string): SubscriptionCardData => ({
  restaurantId: name,
  name,
  restaurantStatus: 'pending_payment',
  subscriptionStatus: 'pending',
  expiresAt: null,
  action: 'pay',
  price: { amountMinor: 3000, currencyCode: 'XOF', decimals: 0 },
  methods: ['wave'],
  pendingReference: null,
  paymentsClosed: true,
});

async function renderScreen() {
  const element = await SubscriptionsScreen({ locale: 'fr' });
  return render(
    <NextIntlClientProvider locale="fr" messages={{ subscriptions: fr.subscriptions }}>
      {element}
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  listOwnerPayments.mockReset().mockResolvedValue([]);
  listSubscriptionCards.mockReset();
});
afterEach(cleanup);

describe('SubscriptionsScreen', () => {
  it('assemble une carte par restaurant puis l’historique, sous un titre de niveau 1', async () => {
    listSubscriptionCards.mockResolvedValue({
      cards: [card('Chez Awa'), card('Chez Fatou')],
      paymentsClosed: false,
    });
    listOwnerPayments.mockResolvedValue([{}, {}, {}]);
    await renderScreen();
    expect(screen.getByRole('heading', { level: 1, name: 'Abonnements' })).toBeTruthy();
    expect(screen.getAllByRole('article').map((node) => node.textContent)).toEqual([
      'Chez Awa',
      'Chez Fatou',
    ]);
    expect(screen.getByTestId('history').textContent).toBe('3');
    expect(screen.queryByText(/ouvrira bientôt/)).toBeNull();
  });

  it('quand aucun prestataire n’est activé : l’avis « le paiement ouvrira bientôt » est donné une seule fois', async () => {
    listSubscriptionCards.mockResolvedValue({
      cards: [card('Chez Awa'), card('Chez Fatou')],
      paymentsClosed: true,
    });
    await renderScreen();
    expect(screen.getAllByText(/Le paiement en ligne ouvrira bientôt/)).toHaveLength(1);
  });

  it('sans restaurant à payer : message simple', async () => {
    listSubscriptionCards.mockResolvedValue({ cards: [], paymentsClosed: false });
    await renderScreen();
    expect(screen.getByText('Vous n’avez aucun restaurant à payer pour le moment.')).toBeTruthy();
    expect(screen.queryByRole('article')).toBeNull();
  });

  it('un lien ramène à l’accueil de l’espace restaurateur', async () => {
    listSubscriptionCards.mockResolvedValue({ cards: [], paymentsClosed: false });
    await renderScreen();
    expect(screen.getByRole('link', { name: 'Retour à l’accueil' }).getAttribute('href')).toBe(
      '/dashboard',
    );
  });
});
