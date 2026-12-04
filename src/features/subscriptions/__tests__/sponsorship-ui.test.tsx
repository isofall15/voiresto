// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/components/ui/__tests__/axe';
import fr from '@/messages/fr.json';
import type { PaymentRow, PaymentView, SubscriptionCardData } from '../types/subscription';

// Mise en avant côté restaurateur (prompt 22) : bloc sur la carte, bouton qui paie la mise en avant (et non
// l'abonnement), libellés de l'historique et de la page de retour.
vi.mock('server-only', () => ({}));

const { startPaymentAction, startSponsorshipPaymentAction, push } = vi.hoisted(() => ({
  startPaymentAction: vi.fn(),
  startSponsorshipPaymentAction: vi.fn(),
  push: vi.fn(),
}));
vi.mock('next-intl/server', async () => {
  const { fakeTranslations } = await import('./translations');
  return { getTranslations: (namespace?: string) => fakeTranslations(namespace)() };
});
vi.mock('@/i18n/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push }),
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('../actions/start-payment', () => ({ startPaymentAction, startSponsorshipPaymentAction }));
const loadOwnerPayment = vi.fn();
vi.mock('../queries/load-payment', () => ({ loadOwnerPayment }));

const { SubscriptionCard } = await import('../components/SubscriptionCard');
const { PaymentHistory } = await import('../components/PaymentHistory');
const { PaymentReturnScreen } = await import('../components/PaymentReturnScreen');

const ID = '33333333-3333-4333-8333-333333333333';
const REFERENCE = 'PAY-0123456789ABCDEF0123';
const txt = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ');

function renderWithMessages(node: React.ReactNode) {
  return render(
    <NextIntlClientProvider
      locale="fr"
      messages={{ subscriptions: fr.subscriptions, manageRestaurants: fr.manageRestaurants, auth: { errors: fr.auth.errors } }}
    >
      {node}
    </NextIntlClientProvider>,
  );
}

type Offer = NonNullable<SubscriptionCardData['sponsorship']>;
const offer = (patch: Partial<Offer> = {}): Offer => ({
  activeUntil: null,
  price: { amountMinor: 5000, currencyCode: 'XOF', decimals: 0 },
  pendingReference: null,
  ...patch,
});
const card = (sponsorship: Offer | undefined, patch: Partial<SubscriptionCardData> = {}): SubscriptionCardData => ({
  restaurantId: ID,
  name: 'Chez Awa',
  restaurantStatus: 'active',
  subscriptionStatus: 'active',
  expiresAt: '2027-01-15T00:00:00.000Z',
  action: 'renew',
  price: { amountMinor: 3000, currencyCode: 'XOF', decimals: 0 },
  methods: ['wave'],
  pendingReference: null,
  paymentsClosed: false,
  ...(sponsorship ? { sponsorship } : {}),
  ...patch,
});

const section = () => screen.queryByRole('region', { name: /Mise en avant/ });
const renderCard = async (data: SubscriptionCardData) =>
  renderWithMessages(await SubscriptionCard({ card: data, locale: 'fr' }));

beforeEach(() => {
  startPaymentAction.mockReset();
  startSponsorshipPaymentAction.mockReset().mockResolvedValue({
    ok: true,
    data: { outcome: 'in_progress', reference: REFERENCE },
  });
  push.mockReset();
  loadOwnerPayment.mockReset();
});
afterEach(cleanup);

describe('carte d’un restaurant : mise en avant', () => {
  it('sans offre (restaurant non visible), aucun bloc', async () => {
    await renderCard(card(undefined));
    expect(screen.queryByText('Mise en avant')).toBeNull();
  });

  it('propose de se mettre en avant au prix fixé et paie la mise en avant, pas l’abonnement', async () => {
    const { container } = await renderCard(card(offer()));

    expect(section()).toBeTruthy();
    expect(txt(section()?.textContent)).toContain(txt('5 000 F CFA'));
    await userEvent.click(screen.getByRole('button', { name: fr.subscriptions.sponsorship.pay }));
    await userEvent.click(screen.getByRole('button', { name: 'Wave' }));

    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(startSponsorshipPaymentAction).toHaveBeenCalledWith({ restaurantId: ID, method: 'wave', locale: 'fr' });
    expect(startPaymentAction).not.toHaveBeenCalled();
    await expectNoA11yViolations(container);
  });

  it('en cours : l’échéance est annoncée et le bouton ajoute un mois', async () => {
    await renderCard(card(offer({ activeUntil: '2027-01-05T00:00:00.000Z' })));

    expect(txt(section()?.textContent)).toContain('2027');
    expect(screen.getByRole('button', { name: fr.subscriptions.sponsorship.extend })).toBeTruthy();
  });

  it('sans prix fixé par le propriétaire, rien n’est en vente', async () => {
    await renderCard(card(offer({ price: null })));

    expect(screen.getByText(fr.subscriptions.sponsorship.unavailable)).toBeTruthy();
    expect(screen.queryByRole('button', { name: fr.subscriptions.sponsorship.pay })).toBeNull();
  });

  it('un paiement en attente remplace le bouton', async () => {
    await renderCard(card(offer({ pendingReference: REFERENCE })));

    expect(screen.queryByRole('button', { name: fr.subscriptions.sponsorship.pay })).toBeNull();
    const links = screen.getAllByRole('link').map((link) => link.getAttribute('href'));
    expect(links).toContain(`/dashboard/subscriptions/return?ref=${REFERENCE}`);
  });

  it('paiements fermés : aucun bouton', async () => {
    await renderCard(card(offer(), { paymentsClosed: true }));
    expect(screen.queryByRole('button', { name: fr.subscriptions.sponsorship.pay })).toBeNull();
  });
});

const row: PaymentRow = {
  reference: REFERENCE,
  restaurantName: 'Chez Awa',
  status: 'succeeded',
  amountMinor: 5000,
  currencyCode: 'XOF',
  decimals: 0,
  method: 'wave',
  initiatedAt: '2026-12-04T10:00:00.000Z',
};

describe('historique et retour de paiement', () => {
  it('un paiement de mise en avant est nommé comme tel, pas un abonnement', async () => {
    renderWithMessages(await PaymentHistory({ payments: [{ ...row, purpose: 'sponsorship' }], locale: 'fr' }));
    expect(screen.getByText(fr.subscriptions.sponsorship.label)).toBeTruthy();
    cleanup();
    renderWithMessages(await PaymentHistory({ payments: [row], locale: 'fr' }));
    expect(screen.queryByText(fr.subscriptions.sponsorship.label)).toBeNull();
  });

  it('le retour confirme la mise en avant et sa date', async () => {
    const view: PaymentView = {
      ...row,
      purpose: 'sponsorship',
      restaurantId: ID,
      failureCode: null,
      coversTo: '2027-01-04T10:00:00.000Z',
    };
    loadOwnerPayment.mockResolvedValue(view);

    const { container } = renderWithMessages(await PaymentReturnScreen({ locale: 'fr', reference: REFERENCE }));

    expect(txt(container.textContent)).toContain('mis en avant jusqu’au');
    expect(txt(container.textContent)).not.toContain('Votre abonnement est actif');
  });
});
