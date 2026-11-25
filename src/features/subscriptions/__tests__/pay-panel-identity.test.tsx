// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/components/ui/__tests__/axe';
import ar from '@/messages/ar.json';
import en from '@/messages/en.json';
import es from '@/messages/es.json';
import fr from '@/messages/fr.json';
import pt from '@/messages/pt.json';

vi.mock('server-only', () => ({}));

const { startPaymentAction } = vi.hoisted(() => ({ startPaymentAction: vi.fn() }));
vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock('../actions/start-payment', () => ({ startPaymentAction }));

const { PayPanel } = await import('../components/PayPanel');

/**
 * Information du restaurateur AVANT de payer (décision du propriétaire du 24/11/2026) : quand le prestataire reçoit son nom et son
 * e-mail, un avis le dit ; sinon rien n'est affiché (le prestataire simulé ne transmet aucune identité).
 */

const RESTAURANT_ID = '33333333-3333-4333-8333-333333333333';
const NOTICE = fr.subscriptions.identityNotice;

afterEach(() => cleanup());

async function open(sharesIdentity: boolean | undefined) {
  const user = userEvent.setup();
  const view = render(
    <NextIntlClientProvider
      locale="fr"
      messages={{ subscriptions: fr.subscriptions, auth: { errors: fr.auth.errors } }}
    >
      <PayPanel
        restaurantId={RESTAURANT_ID}
        locale="fr"
        action="pay"
        methods={['wave', 'orange_money']}
        priceLabel="3 000 FCFA par mois"
        {...(sharesIdentity === undefined ? {} : { sharesIdentity })}
      />
    </NextIntlClientProvider>,
  );
  await user.click(await screen.findByRole('button', { name: fr.subscriptions.pay }));
  return view;
}

describe('avis « votre nom et votre e-mail sont transmis »', () => {
  it('s’affiche avant le choix du moyen de paiement quand le prestataire reçoit l’identité', async () => {
    await open(true);
    const notice = await screen.findByText(NOTICE);
    const firstMethod = screen.getByRole('button', { name: fr.subscriptions.methods.wave });
    // L'avis est lu AVANT les boutons de paiement.
    expect(
      notice.compareDocumentPosition(firstMethod) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('ne s’affiche pas quand le prestataire ne reçoit aucune identité, ni quand l’information est absente', async () => {
    await open(false);
    expect(screen.queryByText(NOTICE)).toBeNull();
    cleanup();
    await open(undefined);
    expect(screen.queryByText(NOTICE)).toBeNull();
  });

  it('est accessible (aucune violation d’accessibilité)', async () => {
    const { container } = await open(true);
    await screen.findByText(NOTICE);
    await expectNoA11yViolations(container);
  });
});

describe('avis en cinq langues', () => {
  const locales = { fr, en, es, pt, ar } as const;

  it.each(Object.entries(locales))(
    'la langue « %s » a un avis non vide, distinct des autres langues',
    (name, messages) => {
      const text = messages.subscriptions.identityNotice;
      expect(typeof text).toBe('string');
      expect(text.length).toBeGreaterThan(30);
      for (const [otherName, other] of Object.entries(locales)) {
        if (otherName !== name) expect(other.subscriptions.identityNotice).not.toBe(text);
      }
    },
  );

  it('le français respecte la typographie (apostrophe courbe, aucun espace avant « . »)', () => {
    expect(NOTICE).toContain('qu’à');
    expect(NOTICE).not.toMatch(/'/);
    expect(NOTICE).not.toMatch(/\s\./);
  });
});
