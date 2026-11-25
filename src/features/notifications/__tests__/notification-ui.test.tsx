// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createTranslator, NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/components/ui/__tests__/axe';
import fr from '@/messages/fr.json';
import type { NotificationItem } from '../types/notification';

vi.mock('server-only', () => ({}));

const { unreadCountAction, markNotificationReadAction, markAllNotificationsReadAction, refresh } =
  vi.hoisted(() => ({
    unreadCountAction: vi.fn(),
    markNotificationReadAction: vi.fn(),
    markAllNotificationsReadAction: vi.fn(),
    refresh: vi.fn(),
  }));

vi.mock('../actions/notifications', () => ({
  unreadCountAction,
  markNotificationReadAction,
  markAllNotificationsReadAction,
}));
vi.mock('@/i18n/navigation', () => ({
  useRouter: () => ({ refresh }),
  // Le double d'un lien n'envoie pas « prefetch » (propriété du vrai composant) à la balise « a ».
  Link: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
    prefetch?: boolean;
  }) => {
    const anchorProps: Record<string, unknown> = { ...rest };
    delete anchorProps.prefetch;
    return (
      <a href={href} {...anchorProps}>
        {children}
      </a>
    );
  },
}));

vi.mock('next-intl/server', () => ({
  getTranslations: async (namespace?: string) =>
    createTranslator({ locale: 'fr', messages: fr, namespace: namespace as 'notifications' }),
}));

const listNotifications = vi.fn();
vi.mock('../queries/notifications', () => ({
  listNotifications,
  countUnreadNotifications: vi.fn(),
}));
vi.mock('@/lib/security/page-guard', () => ({
  requireUserOrRedirect: async () => ({ userId: 'u1', supabase: {} }),
}));
vi.mock('../components/MarkReadButtons', () => ({
  MarkReadButton: ({ id }: { id: string }) => <button data-testid={`mark-${id}`}>marquer</button>,
  MarkAllReadButton: () => <button data-testid="mark-all">tout</button>,
}));

const { NotificationBell, MAX_POLL_FAILURES } = await import('../components/NotificationBell');
const realButtons = await vi.importActual<typeof import('../components/MarkReadButtons')>(
  '../components/MarkReadButtons',
);
const { NotificationsScreen, notificationMessage } =
  await import('../components/NotificationsScreen');
const { UNREAD_POLL_INTERVAL_MS } = await import('../types/notification');

const txt = (text: string | null | undefined) => (text ?? '').replace(/[  ]/g, ' ');

function withMessages(node: React.ReactNode) {
  return (
    <NextIntlClientProvider locale="fr" messages={{ notifications: fr.notifications }}>
      {node}
    </NextIntlClientProvider>
  );
}

let visibility: 'visible' | 'hidden' = 'visible';
let online = true;

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: false });
  visibility = 'visible';
  online = true;
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => online });
  unreadCountAction.mockReset().mockResolvedValue({ ok: true, data: { count: 0 } });
  markNotificationReadAction.mockReset().mockResolvedValue({ ok: true, data: { updated: 1 } });
  markAllNotificationsReadAction.mockReset().mockResolvedValue({ ok: true, data: { updated: 2 } });
  refresh.mockReset();
  listNotifications.mockReset();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

