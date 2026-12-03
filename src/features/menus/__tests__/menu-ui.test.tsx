// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/components/ui/__tests__/axe';
import fr from '@/messages/fr.json';
import type { CategoryView, MenuView } from '../types/menu';

const actions = vi.hoisted(() => ({
  updateMenuCategoryAction: vi.fn(),
  deleteMenuAction: vi.fn(),
  reorderMenusAction: vi.fn(),
  setMenuActiveAction: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock('@/i18n/navigation', () => ({
  useRouter: () => ({ refresh: actions.refresh, push: vi.fn() }),
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('../actions/menu-category', () => ({ updateMenuCategoryAction: actions.updateMenuCategoryAction }));
vi.mock('../actions/menu-crud', () => ({
  deleteMenuAction: actions.deleteMenuAction,
  reorderMenusAction: actions.reorderMenusAction,
  setMenuActiveAction: actions.setMenuActiveAction,
}));
/* eslint-disable @next/next/no-img-element -- double de next/image : le test ne regarde que les attributs */
vi.mock('next/image', () => ({
  default: ({ src, alt, unoptimized }: { src: string; alt: string; unoptimized?: boolean }) => (
    <img src={src} alt={alt} data-unoptimized={String(Boolean(unoptimized))} />
  ),
}));
/* eslint-enable @next/next/no-img-element */

const { CategoryBlock } = await import('../components/CategoryBlock');
const { MenuSection } = await import('../components/MenuSection');

const t = fr.menus;
const txt = (text: string) => text.replace(/ /g, ' ');
const RESTAURANT = '33333333-3333-4333-8333-333333333333';
/** Nom accessible d'une commande : « {nom} : {action} » (l'espace avant les deux-points est insécable en français). */
const label = (name: string, action: string) => t.actionFor.replace('{name}', name).replace('{action}', action);

const menu = (index: number, patch: Partial<MenuView> = {}): MenuView => ({
  id: `66666666-6666-4666-8666-66666666${String(index).padStart(4, '0')}`,
  name: `Menu ${index}`,
  description: null,
  isActive: true,
  position: index,
  categoryId: 'c1',
  photo: null,
  ...patch,
});

const category = (menus: MenuView[], patch: Partial<CategoryView> = {}): CategoryView => ({
  id: 'c1',
  kind: 'lunch',
  startTime: '11:00',
  endTime: '15:00',
  isActive: true,
  menus,
  ...patch,
});

function renderBlock(value: CategoryView, canEdit = true) {
  return render(
    <NextIntlClientProvider locale="fr" messages={{ menus: fr.menus }}>
      <CategoryBlock restaurantId={RESTAURANT} category={value} canEdit={canEdit} />
    </NextIntlClientProvider>,
  );
}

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
  for (const mock of Object.values(actions)) mock.mockReset();
  for (const name of ['updateMenuCategoryAction', 'deleteMenuAction', 'reorderMenusAction', 'setMenuActiveAction'] as const) {
    actions[name].mockResolvedValue({ ok: true, data: {} });
  }
});
afterEach(cleanup);

describe('CategoryBlock : compteur, bouton d’ajout et limite de quinze', () => {
  it('affiche le compteur « 12/15 » et un bouton d’ajout actif qui mène au formulaire du service', () => {
    renderBlock(category(Array.from({ length: 12 }, (_, index) => menu(index + 1))));

    expect(screen.getByText('12/15')).toBeTruthy();
    const add = screen.getByTestId('add-menu');
    expect(add.tagName).toBe('A');
    expect(add.getAttribute('href')).toBe(`/dashboard/restaurants/${RESTAURANT}/menus/new?category=lunch`);
    expect(screen.queryByText(txt(t.category.limit.replace('{max}', '15')))).toBeNull();
  });

  it('quatorze menus : le bouton d’ajout reste actif ; quinze : il est DÉSACTIVÉ et la limite est expliquée', () => {
    const { unmount } = renderBlock(category(Array.from({ length: 14 }, (_, index) => menu(index + 1))));
    expect(screen.getByText('14/15')).toBeTruthy();
    expect(screen.getByTestId('add-menu').tagName).toBe('A');
    unmount();

    renderBlock(category(Array.from({ length: 15 }, (_, index) => menu(index + 1))));
    expect(screen.getByText('15/15')).toBeTruthy();
    const add = screen.getByTestId('add-menu') as HTMLButtonElement;
    expect(add.tagName).toBe('BUTTON');
    expect(add.disabled).toBe(true);
    expect(screen.getByText(txt(t.category.limit.replace('{max}', '15')))).toBeTruthy();
  });

  it('le compteur est annoncé en toutes lettres aux lecteurs d’écran', () => {
    renderBlock(category([menu(1), menu(2)]));

    expect(screen.getByLabelText(t.category.countLabel.replace('{count}', '2').replace('{max}', '15'))).toBeTruthy();
  });

  it('service vide : phrase courte ; pictogramme du service dans l’en-tête', () => {
    const { container } = renderBlock(category([]));

    expect(screen.getByText(txt(t.category.empty))).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: t.categories.lunch })).toBeTruthy();
    expect(container.querySelector('section > div svg')).not.toBeNull();
  });

  it('est accessible, avec ses commandes comme sans', async () => {
    const full = renderBlock(category([menu(1, { description: '*Riz* au poisson\n- sauce' }), menu(2, { isActive: false })]));
    await expectNoA11yViolations(full.container);
    full.unmount();
    const readOnly = renderBlock(category([menu(1)]), false);
    await expectNoA11yViolations(readOnly.container);
  });
});

describe('CategoryBlock : horaires', () => {
  it('propose des sélecteurs simples (heure puis minutes) remplis avec les horaires enregistrés', () => {
    renderBlock(category([]));

    expect((screen.getByLabelText(t.category.hour, { selector: '#lunch-start-hour' }) as HTMLSelectElement).value).toBe('11');
    expect((screen.getByLabelText(t.category.minute, { selector: '#lunch-start-minute' }) as HTMLSelectElement).value).toBe('00');
    expect((screen.getByLabelText(t.category.hour, { selector: '#lunch-end-hour' }) as HTMLSelectElement).value).toBe('15');
  });

  it('une fin antérieure au début affiche le pictogramme et le libellé « jusqu’au lendemain »', async () => {
    const u = userEvent.setup();
    const { container } = renderBlock(category([], { kind: 'dinner', startTime: '19:00', endTime: '23:00' }));
    expect(container.querySelector('[data-next-day]')).toBeNull();

    await u.selectOptions(container.querySelector('#dinner-start-hour') as HTMLSelectElement, '22');
    await u.selectOptions(container.querySelector('#dinner-end-hour') as HTMLSelectElement, '02');

    const hint = container.querySelector('[data-next-day]');
    expect(hint?.textContent).toContain(t.category.nextDay);
    expect(hint?.querySelector('svg')).not.toBeNull();
  });

  it('enregistre les horaires (fin le lendemain comprise) avec l’état actuel de la catégorie', async () => {
    const u = userEvent.setup();
    const { container } = renderBlock(category([], { kind: 'dinner', startTime: '19:00', endTime: '23:00' }));

    await u.selectOptions(container.querySelector('#dinner-start-hour') as HTMLSelectElement, '22');
    await u.selectOptions(container.querySelector('#dinner-end-hour') as HTMLSelectElement, '02');
    await u.click(screen.getByRole('button', { name: t.category.save }));

    await waitFor(() =>
      expect(actions.updateMenuCategoryAction).toHaveBeenCalledWith({ restaurantId: RESTAURANT, categoryId: 'c1', startTime: '22:00', endTime: '02:00', isActive: true }),
    );
    expect(await screen.findByText(t.category.saved)).toBeTruthy();
    expect(actions.refresh).toHaveBeenCalled();
  });

  it('« Enregistrer » reste inactif tant que rien n’a changé', () => {
    renderBlock(category([]));

    expect((screen.getByRole('button', { name: t.category.save }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('un début égal à la fin est refusé avant l’envoi', async () => {
    const u = userEvent.setup();
    const { container } = renderBlock(category([]));

    await u.selectOptions(container.querySelector('#lunch-end-hour') as HTMLSelectElement, '11');
    await u.click(screen.getByRole('button', { name: t.category.save }));

    expect(await screen.findByText(txt(t.errors.sameTimes))).toBeTruthy();
    expect(actions.updateMenuCategoryAction).not.toHaveBeenCalled();
  });

  it('un refus du serveur sur les horaires est expliqué sans détail technique', async () => {
    const u = userEvent.setup();
    actions.updateMenuCategoryAction.mockResolvedValue({ ok: false, error: { code: 'VALIDATION', errorId: 'e', fieldErrors: { endTime: ['same_times'] } } });
    const { container } = renderBlock(category([]));

    await u.selectOptions(container.querySelector('#lunch-end-hour') as HTMLSelectElement, '16');
    await u.click(screen.getByRole('button', { name: t.category.save }));

    expect(await screen.findByText(txt(t.errors.sameTimes))).toBeTruthy();
    expect(actions.refresh).not.toHaveBeenCalled();
  });
});

describe('CategoryBlock : activer ou désactiver le service et les menus', () => {
  it('désactiver le service envoie ses horaires enregistrés et l’état inverse', async () => {
    const u = userEvent.setup();
    renderBlock(category([]));

    await u.click(screen.getByRole('switch', { name: label(t.categories.lunch, t.category.switchLabel) }));

    await waitFor(() =>
      expect(actions.updateMenuCategoryAction).toHaveBeenCalledWith({ restaurantId: RESTAURANT, categoryId: 'c1', startTime: '11:00', endTime: '15:00', isActive: false }),
    );
  });

  it('sans horaires enregistrés, l’interrupteur est inactif et le dit', () => {
    renderBlock(category([], { startTime: null, endTime: null, isActive: false }));

    expect((screen.getByRole('switch', { name: label(t.categories.lunch, t.category.switchLabel) }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getAllByText(txt(t.category.needHours)).length).toBeGreaterThan(0);
  });

  it('un menu désactivé est signalé (pictogramme et texte) ; l’interrupteur du menu inverse son état', async () => {
    const u = userEvent.setup();
    renderBlock(category([menu(1), menu(2, { isActive: false })]));

    expect(screen.getAllByText(t.menu.hidden).length).toBeGreaterThan(0);
    await u.click(screen.getByRole('switch', { name: label('Menu 2', t.menu.toggleLabel) }));

    await waitFor(() => expect(actions.setMenuActiveAction).toHaveBeenCalledWith({ restaurantId: RESTAURANT, menuId: menu(2).id, isActive: true }));
    await waitFor(() => expect(actions.refresh).toHaveBeenCalled());
  });
});

describe('CategoryBlock : ordre et suppression', () => {
  it('« Descendre » envoie le nouvel ordre complet ; les flèches des extrémités sont inactives', async () => {
    const u = userEvent.setup();
    renderBlock(category([menu(1), menu(2), menu(3)]));

    expect((screen.getByRole('button', { name: label('Menu 1', t.menu.moveEarlier) }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: label('Menu 3', t.menu.moveLater) }) as HTMLButtonElement).disabled).toBe(true);
    await u.click(screen.getByRole('button', { name: label('Menu 1', t.menu.moveLater) }));

    await waitFor(() =>
      expect(actions.reorderMenusAction).toHaveBeenCalledWith({
        restaurantId: RESTAURANT,
        categoryId: 'c1',
        menuIds: [menu(2).id, menu(1).id, menu(3).id],
      }),
    );
  });

  it('la suppression demande confirmation : « Non, garder » ne supprime rien ; « Oui, supprimer » supprime', async () => {
    const u = userEvent.setup();
    renderBlock(category([menu(1), menu(2)]));

    await u.click(screen.getByRole('button', { name: label('Menu 2', t.menu.delete) }));
    const dialog = await screen.findByRole('dialog');
    await u.click(within(dialog).getByRole('button', { name: t.delete.cancel, hidden: true }));
    expect(actions.deleteMenuAction).not.toHaveBeenCalled();

    await u.click(screen.getByRole('button', { name: label('Menu 2', t.menu.delete) }));
    await u.click(await screen.findByRole('button', { name: t.delete.confirm }));

    await waitFor(() => expect(actions.deleteMenuAction).toHaveBeenCalledWith({ restaurantId: RESTAURANT, menuId: menu(2).id }));
    await waitFor(() => expect(actions.refresh).toHaveBeenCalled());
  });

  it('restaurant non modifiable : menus visibles, aucune commande', () => {
    renderBlock(category([menu(1)]), false);

    expect(screen.getByText('Menu 1')).toBeTruthy();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByTestId('add-menu')).toBeNull();
    expect(screen.queryByRole('button', { name: new RegExp(t.menu.delete) })).toBeNull();
  });
});

describe('MenuSection : composant public', () => {
  function renderSection(props: Parameters<typeof MenuSection>[0]) {
    return render(
      <NextIntlClientProvider locale="fr" messages={{ menus: fr.menus }}>
        <MenuSection {...props} />
      </NextIntlClientProvider>,
    );
  }

  const dishes = [
    { id: 'm1', name: 'Thiéboudienne', description: 'Riz au *poisson*\n- sauce\n- légumes', photo: { url: 'https://exemple.test/sign/a.webp?token=t', alt: 'Thiéboudienne' } },
    { id: 'm2', name: 'Yassa', description: null, photo: null },
  ];

  it('montre le service, ses horaires bien visibles et ses plats (nom, photo carrée, description mise en forme)', async () => {
    const { container } = renderSection({ category: { kind: 'lunch', startTime: '11:00', endTime: '15:00' }, menus: dishes });

    expect(screen.getByRole('heading', { level: 2, name: t.categories.lunch })).toBeTruthy();
    expect(screen.getByText('11:00 – 15:00')).toBeTruthy();
    expect(screen.getByText(txt(t.section.hoursLabel.replace('{start}', '11:00').replace('{end}', '15:00')))).toBeTruthy();
    expect(screen.getAllByRole('article')).toHaveLength(2);
    expect(screen.getByAltText('Thiéboudienne').getAttribute('data-unoptimized')).toBe('true');
    expect(container.querySelector('strong')?.textContent).toBe('poisson');
    expect(container.querySelectorAll('li li, ul li')).toHaveLength(2 + 2);
    expect(container.querySelector('[data-next-day]')).toBeNull();
    await expectNoA11yViolations(container);
  });

  it('un service qui passe minuit l’indique par un pictogramme et « jusqu’au lendemain »', () => {
    renderSection({ category: { kind: 'dinner', startTime: '22:00', endTime: '02:00' }, menus: dishes });

    const badge = screen.getByText(t.section.nextDay);
    expect(badge.closest('span')?.querySelector('svg')).not.toBeNull();
  });

  it('adaptée au téléphone : une colonne, puis deux et trois colonnes sur grands écrans', () => {
    const { container } = renderSection({ category: { kind: 'snack', startTime: '16:00', endTime: '18:00' }, menus: dishes });

    expect(container.querySelector('ul')?.className).toMatch(/grid-cols-1.*sm:grid-cols-2.*lg:grid-cols-3/);
  });

  it('aucun plat : rien n’est dessiné ; horaires absents : seulement le nom du service', () => {
    const empty = renderSection({ category: { kind: 'breakfast', startTime: '07:00', endTime: '10:00' }, menus: [] });
    expect(empty.container.innerHTML).toBe('');
    empty.unmount();

    renderSection({ category: { kind: 'breakfast', startTime: null, endTime: null }, menus: dishes });
    expect(screen.getByRole('heading', { level: 2, name: t.categories.breakfast })).toBeTruthy();
    expect(screen.queryByText(/–/)).toBeNull();
  });

  it('une description piégée ne produit aucun HTML (tests complets : RichDescription)', () => {
    const { container } = renderSection({
      category: { kind: 'lunch', startTime: '11:00', endTime: '15:00' },
      menus: [{ id: 'x', name: 'Piège', description: '<img src=x onerror=alert(1)>\n[a](javascript:alert(1))', photo: null }],
    });

    expect(container.querySelector('img, a, script')).toBeNull();
    expect(container.textContent).toContain('<img src=x onerror=alert(1)>');
  });
});

describe('contenu désactivé par l’administration (prompt 21)', () => {
  it('le service et le menu visés le disent au restaurateur ; les autres non', () => {
    const { unmount } = renderBlock(category([menu(1, { blocked: true }), menu(2)], { blocked: true }));
    expect(screen.getAllByText(txt(t.adminBlocked))).toHaveLength(2);
    unmount();

    renderBlock(category([menu(1), menu(2)]));
    expect(screen.queryByText(txt(t.adminBlocked))).toBeNull();
  });
});
