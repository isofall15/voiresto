// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/components/ui/__tests__/axe';
import { ImageReadError } from '@/features/restaurant-photos/services/optimize-image';
import fr from '@/messages/fr.json';
import type { MenuView } from '../types/menu';

const actions = vi.hoisted(() => ({
  createMenuAction: vi.fn(),
  updateMenuAction: vi.fn(),
  prepareMenuPhotoUploadAction: vi.fn(),
  registerMenuPhotoAction: vi.fn(),
  removeMenuPhotoAction: vi.fn(),
  push: vi.fn(),
}));

vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ push: actions.push, refresh: vi.fn() }) }));
vi.mock('../actions/menu-crud', () => ({ createMenuAction: actions.createMenuAction, updateMenuAction: actions.updateMenuAction }));
vi.mock('../actions/menu-photo', () => ({
  prepareMenuPhotoUploadAction: actions.prepareMenuPhotoUploadAction,
  registerMenuPhotoAction: actions.registerMenuPhotoAction,
  removeMenuPhotoAction: actions.removeMenuPhotoAction,
}));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }));
/* eslint-disable @next/next/no-img-element -- double de next/image : le test ne regarde que les attributs */
vi.mock('next/image', () => ({
  default: ({ src, alt }: { src: string; alt: string }) => <img src={src} alt={alt} />,
}));
/* eslint-enable @next/next/no-img-element */

const { MenuForm } = await import('../components/MenuForm');

const t = fr.menus;
const RESTAURANT = '33333333-3333-4333-8333-333333333333';
const txt = (text: string) => text.replace(/ /g, ' ');

const categories = [
  { id: 'c-b', kind: 'breakfast' as const, count: 0 },
  { id: 'c-l', kind: 'lunch' as const, count: 15 },
  { id: 'c-s', kind: 'snack' as const, count: 4 },
  { id: 'c-d', kind: 'dinner' as const, count: 14 },
];

const optimized = { main: new Blob(['m'], { type: 'image/webp' }), thumbnail: new Blob(['t'], { type: 'image/webp' }), format: 'webp' as const };

function renderForm(props: Partial<Parameters<typeof MenuForm>[0]> = {}) {
  const optimize = vi.fn(async () => optimized);
  const uploader = vi.fn(async () => true);
  const view = render(
    <NextIntlClientProvider locale="fr" messages={{ menus: fr.menus }}>
      <MenuForm restaurantId={RESTAURANT} categories={categories} mode={{ kind: 'create', categoryId: 'c-b' }} optimize={optimize} uploader={uploader} {...props} />
    </NextIntlClientProvider>,
  );
  return { ...view, optimize, uploader };
}

const existing: MenuView = {
  id: '55555555-5555-4555-8555-555555555555',
  name: 'Yassa',
  description: 'Poulet',
  isActive: false,
  position: 0,
  categoryId: 'c-s',
  photo: { url: 'https://exemple.test/sign/a.webp?token=t', alt: 'Yassa' },
};

beforeEach(() => {
  for (const mock of Object.values(actions)) mock.mockReset();
  actions.createMenuAction.mockResolvedValue({ ok: true, data: { menuId: 'new-menu' } });
  actions.updateMenuAction.mockResolvedValue({ ok: true, data: { menuId: existing.id } });
  actions.prepareMenuPhotoUploadAction.mockResolvedValue({
    ok: true,
    data: { slot: 'slot-1', main: { path: `${RESTAURANT}/m.webp`, token: 'jm' }, thumbnail: { path: `${RESTAURANT}/t.webp`, token: 'jt' } },
  });
  actions.registerMenuPhotoAction.mockResolvedValue({ ok: true, data: { menuId: 'new-menu' } });
  actions.removeMenuPhotoAction.mockResolvedValue({ ok: true, data: { menuId: existing.id } });
  URL.createObjectURL = vi.fn(() => 'blob:apercu');
  URL.revokeObjectURL = vi.fn();
});
afterEach(cleanup);

const photoInput = (container: HTMLElement) => container.querySelector('input[type="file"]') as HTMLInputElement;
const submit = () => screen.getByRole('button', { name: t.form.save });