async function tick(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

describe('NotificationBell : la cloche et son compteur', () => {
  it('sans notification non lue : une cloche accessible, aucun compteur', () => {
    render(withMessages(<NotificationBell initialCount={0} />));
    const link = screen.getByRole('link', { name: 'Notifications' });
    expect(link.getAttribute('href')).toBe('/dashboard/notifications');
    expect(screen.queryByTestId('notification-count')).toBeNull();
  });

  it('avec des notifications non lues : le nombre est dans la pastille ET dans le nom accessible', () => {
    render(withMessages(<NotificationBell initialCount={3} />));
    expect(screen.getByRole('link', { name: 'Notifications, 3 non lues' })).toBeTruthy();
    expect(screen.getByTestId('notification-count').textContent).toBe('3');
    expect(screen.getByTestId('notification-count').getAttribute('aria-hidden')).toBe('true');
  });

  it('accorde « une non lue » au singulier et plafonne l’affichage à « 99+ »', () => {
    const { rerender } = render(withMessages(<NotificationBell initialCount={1} />));
    expect(screen.getByRole('link', { name: 'Notifications, 1 non lue' })).toBeTruthy();
    rerender(withMessages(<NotificationBell initialCount={250} />));
    expect(screen.getByTestId('notification-count').textContent).toBe('99+');
  });

  it('reprend le compteur plus récent envoyé par le serveur', () => {
    const { rerender } = render(withMessages(<NotificationBell initialCount={2} />));
    rerender(withMessages(<NotificationBell initialCount={5} />));
    expect(screen.getByTestId('notification-count').textContent).toBe('5');
  });

  it('interroge le serveur chaque minute et affiche le nouveau compteur (repli sans connexion permanente)', async () => {
    unreadCountAction.mockResolvedValue({ ok: true, data: { count: 4 } });
    render(withMessages(<NotificationBell initialCount={0} />));
    await tick(UNREAD_POLL_INTERVAL_MS - 1);
    expect(unreadCountAction).not.toHaveBeenCalled();
    await tick(1);
    expect(unreadCountAction).toHaveBeenCalledTimes(1);
    expect(unreadCountAction).toHaveBeenCalledWith({});
    expect(screen.getByTestId('notification-count').textContent).toBe('4');
    await tick(UNREAD_POLL_INTERVAL_MS);
    expect(unreadCountAction).toHaveBeenCalledTimes(2);
  });

  it('ne demande rien quand l’onglet est masqué ou quand le navigateur est hors ligne', async () => {
    render(withMessages(<NotificationBell initialCount={0} />));
    visibility = 'hidden';
    await tick(UNREAD_POLL_INTERVAL_MS * 2);
    expect(unreadCountAction).not.toHaveBeenCalled();
    visibility = 'visible';
    online = false;
    await tick(UNREAD_POLL_INTERVAL_MS * 2);
    expect(unreadCountAction).not.toHaveBeenCalled();
  });

  it('actualise dès le retour sur l’onglet', async () => {
    unreadCountAction.mockResolvedValue({ ok: true, data: { count: 9 } });
    render(withMessages(<NotificationBell initialCount={0} />));
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(unreadCountAction).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('notification-count').textContent).toBe('9');
  });

  it(`cesse d’interroger après ${MAX_POLL_FAILURES} échecs de suite (pas de harcèlement du serveur)`, async () => {
    unreadCountAction.mockResolvedValue({ ok: false, error: { code: 'unauthenticated' } });
    render(withMessages(<NotificationBell initialCount={2} />));
    for (let i = 0; i < MAX_POLL_FAILURES + 3; i += 1) await tick(UNREAD_POLL_INTERVAL_MS);
    expect(unreadCountAction).toHaveBeenCalledTimes(MAX_POLL_FAILURES);
    // Le dernier compteur connu reste affiché.
    expect(screen.getByTestId('notification-count').textContent).toBe('2');
  });

  it('une exception du réseau compte comme un échec, sans casser l’affichage', async () => {
    unreadCountAction.mockRejectedValue(new Error('réseau coupé'));
    render(withMessages(<NotificationBell initialCount={1} />));
    await tick(UNREAD_POLL_INTERVAL_MS);
    expect(screen.getByTestId('notification-count').textContent).toBe('1');
  });

  it('un succès remet les échecs à zéro', async () => {
    unreadCountAction.mockResolvedValue({ ok: false, error: { code: 'x' } });
    render(withMessages(<NotificationBell initialCount={0} />));
    for (let i = 0; i < MAX_POLL_FAILURES - 1; i += 1) await tick(UNREAD_POLL_INTERVAL_MS);
    unreadCountAction.mockResolvedValue({ ok: true, data: { count: 1 } });
    await tick(UNREAD_POLL_INTERVAL_MS);
    unreadCountAction.mockResolvedValue({ ok: false, error: { code: 'x' } });
    for (let i = 0; i < MAX_POLL_FAILURES - 1; i += 1) await tick(UNREAD_POLL_INTERVAL_MS);
    // Si le compte n'avait pas été remis à zéro, l'interrogation se serait arrêtée plus tôt.
    expect(unreadCountAction).toHaveBeenCalledTimes((MAX_POLL_FAILURES - 1) * 2 + 1);
  });

  it('nettoie son minuteur au démontage', async () => {
    const { unmount } = render(withMessages(<NotificationBell initialCount={0} />));
    unmount();
    await tick(UNREAD_POLL_INTERVAL_MS * 3);
    expect(unreadCountAction).not.toHaveBeenCalled();
  });

  it('est accessible (axe), avec ou sans compteur', async () => {
    vi.useRealTimers();
    const { container, rerender } = render(withMessages(<NotificationBell initialCount={0} />));
    await expectNoA11yViolations(container);
    rerender(withMessages(<NotificationBell initialCount={12} />));
    await expectNoA11yViolations(container);
  });
});

