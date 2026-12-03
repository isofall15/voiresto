// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/components/ui/__tests__/axe';
import fr from '@/messages/fr.json';
import type { PaymentRow, PaymentView, SubscriptionCardData } from '../types/subscription';

vi.mock('server-only', () => ({}));

const { startPaymentAction, refresh, push } = vi.hoisted(() => ({
  startPaymentAction: vi.fn(),
  refresh: vi.fn(),
  push: vi.fn(),
}));

vi.mock('next-intl/server', async () => {
  const { fakeTranslations } = await import('./translations');
  return { getTranslations: (namespace?: string) => fakeTranslations(namespace)() };
});
vi.mock('@/i18n/navigation', () => ({
  useRouter: () => ({ refresh, push }),
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('../actions/start-payment', () => ({ startPaymentAction }));

const loadOwnerPayment = vi.fn();
vi.mock('../queries/load-payment', () => ({ loadOwnerPayment }));

const { PayPanel } = await import('../components/PayPanel');
const { PaymentWatcher, REFRESH_INTERVAL_MS, MAX_AUTOMATIC_REFRESHES } =
  await import('../components/PaymentWatcher');
const { PaymentStatusBadge } = await import('../components/PaymentStatusBadge');
const { SubscriptionCard } = await import('../components/SubscriptionCard');
const { PaymentReturnScreen } = await import('../components/PaymentReturnScreen');
const { PaymentHistory } = await import('../components/PaymentHistory');

const RESTAURANT_ID = '33333333-3333-4333-8333-333333333333';
const REFERENCE = 'PAY-0123456789ABCDEF0123';
const txt = (text: string | null | undefined) => (text ?? '').replace(/[  ]/g, ' ');

function renderWithMessages(node: React.ReactNode) {
  return render(
    <NextIntlClientProvider
      locale="fr"
      messages={{
        subscriptions: fr.subscriptions,
        manageRestaurants: fr.manageRestaurants,
        auth: { errors: fr.auth.errors },
      }}
    >
      {node}
    </NextIntlClientProvider>,
  );
}

const card = (patch: Partial<SubscriptionCardData> = {}): SubscriptionCardData => ({
  restaurantId: RESTAURANT_ID,
  name: 'Chez Awa',
  restaurantStatus: 'pending_payment',
  subscriptionStatus: 'pending',
  expiresAt: null,
  action: 'pay',
  price: { amountMinor: 3000, currencyCode: 'XOF', decimals: 0 },
  methods: ['wave', 'orange_money', 'card'],
  pendingReference: null,
  paymentsClosed: false,
  ...patch,
});

const payment = (patch: Partial<PaymentView> = {}): PaymentView => ({
  reference: REFERENCE,
  restaurantId: RESTAURANT_ID,
  restaurantName: 'Chez Awa',
  status: 'pending',
  amountMinor: 3000,
  currencyCode: 'XOF',
  decimals: 0,
  method: 'wave',
  initiatedAt: '2026-11-24T10:00:00.000Z',
  failureCode: null,
  coversTo: null,
  ...patch,
});

let assign: ReturnType<typeof vi.fn>;
const originalLocation = window.location;

beforeEach(() => {
  startPaymentAction.mockReset();
  refresh.mockReset();
  push.mockReset();
  loadOwnerPayment.mockReset();
  assign = vi.fn();
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { ...originalLocation, assign },
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  Object.defineProperty(window, 'location', { configurable: true, value: originalLocation });
});

describe('PayPanel', () => {
  const props = {
    restaurantId: RESTAURANT_ID,
    locale: 'fr' as const,
    action: 'pay' as const,
    methods: ['wave', 'orange_money', 'card'] as never,
    priceLabel: '3 000 F CFA par mois',
  };

  it('montre d’abord le seul bouton « Payer » ; les moyens apparaissent au toucher', async () => {
    renderWithMessages(<PayPanel {...props} />);
    expect(screen.queryByRole('button', { name: 'Wave' })).toBeNull();
    await userEvent.click(await screen.findByRole('button', { name: 'Payer' }));
    expect(screen.getByRole('button', { name: 'Wave' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Orange Money' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Carte bancaire' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'MTN MoMo' })).toBeNull();
    expect(screen.getByText(txt('3 000 F CFA par mois'))).toBeTruthy();
  });

  it('affiche « Renouveler » pour un abonnement déjà payé', async () => {
    renderWithMessages(<PayPanel {...props} action="renew" />);
    expect(await screen.findByRole('button', { name: 'Renouveler' })).toBeTruthy();
  });

  it('n’envoie que le restaurant, le moyen et la langue (aucun montant), puis va chez le prestataire', async () => {
    startPaymentAction.mockResolvedValue({
      ok: true,
      data: {
        outcome: 'redirect',
        redirectUrl: 'https://pay.example.test/x',
        reference: REFERENCE,
        paymentId: 'p',
      },
    });
    renderWithMessages(<PayPanel {...props} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Payer' }));
    await userEvent.click(screen.getByRole('button', { name: 'Wave' }));

    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://pay.example.test/x'));
    expect(startPaymentAction).toHaveBeenCalledTimes(1);
    expect(startPaymentAction).toHaveBeenCalledWith({
      restaurantId: RESTAURANT_ID,
      method: 'wave',
      locale: 'fr',
    });
  });

  it('un double toucher ne démarre qu’un seul paiement', async () => {
    let finish: (value: unknown) => void = () => undefined;
    startPaymentAction.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    renderWithMessages(<PayPanel {...props} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Payer' }));
    const wave = screen.getByRole('button', { name: 'Wave' });
    await userEvent.dblClick(wave);
    expect(startPaymentAction).toHaveBeenCalledTimes(1);
    await act(async () =>
      finish({ ok: true, data: { outcome: 'unavailable', reason: 'no_provider' } }),
    );
  });

  it('une tentative déjà en cours mène à la page du paiement', async () => {
    startPaymentAction.mockResolvedValue({
      ok: true,
      data: { outcome: 'in_progress', reference: REFERENCE },
    });
    renderWithMessages(<PayPanel {...props} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Payer' }));
    await userEvent.click(screen.getByRole('button', { name: 'Carte bancaire' }));
    await waitFor(() =>
      expect(push).toHaveBeenCalledWith(`/dashboard/subscriptions/return?ref=${REFERENCE}`),
    );
    expect(assign).not.toHaveBeenCalled();
  });

  it.each([
    ['no_provider', 'Ce moyen de paiement n’est pas disponible pour le moment.'],
    ['price_changed', 'Le prix vient de changer. Actualisez la page, puis réessayez.'],
    ['provider_error', 'Le paiement n’a pas pu démarrer. Réessayez dans un instant.'],
  ])('refus « %s » : un message clair, et on peut réessayer', async (reason, message) => {
    startPaymentAction.mockResolvedValue({ ok: true, data: { outcome: 'unavailable', reason } });
    renderWithMessages(<PayPanel {...props} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Payer' }));
    await userEvent.click(screen.getByRole('button', { name: 'Wave' }));
    expect((await screen.findByRole('alert')).textContent).toContain(message);
    expect(assign).not.toHaveBeenCalled();
    expect((screen.getByRole('button', { name: 'Wave' }) as HTMLButtonElement).disabled).toBe(
      false,
    );
  });

  it('une erreur de l’action (limite atteinte...) est affichée sans détail technique', async () => {
    startPaymentAction.mockResolvedValue({
      ok: false,
      error: { code: 'RATE_LIMITED', errorId: 'err_abc', retryAfterSeconds: 30 },
    });
    renderWithMessages(<PayPanel {...props} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Payer' }));
    await userEvent.click(screen.getByRole('button', { name: 'Wave' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(assign).not.toHaveBeenCalled();
  });

  it('hors connexion : message dédié, aucun paiement', async () => {
    startPaymentAction.mockRejectedValue(new Error('Failed to fetch'));
    renderWithMessages(<PayPanel {...props} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Payer' }));
    await userEvent.click(screen.getByRole('button', { name: 'Wave' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(assign).not.toHaveBeenCalled();
  });

  it('n’a aucune violation d’accessibilité, ouvert ou fermé', async () => {
    const { container } = renderWithMessages(<PayPanel {...props} />);
    await expectNoA11yViolations(container);
    await userEvent.click(await screen.findByRole('button', { name: 'Payer' }));
    await expectNoA11yViolations(container);
  });
});

describe('PaymentWatcher : attente de la confirmation', () => {
  it('rafraîchit la page toutes les 3 secondes (la page relit la base)', () => {
    vi.useFakeTimers();
    renderWithMessages(<PaymentWatcher />);
    expect(screen.getByRole('status').textContent).toContain('Nous attendons la confirmation…');
    expect(refresh).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(REFRESH_INTERVAL_MS));
    expect(refresh).toHaveBeenCalledTimes(1);
    act(() => void vi.advanceTimersByTime(REFRESH_INTERVAL_MS));
    act(() => void vi.advanceTimersByTime(REFRESH_INTERVAL_MS));
    expect(refresh).toHaveBeenCalledTimes(3);
  });

  it('s’arrête après 40 actualisations et propose une vérification manuelle', async () => {
    vi.useFakeTimers();
    renderWithMessages(<PaymentWatcher />);
    for (let tick = 0; tick < MAX_AUTOMATIC_REFRESHES; tick += 1) {
      act(() => void vi.advanceTimersByTime(REFRESH_INTERVAL_MS));
    }
    expect(refresh).toHaveBeenCalledTimes(MAX_AUTOMATIC_REFRESHES);
    expect(screen.getByRole('alert').textContent).toContain('La confirmation tarde');

    for (let tick = 0; tick < 5; tick += 1)
      act(() => void vi.advanceTimersByTime(REFRESH_INTERVAL_MS));
    expect(refresh).toHaveBeenCalledTimes(MAX_AUTOMATIC_REFRESHES);

    vi.useRealTimers();
    await userEvent.click(screen.getByRole('button', { name: 'Vérifier maintenant' }));
    expect(refresh).toHaveBeenCalledTimes(MAX_AUTOMATIC_REFRESHES + 1);
    expect(screen.getByRole('status')).toBeTruthy();
  });

  it('cesse d’actualiser quand le composant disparaît (paiement confirmé)', () => {
    vi.useFakeTimers();
    const { unmount } = renderWithMessages(<PaymentWatcher />);
    unmount();
    for (let tick = 0; tick < 3; tick += 1)
      act(() => void vi.advanceTimersByTime(REFRESH_INTERVAL_MS));
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe('PaymentStatusBadge', () => {
  it.each([
    ['pending', 'En attente'],
    ['succeeded', 'Payé'],
    ['failed', 'Échoué'],
    ['canceled', 'Annulé'],
    ['refunded', 'Remboursé'],
    ['partially_refunded', 'Remboursé en partie'],
  ] as const)(
    '« %s » : texte « %s » et pictogramme (la couleur ne porte jamais seule le sens)',
    (status, label) => {
      const { container } = renderWithMessages(<PaymentStatusBadge status={status} />);
      const badge = container.querySelector(`[data-payment-status="${status}"]`);
      expect(badge?.textContent).toContain(label);
      expect(badge?.querySelector('svg')).not.toBeNull();
    },
  );
});

describe('SubscriptionCard', () => {
  async function renderCard(patch: Partial<SubscriptionCardData> = {}) {
    const element = await SubscriptionCard({ card: card(patch), locale: 'fr' });
    return renderWithMessages(element);
  }

  it('premier paiement : nom, états, prix du mois et bouton « Payer »', async () => {
    await renderCard();
    expect(screen.getByRole('heading', { name: 'Chez Awa' })).toBeTruthy();
    expect(screen.getByText('Pas encore payé')).toBeTruthy();
    expect(screen.getAllByText(/par mois/).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Payer' })).toBeTruthy();
  });

  it('abonnement actif : échéance lisible et bouton « Renouveler »', async () => {
    await renderCard({
      restaurantStatus: 'active',
      subscriptionStatus: 'active',
      action: 'renew',
      expiresAt: '2026-12-24T10:00:00.000Z',
    });
    expect(screen.getByText(/Valable jusqu’au 24 décembre 2026/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Renouveler' })).toBeTruthy();
  });

  it('abonnement expiré (phase 19) : un avis dit que le restaurant n’est plus visible, et le bouton « Renouveler » reste proposé', async () => {
    await renderCard({
      restaurantStatus: 'inactive',
      subscriptionStatus: 'expired',
      action: 'renew',
      expiresAt: '2026-11-20T10:00:00.000Z',
    });
    expect(
      screen.getByText(/Cet abonnement a expiré\. Votre restaurant n’est plus visible/),
    ).toBeTruthy();
    expect(screen.getByText(/vous gardez l’accès à votre espace/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Renouveler' })).toBeTruthy();
  });

  it('un abonnement actif ne montre pas l’avis d’expiration', async () => {
    await renderCard({ restaurantStatus: 'active', subscriptionStatus: 'active', action: 'renew' });
    expect(screen.queryByText(/Cet abonnement a expiré/)).toBeNull();
  });

  it('restaurant qui ne peut pas se payer : explication, aucun bouton', async () => {
    await renderCard({
      restaurantStatus: 'suspended',
      subscriptionStatus: 'suspended',
      action: null,
    });
    expect(screen.getByText('Ce restaurant ne peut pas être payé pour le moment.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Payer' })).toBeNull();
  });

  it('paiement en cours : lien vers le paiement, aucun bouton « Payer »', async () => {
    await renderCard({ pendingReference: REFERENCE });
    expect(screen.getByText('Un paiement est en cours de confirmation.')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Voir le paiement/ }).getAttribute('href')).toBe(
      `/dashboard/subscriptions/return?ref=${REFERENCE}`,
    );
    expect(screen.queryByRole('button', { name: 'Payer' })).toBeNull();
  });

  it('sans prix pour la devise : message, aucun bouton', async () => {
    await renderCard({ price: null });
    expect(screen.getByText('Le prix n’est pas encore disponible pour votre pays.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Payer' })).toBeNull();
  });

  it('sans moyen de paiement proposé : message, aucun bouton', async () => {
    await renderCard({ methods: [] });
    expect(
      screen.getByText('Aucun moyen de paiement n’est encore proposé dans votre pays.'),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Payer' })).toBeNull();
  });

  it('aucun prestataire activé : aucun bouton de paiement (l’avis est donné une fois, en haut de la page)', async () => {
    await renderCard({ paymentsClosed: true });
    expect(screen.queryByRole('button', { name: 'Payer' })).toBeNull();
    expect(screen.queryByText(/ouvrira bientôt/)).toBeNull();
  });
});

describe('PaymentReturnScreen : l’état vient de la base, jamais de l’adresse', () => {
  async function renderReturn(patch: Partial<PaymentView>) {
    loadOwnerPayment.mockResolvedValue(payment(patch));
    const element = await PaymentReturnScreen({ locale: 'fr', reference: REFERENCE });
    return renderWithMessages(element);
  }

  it('lit le paiement par sa référence, avec la langue de la page', async () => {
    await renderReturn({});
    expect(loadOwnerPayment).toHaveBeenCalledWith('fr', REFERENCE);
  });

  it('en attente : attend la confirmation (actualisation automatique) et ne promet rien', async () => {
    await renderReturn({ status: 'pending' });
    expect(screen.getByRole('status').textContent).toContain('Nous attendons la confirmation…');
    expect(screen.queryByText(/Paiement reçu/)).toBeNull();
    expect(screen.queryByRole('link', { name: /Voir mon restaurant/ })).toBeNull();
  });

  it('confirmé : paiement reçu, échéance, lien vers le restaurant, plus d’attente', async () => {
    await renderReturn({ status: 'succeeded', coversTo: '2026-12-24T10:00:00.000Z' });
    expect(txt(screen.getByText(/Paiement reçu/).textContent)).toContain('Paiement reçu. Merci !');
    expect(screen.getByText('Votre abonnement est actif jusqu’au 24 décembre 2026.')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Voir mon restaurant/ }).getAttribute('href')).toBe(
      `/dashboard/restaurants/${RESTAURANT_ID}`,
    );
    expect(screen.queryByText('Nous attendons la confirmation…')).toBeNull();
  });

  it('échoué : explique qu’aucun montant n’est pris et propose de réessayer', async () => {
    await renderReturn({ status: 'failed' });
    expect(screen.getByText('Le paiement n’a pas abouti.')).toBeTruthy();
    expect(screen.getByText(/Aucun montant n’est pris/)).toBeTruthy();
    expect(screen.getByRole('link', { name: /Réessayer/ })).toBeTruthy();
  });

  it('annulé : le dit et propose de payer à nouveau', async () => {
    await renderReturn({ status: 'canceled' });
    expect(screen.getByText('Paiement annulé.', { selector: 'p, div, strong, span' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Réessayer/ })).toBeTruthy();
  });

  it('remboursé : ne dit pas « paiement reçu »', async () => {
    await renderReturn({ status: 'refunded' });
    expect(screen.getByText('Paiement remboursé.')).toBeTruthy();
    expect(screen.queryByText(/Paiement reçu/)).toBeNull();
  });

  it('montre le montant dans la devise, le moyen et la référence', async () => {
    await renderReturn({});
    expect(txt(document.body.textContent)).toMatch(/3 000\s?(F\s?CFA|FCFA)/);
    expect(screen.getByText('Wave')).toBeTruthy();
    expect(screen.getByText(/PAY-0123456789ABCDEF0123/)).toBeTruthy();
  });

  it('n’a aucune violation d’accessibilité', async () => {
    const { container } = await renderReturn({
      status: 'succeeded',
      coversTo: '2026-12-24T10:00:00.000Z',
    });
    await expectNoA11yViolations(container);
  });
});

describe('PaymentHistory', () => {
  const rows: PaymentRow[] = [
    {
      reference: REFERENCE,
      restaurantName: 'Chez Awa',
      status: 'succeeded',
      amountMinor: 3000,
      currencyCode: 'XOF',
      decimals: 0,
      method: 'wave',
      initiatedAt: '2026-11-24T10:00:00.000Z',
    },
    {
      reference: 'PAY-FFFFFFFFFFFFFFFFFFFF',
      restaurantName: 'Chez Awa',
      status: 'failed',
      amountMinor: 3000,
      currencyCode: 'XOF',
      decimals: 0,
      method: null,
      initiatedAt: '2026-11-20T10:00:00.000Z',
    },
  ];

  it('liste les paiements avec leur état, et chaque ligne ouvre le détail', async () => {
    renderWithMessages(await PaymentHistory({ payments: rows, locale: 'fr' }));
    expect(screen.getByRole('heading', { name: 'Mes paiements' })).toBeTruthy();
    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(2);
    expect(links[0]?.getAttribute('href')).toBe(`/dashboard/subscriptions/return?ref=${REFERENCE}`);
    expect(screen.getByText('Payé')).toBeTruthy();
    expect(screen.getByText('Échoué')).toBeTruthy();
  });

  it('sans paiement : message simple', async () => {
    renderWithMessages(await PaymentHistory({ payments: [], locale: 'fr' }));
    expect(screen.getByText('Aucun paiement pour le moment.')).toBeTruthy();
  });
});

describe('restaurant désactivé par l’administration (prompt 21)', () => {
  it('aucun paiement n’est proposé et la raison est dite', async () => {
    renderWithMessages(
      await SubscriptionCard({
        card: card({ restaurantStatus: 'inactive', subscriptionStatus: 'expired', action: null, adminHold: true }),
        locale: 'fr',
      }),
    );

    expect(screen.getByText(fr.manageRestaurants.adminHold.replace(/\s+/g, ' '))).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Payer' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Renouveler' })).toBeNull();
  });
});