describe('MenuForm : création', () => {
  it('propose les quatre services en grands boutons à pictogramme ; un service complet n’est pas proposé', async () => {
    const { container } = renderForm();

    expect(screen.getAllByRole('radio')).toHaveLength(4);
    expect((screen.getByRole('radio', { name: new RegExp(t.categories.lunch) }) as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText(t.form.category.full)).toBeTruthy();
    expect((screen.getByRole('radio', { name: new RegExp(t.categories.dinner) }) as HTMLInputElement).disabled).toBe(false);
    expect((screen.getByRole('radio', { name: new RegExp(t.categories.breakfast) }) as HTMLInputElement).checked).toBe(true);
    expect(container.querySelectorAll('label svg').length).toBeGreaterThanOrEqual(4);
    await expectNoA11yViolations(container);
  });

  it('le nom est obligatoire : rien n’est envoyé sans lui', async () => {
    const u = userEvent.setup();
    renderForm();

    await u.click(submit());

    expect(await screen.findByText(txt(t.errors.required))).toBeTruthy();
    expect(actions.createMenuAction).not.toHaveBeenCalled();
  });

  it('envoie le menu avec la catégorie choisie, puis retourne à la liste', async () => {
    const u = userEvent.setup();
    renderForm();

    await u.type(screen.getByLabelText(new RegExp(t.form.name.label)), 'Thiéboudienne');
    await u.type(screen.getByLabelText(t.form.description.label), '- riz');
    await u.click(screen.getByRole('radio', { name: new RegExp(t.categories.dinner) }));
    await u.click(submit());

    await waitFor(() =>
      expect(actions.createMenuAction).toHaveBeenCalledWith({
        restaurantId: RESTAURANT,
        categoryId: 'c-d',
        name: 'Thiéboudienne',
        description: '- riz',
        isActive: true,
      }),
    );
    await waitFor(() => expect(actions.push).toHaveBeenCalledWith(`/dashboard/restaurants/${RESTAURANT}/menus`));
    // Le formulaire n'envoie jamais de champ réservé (position, chemins de photo, restaurant du menu).
    const payload = actions.createMenuAction.mock.calls[0]?.[0] as Record<string, unknown>;
    for (const reserved of ['position', 'photoPath', 'thumbnailPath', 'menuId', 'id']) expect(payload).not.toHaveProperty(reserved);
  });

  it('un menu désactivé à la création : l’interrupteur envoie « isActive: false »', async () => {
    const u = userEvent.setup();
    renderForm();

    await u.type(screen.getByLabelText(new RegExp(t.form.name.label)), 'Plat caché');
    await u.click(screen.getByRole('switch'));
    await u.click(submit());

    await waitFor(() => expect(actions.createMenuAction).toHaveBeenCalledWith(expect.objectContaining({ isActive: false })));
  });

  it('un double clic n’envoie qu’une seule création', async () => {
    const u = userEvent.setup();
    actions.createMenuAction.mockImplementation(() => new Promise(() => undefined));
    renderForm();
    await u.type(screen.getByLabelText(new RegExp(t.form.name.label)), 'Yassa');

    await u.dblClick(submit());

    expect(actions.createMenuAction).toHaveBeenCalledTimes(1);
  });

  it('service complet entre-temps : message clair, on reste sur le formulaire', async () => {
    const u = userEvent.setup();
    actions.createMenuAction.mockResolvedValue({ ok: false, error: { code: 'VALIDATION', errorId: 'e', fieldErrors: { categoryId: ['limit_reached'] } } });
    renderForm();
    await u.type(screen.getByLabelText(new RegExp(t.form.name.label)), 'Yassa');

    await u.click(submit());

    expect((await screen.findAllByText(txt(t.errors.limitReached))).length).toBeGreaterThan(0);
    expect(actions.push).not.toHaveBeenCalled();
  });
});

describe('MenuForm : photo carrée', () => {
  it('prépare la photo (rognée au carré), l’envoie directement après l’enregistrement du menu, puis l’enregistre', async () => {
    const u = userEvent.setup();
    const { container, optimize, uploader } = renderForm();
    await u.type(screen.getByLabelText(new RegExp(t.form.name.label)), 'Thiéboudienne');

    await u.upload(photoInput(container), new File(['x'], 'plat.jpg', { type: 'image/jpeg' }));
    expect(await screen.findByAltText('Thiéboudienne')).toBeTruthy();
    expect(optimize).toHaveBeenCalledTimes(1);
    await u.click(submit());

    await waitFor(() => expect(actions.registerMenuPhotoAction).toHaveBeenCalledWith({ restaurantId: RESTAURANT, menuId: 'new-menu', slot: 'slot-1' }));
    expect(actions.prepareMenuPhotoUploadAction).toHaveBeenCalledWith({ restaurantId: RESTAURANT, menuId: 'new-menu', format: 'webp' });
    expect(uploader.mock.calls.map((call) => (call as unknown[])[0])).toEqual([
      { path: `${RESTAURANT}/m.webp`, token: 'jm' },
      { path: `${RESTAURANT}/t.webp`, token: 'jt' },
    ]);
    await waitFor(() => expect(actions.push).toHaveBeenCalled());
  });

  it('un fichier qui n’est pas une image est refusé avant toute préparation', async () => {
    const u = userEvent.setup({ applyAccept: false });
    const { container, optimize } = renderForm();

    await u.upload(photoInput(container), new File(['MZ'], 'virus.exe', { type: 'application/x-msdownload' }));

    expect(await screen.findByText(t.errors.notImage)).toBeTruthy();
    expect(optimize).not.toHaveBeenCalled();
  });

  it('une photo refusée par le serveur parce qu’elle montre sa position est signalée comme un fichier refusé', async () => {
    const u = userEvent.setup();
    actions.registerMenuPhotoAction.mockResolvedValue({ ok: false, error: { code: 'VALIDATION', errorId: 'e', fieldErrors: { file: ['private_metadata'] } } });
    const { container } = renderForm();
    await u.type(screen.getByLabelText(new RegExp(t.form.name.label)), 'Yassa');
    await u.upload(photoInput(container), new File(['x'], 'plat.jpg', { type: 'image/jpeg' }));
    await screen.findByAltText('Yassa');

    await u.click(submit());

    expect(await screen.findByText(txt(t.errors.invalidFile))).toBeTruthy();
    expect(actions.push).not.toHaveBeenCalled();
  });

  it('une image illisible est signalée', async () => {
    const u = userEvent.setup();
    const { container } = renderForm({ optimize: vi.fn(async () => { throw new ImageReadError(); }) });

    await u.upload(photoInput(container), new File(['x'], 'cassee.jpg', { type: 'image/jpeg' }));

    expect(await screen.findByText(t.errors.unreadable)).toBeTruthy();
  });

  it('échec de l’envoi de la photo : le menu est enregistré, on reste sur la page, le nouvel essai le MODIFIE (aucun doublon)', async () => {
    const u = userEvent.setup();
    let ok = false;
    const uploader = vi.fn(async () => ok);
    const { container } = renderForm({ uploader });
    await u.type(screen.getByLabelText(new RegExp(t.form.name.label)), 'Yassa');
    await u.upload(photoInput(container), new File(['x'], 'plat.jpg', { type: 'image/jpeg' }));
    await screen.findByAltText('Yassa');

    await u.click(submit());
    expect(await screen.findByText(t.errors.uploadFailed)).toBeTruthy();
    expect(actions.createMenuAction).toHaveBeenCalledTimes(1);
    expect(actions.push).not.toHaveBeenCalled();

    ok = true;
    await u.click(submit());

    await waitFor(() => expect(actions.updateMenuAction).toHaveBeenCalledWith(expect.objectContaining({ menuId: 'new-menu' })));
    expect(actions.createMenuAction).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(actions.push).toHaveBeenCalled());
  });
});