describe('MarkReadButton et MarkAllReadButton', () => {
  beforeEach(() => vi.useRealTimers());

  it('« Marquer comme lue » appelle l’action avec l’identifiant PUIS rafraîchit la page', async () => {
    const user = userEvent.setup();
    render(withMessages(<realButtons.MarkReadButton id="74000000-0000-4000-8000-000000000001" />));
    await user.click(screen.getByRole('button', { name: 'Marquer comme lue' }));
    expect(markNotificationReadAction).toHaveBeenCalledWith({
      id: '74000000-0000-4000-8000-000000000001',
    });
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  });

  it('« Tout marquer comme lu » appelle l’action sans entrée puis rafraîchit la page', async () => {
    const user = userEvent.setup();
    render(withMessages(<realButtons.MarkAllReadButton />));
    await user.click(screen.getByRole('button', { name: 'Tout marquer comme lu' }));
    expect(markAllNotificationsReadAction).toHaveBeenCalledWith({});
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  });

  it('un échec affiche un message simple, sans détail, et ne rafraîchit pas', async () => {
    markNotificationReadAction.mockResolvedValue({
      ok: false,
      error: { code: 'internal', errorId: 'err_1' },
    });
    const user = userEvent.setup();
    render(withMessages(<realButtons.MarkReadButton id="74000000-0000-4000-8000-000000000001" />));
    await user.click(screen.getByRole('button', { name: 'Marquer comme lue' }));
    const alert = await screen.findByRole('alert');
    expect(txt(alert.textContent)).toContain('Action impossible pour le moment. Réessayez.');
    expect(alert.textContent).not.toContain('err_1');
    expect(refresh).not.toHaveBeenCalled();
  });

  it('une exception du réseau affiche le même message simple', async () => {
    markAllNotificationsReadAction.mockRejectedValue(new Error('réseau'));
    const user = userEvent.setup();
    render(withMessages(<realButtons.MarkAllReadButton />));
    await user.click(screen.getByRole('button', { name: 'Tout marquer comme lu' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
  });
});

const item = (overrides: Partial<NotificationItem> = {}): NotificationItem => ({
  id: '74000000-0000-4000-8000-000000000001',
  type: 'subscription_expiring',
  restaurantName: 'Chez Awa',
  restaurantId: '75000000-0000-4000-8000-000000000001',
  days: 3,
  expiresAt: '2026-12-03T10:30:00.000Z',
  readAt: null,
  createdAt: '2026-11-30T03:00:00.000Z',
  ...overrides,
});

async function renderScreen(items: NotificationItem[]) {
  listNotifications.mockResolvedValue(items);
  const ui = await NotificationsScreen({ locale: 'fr' });
  return render(withMessages(ui));
}

describe('NotificationsScreen : le centre de notifications', () => {
  beforeEach(() => vi.useRealTimers());

  it('affiche un message simple quand il n’y a aucune notification, sans bouton « Tout marquer comme lu »', async () => {
    await renderScreen([]);
    expect(screen.getByText('Aucune notification pour le moment.')).toBeTruthy();
    expect(screen.queryByTestId('mark-all')).toBeNull();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toContain('Notifications');
  });

  it('rend chaque type avec sa phrase, le nom du restaurant, l’échéance et le lien vers les abonnements', async () => {
    await renderScreen([
      item(),
      item({
        id: 'b',
        type: 'subscription_expired',
        days: null,
        readAt: '2026-12-04T08:00:00.000Z',
      }),
      item({ id: 'c', type: 'restaurant_reactivated', days: null, expiresAt: null }),
    ]);
    const texts = screen.getAllByRole('listitem').map((li) => txt(li.textContent));
    expect(texts[0]).toContain('L’abonnement de Chez Awa expire dans 3 jours.');
    expect(texts[0]).toContain('Échéance : 3 décembre 2026');
    expect(texts[1]).toContain('L’abonnement de Chez Awa a expiré.');
    expect(texts[2]).toContain('Merci ! Chez Awa est de nouveau visible.');
    // Le lien « Voir mes abonnements » n'existe que pour les rappels et l'expiration.
    expect(screen.getAllByRole('link', { name: 'Voir mes abonnements' })).toHaveLength(2);
  });

  it('distingue les non lues par un TEXTE (« Non lue ») et un attribut, pas par la couleur seule', async () => {
    await renderScreen([item(), item({ id: 'b', readAt: '2026-12-04T08:00:00.000Z' })]);
    const [unread, read] = screen.getAllByRole('listitem');
    expect(unread?.getAttribute('data-unread')).toBe('true');
    expect(txt(unread?.textContent)).toContain('Non lue');
    expect(read?.getAttribute('data-unread')).toBe('false');
    expect(txt(read?.textContent)).not.toContain('Non lue');
  });

  it('propose « Marquer comme lue » seulement pour les non lues, et « Tout marquer comme lu » s’il y en a', async () => {
    await renderScreen([item({ id: 'a' }), item({ id: 'b', readAt: '2026-12-04T08:00:00.000Z' })]);
    expect(screen.getByTestId('mark-a')).toBeTruthy();
    expect(screen.queryByTestId('mark-b')).toBeNull();
    expect(screen.getByTestId('mark-all')).toBeTruthy();
  });

  it('sans aucune non lue, le bouton « Tout marquer comme lu » disparaît', async () => {
    await renderScreen([item({ readAt: '2026-12-04T08:00:00.000Z' })]);
    expect(screen.queryByTestId('mark-all')).toBeNull();
  });

  it('un restaurant inconnu est remplacé par « votre restaurant » ; un type non produit reçoit un texte neutre', async () => {
    await renderScreen([
      item({ restaurantName: null }),
      item({ id: 'b', type: 'payment_failed', restaurantName: null }),
    ]);
    const texts = screen.getAllByRole('listitem').map((li) => txt(li.textContent));
    expect(texts[0]).toContain('L’abonnement de votre restaurant expire');
    expect(texts[1]).toContain('Nouvelle notification.');
  });

  it('lit les notifications DE L’UTILISATEUR connecté (celui de la session)', async () => {
    await renderScreen([item()]);
    expect(listNotifications).toHaveBeenCalledWith({}, 'u1');
  });

  it('la phrase du rappel accorde le singulier et le pluriel', () => {
    const t = createTranslator({ locale: 'fr', messages: fr, namespace: 'notifications' });
    expect(notificationMessage(t as never, item({ days: 1 }))).toContain('dans 1 jour.');
    expect(notificationMessage(t as never, item({ days: 7 }))).toContain('dans 7 jours.');
  });

  it('est accessible (axe)', async () => {
    const { container } = await renderScreen([
      item(),
      item({ id: 'b', readAt: '2026-12-04T08:00:00.000Z' }),
    ]);
    await expectNoA11yViolations(container);
  });
});
