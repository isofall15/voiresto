// @vitest-environment jsdom
import { startTransition, Suspense, use, useState } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import fr from '@/messages/fr.json';
import type { CategoryView } from '../types/menu';

// Défaut trouvé le 05/12/2026 (prompt 27) : après un appui, l'interrupteur redevenait utilisable AVANT que le nouvel état
// soit affiché ; un second appui renvoyait la même valeur et le bouton semblait ne rien faire (pire sur un réseau faible).

const mocks = vi.hoisted(() => ({ setMenuActiveAction: vi.fn(), refresh: vi.fn() }));

vi.mock('@/i18n/navigation', () => ({
  useRouter: () => ({ refresh: mocks.refresh, push: vi.fn() }),
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('../actions/menu-category', () => ({ updateMenuCategoryAction: vi.fn() }));
vi.mock('../actions/menu-crud', () => ({
  deleteMenuAction: vi.fn(),
  reorderMenusAction: vi.fn(),
  setMenuActiveAction: mocks.setMenuActiveAction,
}));

const { CategoryBlock } = await import('../components/CategoryBlock');

const category = (isActive: boolean): CategoryView => ({
  id: 'c1',
  kind: 'lunch',
  startTime: '11:00',
  endTime: '15:00',
  isActive: true,
  menus: [{ id: 'm1', name: 'Yassa', description: null, isActive, position: 1, categoryId: 'c1', photo: null }],
});

/**
 * Écran du serveur : le rechargement remplace les données par une promesse qui arrive plus tard (réseau lent). Comme le
 * routeur de Next, il le fait dans une transition : l'ancien écran reste affiché en attendant.
 */
function Screen({ first, next }: { first: Promise<CategoryView>; next: Promise<CategoryView> }) {
  const [data, setData] = useState(first);
  mocks.refresh.mockImplementation(() => startTransition(() => setData(next)));
  return <Block data={data} />;
}
function Block({ data }: { data: Promise<CategoryView> }) {
  return <CategoryBlock restaurantId="33333333-3333-4333-8333-333333333333" category={use(data)} canEdit />;
}

const toggle = () => screen.getByRole('switch', { name: new RegExp(`^Yassa.*${fr.menus.menu.toggleLabel}$`) }) as HTMLButtonElement;

afterEach(cleanup);

describe('rechargement après une action : les commandes attendent le nouvel écran', () => {
  it('l’interrupteur reste inactif tant que le nouvel état n’est pas affiché, puis redevient utilisable', async () => {
    mocks.setMenuActiveAction.mockResolvedValue({ ok: true, data: {} });
    let arrive: (value: CategoryView) => void = () => {};
    const next = new Promise<CategoryView>((resolve) => {
      arrive = resolve;
    });
    const first = Promise.resolve(category(true));
    await act(async () => {
      render(
        <NextIntlClientProvider locale="fr" messages={{ menus: fr.menus }}>
          <Suspense fallback={null}>
            <Screen first={first} next={next} />
          </Suspense>
        </NextIntlClientProvider>,
      );
    });

    await userEvent.click(toggle());
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
    // L'ancien état est encore affiché : aucun second appui possible.
    expect(toggle().getAttribute('aria-checked')).toBe('true');
    expect(toggle().disabled).toBe(true);

    await act(async () => arrive(category(false)));

    expect(toggle().getAttribute('aria-checked')).toBe('false');
    expect(toggle().disabled).toBe(false);
  });
});