describe('MenuForm : modification', () => {
  it('reprend le menu (nom, description, service, état, photo) et enregistre avec son identifiant', async () => {
    const u = userEvent.setup();
    renderForm({ mode: { kind: 'edit', menu: existing } });

    expect((screen.getByLabelText(new RegExp(t.form.name.label)) as HTMLInputElement).value).toBe('Yassa');
    expect((screen.getByRole('radio', { name: new RegExp(t.categories.snack) }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('false');
    expect(screen.getByAltText('Yassa')).toBeTruthy();

    await u.clear(screen.getByLabelText(new RegExp(t.form.name.label)));
    await u.type(screen.getByLabelText(new RegExp(t.form.name.label)), 'Yassa poulet');
    await u.click(submit());

    await waitFor(() =>
      expect(actions.updateMenuAction).toHaveBeenCalledWith({
        restaurantId: RESTAURANT,
        menuId: existing.id,
        categoryId: 'c-s',
        name: 'Yassa poulet',
        description: 'Poulet',
        isActive: false,
      }),
    );
    expect(actions.createMenuAction).not.toHaveBeenCalled();
  });

  it('« Retirer la photo » la supprime à l’enregistrement', async () => {
    const u = userEvent.setup();
    renderForm({ mode: { kind: 'edit', menu: existing } });

    await u.click(screen.getByRole('button', { name: t.form.photo.remove }));
    await u.click(submit());

    await waitFor(() => expect(actions.removeMenuPhotoAction).toHaveBeenCalledWith({ restaurantId: RESTAURANT, menuId: existing.id }));
    expect(actions.prepareMenuPhotoUploadAction).not.toHaveBeenCalled();
  });

  it('le service actuel d’un menu reste choisissable même si le service est complet', () => {
    renderForm({
      categories: [{ id: 'c-s', kind: 'snack', count: 15 }, { id: 'c-d', kind: 'dinner', count: 15 }],
      mode: { kind: 'edit', menu: existing },
    });

    expect((screen.getByRole('radio', { name: new RegExp(t.categories.snack) }) as HTMLInputElement).disabled).toBe(false);
    expect((screen.getByRole('radio', { name: new RegExp(t.categories.dinner) }) as HTMLInputElement).disabled).toBe(true);
  });
});
