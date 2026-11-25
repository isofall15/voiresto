// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { createTranslator } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fr from '@/messages/fr.json';

vi.mock('server-only', () => ({}));

vi.mock('next-intl/server', () => ({
  getTranslations: async (namespace?: string) =>
    createTranslator({ locale: 'fr', messages: fr, namespace: namespace as 'notifications' }),
}));

const countUnreadNotifications = vi.fn();
vi.mock('../queries/notifications', () => ({ countUnreadNotifications }));

const warnings: string[] = [];
vi.mock('@/lib/security/logger', () => ({
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: (event: string) => warnings.push(event),
    error: vi.fn(),
  },
}));

vi.mock('../components/NotificationBell', () => ({
  NotificationBell: ({ initialCount }: { initialCount: number }) => (
    <span data-testid="bell">
      {initialCount}
    </span>
  ),
}));

const { NotificationsBar } = await import('../components/NotificationsBar');

beforeEach(() => {
  countUnreadNotifications.mockReset();
  warnings.length = 0;
});
afterEach(cleanup);

describe('NotificationsBar : bandeau de la cloche', () => {
  it('est un repère de navigation NOMMÉ (région « Notifications ») : tout le contenu d’une page doit être dans un repère', async () => {
    countUnreadNotifications.mockResolvedValue(2);
    render(await NotificationsBar({ supabase: {} as never, userId: 'u1' }));
    const region = screen.getByRole('region', { name: 'Notifications' });
    expect(region.contains(screen.getByTestId('bell'))).toBe(true);
  });

  it('transmet le compteur lu avec le client de l’utilisateur', async () => {
    const supabase = { id: 'client-utilisateur' } as never;
    countUnreadNotifications.mockResolvedValue(7);
    render(await NotificationsBar({ supabase, userId: 'u1' }));
    expect(countUnreadNotifications).toHaveBeenCalledWith(supabase, 'u1');
    expect(screen.getByTestId('bell').textContent).toBe('7');
  });

  it('une panne de lecture n’empêche pas l’accès : cloche sans compteur, avertissement sans donnée', async () => {
    countUnreadNotifications.mockRejectedValue(new Error('panne'));
    render(await NotificationsBar({ supabase: {} as never, userId: 'u1' }));
    expect(screen.getByTestId('bell').textContent).toBe('0');
    expect(warnings).toEqual(['notifications_count_failed']);
  });
});
