// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/components/ui/__tests__/axe';
import fr from '@/messages/fr.json';
import type { PhotoView } from '../types/photos';

const actions = vi.hoisted(() => ({
  prepareRestaurantPhotoUploadAction: vi.fn(),
  registerRestaurantPhotoAction: vi.fn(),
  setPrimaryRestaurantPhotoAction: vi.fn(),
  reorderRestaurantPhotosAction: vi.fn(),
  deleteRestaurantPhotoAction: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ refresh: actions.refresh }) }));
vi.mock('../actions/upload-photos', () => ({
  prepareRestaurantPhotoUploadAction: actions.prepareRestaurantPhotoUploadAction,
  registerRestaurantPhotoAction: actions.registerRestaurantPhotoAction,
}));
vi.mock('../actions/manage-photos', () => ({
  setPrimaryRestaurantPhotoAction: actions.setPrimaryRestaurantPhotoAction,
  reorderRestaurantPhotosAction: actions.reorderRestaurantPhotosAction,
  deleteRestaurantPhotoAction: actions.deleteRestaurantPhotoAction,
}));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }));
/* eslint-disable @next/next/no-img-element -- double de next/image : le test ne regarde que les attributs */
vi.mock('next/image', () => ({
  default: ({ src, alt, unoptimized }: { src: string; alt: string; unoptimized?: boolean }) => (
    <img src={src} alt={alt} data-unoptimized={String(Boolean(unoptimized))} />
  ),
}));
/* eslint-enable @next/next/no-img-element */

const { PhotoManager } = await import('../components/PhotoManager');
const { ImageReadError } = await import('../services/optimize-image');

const t = fr.restaurantPhotos;
const RESTAURANT = '33333333-3333-4333-8333-333333333333';
const txt = (text: string) => text.replace(/ /g, ' ');

const photo = (index: number, patch: Partial<PhotoView> = {}): PhotoView => ({
  id: `55555555-5555-4555-8555-55555555555${index}`,
  alt: 'Chez Awa',
  isPrimary: index === 1,
  position: index - 1,
  url: `https://exemple.test/sign/${index}.webp?token=t`,
  ...patch,
});

const optimizedImage = { main: new Blob(['m'], { type: 'image/webp' }), thumbnail: new Blob(['t'], { type: 'image/webp' }), format: 'webp' as const };

function renderManager(props: Partial<Parameters<typeof PhotoManager>[0]> = {}) {
  const optimize = vi.fn(async () => optimizedImage);
  const uploader = vi.fn(async () => true);
  const view = render(
    <NextIntlClientProvider locale="fr" messages={{ restaurantPhotos: fr.restaurantPhotos }}>
      <PhotoManager restaurantId={RESTAURANT} photos={[]} canEdit optimize={optimize} uploader={uploader} {...props} />
    </NextIntlClientProvider>,
  );
  return { ...view, optimize, uploader };
}

const fileInput = (container: HTMLElement) => container.querySelector('input[type="file"]') as HTMLInputElement;
const image = (name: string, type = 'image/jpeg') => new File(['x'], name, { type });

const slot = (index: number) => ({
  slot: `slot-${index}`,
  main: { path: `${RESTAURANT}/m${index}.webp`, token: `jm${index}` },
  thumbnail: { path: `${RESTAURANT}/t${index}.webp`, token: `jt${index}` },
});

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
  actions.prepareRestaurantPhotoUploadAction.mockImplementation(async (input: { files: unknown[] }) => ({
    ok: true,
    data: { slots: input.files.map((_, index) => slot(index + 1)) },
  }));
  actions.registerRestaurantPhotoAction.mockResolvedValue({ ok: true, data: { photoId: 'p' } });
  for (const name of ['setPrimaryRestaurantPhotoAction', 'reorderRestaurantPhotosAction', 'deleteRestaurantPhotoAction'] as const) {
    actions[name].mockResolvedValue({ ok: true, data: {} });
  }
});
afterEach(cleanup);

describe('PhotoManager : affichage', () => {
  it('sans photo : phrase courte, compteur et grand bouton d’ajout', async () => {
    const { container } = renderManager();

    expect(screen.getByText(txt(t.empty))).toBeTruthy();
    expect(screen.getByText('0 sur 8 photos')).toBeTruthy();
    expect(screen.getByRole('button', { name: t.add })).toBeTruthy();
    await expectNoA11yViolations(container);
  });

  it('montre chaque photo par le composant d’image (texte alternatif, adresse signée), avec « Photo principale » sur la principale seulement', async () => {
    const photos = [photo(1), photo(2), photo(3)];
    const { container } = renderManager({ photos });

    expect(screen.getAllByAltText('Chez Awa')).toHaveLength(3);
    expect(screen.getAllByAltText('Chez Awa')[0]?.getAttribute('data-unoptimized')).toBe('true');
    expect(screen.getAllByText(t.primary)).toHaveLength(1);
    // La photo principale n'a pas de bouton « Choisir comme principale » ; les autres en ont un.
    expect(screen.getAllByRole('button', { name: t.makePrimary })).toHaveLength(2);
    await expectNoA11yViolations(container);
  });

  it('les flèches des extrémités sont inactives', () => {
    renderManager({ photos: [photo(1), photo(2), photo(3)] });

    const earlier = screen.getAllByRole('button', { name: t.moveEarlier }) as HTMLButtonElement[];
    const later = screen.getAllByRole('button', { name: t.moveLater }) as HTMLButtonElement[];
    expect(earlier[0]?.disabled).toBe(true);
    expect(earlier[1]?.disabled).toBe(false);
    expect(later[2]?.disabled).toBe(true);
    expect(later[0]?.disabled).toBe(false);
  });

  it('huit photos : le bouton d’ajout est inactif et la limite est expliquée', () => {
    renderManager({ photos: Array.from({ length: 8 }, (_, index) => photo(index + 1)) });

    expect((screen.getByRole('button', { name: t.add }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(txt(t.limit.replace('{max}', '8')))).toBeTruthy();
  });

  it('restaurant non modifiable : photos visibles, aucune commande', () => {
    renderManager({ photos: [photo(1), photo(2)], canEdit: false });

    expect(screen.getAllByAltText('Chez Awa')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: t.add })).toBeNull();
    expect(screen.queryByRole('button', { name: t.delete })).toBeNull();
    expect(screen.queryByRole('button', { name: t.moveLater })).toBeNull();
  });
});

describe('PhotoManager : ajout de photos', () => {
  it('prépare, envoie les deux fichiers de chaque photo à l’adresse du serveur, enregistre, puis rafraîchit', async () => {
    const u = userEvent.setup();
    const { container, optimize, uploader } = renderManager();

    await u.upload(fileInput(container), [image('a.jpg'), image('b.jpg')]);

    await waitFor(() => expect(actions.registerRestaurantPhotoAction).toHaveBeenCalledTimes(2));
    expect(optimize).toHaveBeenCalledTimes(2);
    expect(actions.prepareRestaurantPhotoUploadAction).toHaveBeenCalledTimes(1);
    expect(actions.prepareRestaurantPhotoUploadAction).toHaveBeenCalledWith({
      restaurantId: RESTAURANT,
      files: [{ format: 'webp' }, { format: 'webp' }],
    });
    // Quatre envois directs : photo et miniature, pour chacune des deux photos.
    expect(uploader.mock.calls.map((call) => (call as unknown[])[0])).toEqual([
      slot(1).main, slot(1).thumbnail, slot(2).main, slot(2).thumbnail,
    ]);
    expect(actions.registerRestaurantPhotoAction.mock.calls.map((call) => call[0])).toEqual([
      { restaurantId: RESTAURANT, slot: 'slot-1' },
      { restaurantId: RESTAURANT, slot: 'slot-2' },
    ]);
    await waitFor(() => expect(actions.refresh).toHaveBeenCalled());
    expect(await screen.findByText(t.added)).toBeTruthy();
  });

  it('un fichier qui n’est pas une image est refusé avant toute préparation', async () => {
    const u = userEvent.setup({ applyAccept: false });
    const { container, optimize } = renderManager();

    await u.upload(fileInput(container), [new File(['MZ'], 'virus.exe', { type: 'application/x-msdownload' })]);

    expect(await screen.findByText(t.errors.notImage)).toBeTruthy();
    expect(optimize).not.toHaveBeenCalled();
    expect(actions.prepareRestaurantPhotoUploadAction).not.toHaveBeenCalled();
  });

  it('plus de photos que de places restantes : refusé avant toute préparation', async () => {
    const u = userEvent.setup();
    const { container, optimize } = renderManager({ photos: Array.from({ length: 7 }, (_, index) => photo(index + 1)) });

    await u.upload(fileInput(container), [image('a.jpg'), image('b.jpg')]);

    expect(await screen.findByText(t.errors.limitReached)).toBeTruthy();
    expect(optimize).not.toHaveBeenCalled();
  });

  it('une image illisible est signalée, rien n’est envoyé', async () => {
    const u = userEvent.setup();
    const { container } = renderManager({ optimize: vi.fn(async () => { throw new ImageReadError(); }) });

    await u.upload(fileInput(container), [image('cassee.jpg')]);

    expect(await screen.findByText(t.errors.unreadable)).toBeTruthy();
    expect(actions.prepareRestaurantPhotoUploadAction).not.toHaveBeenCalled();
  });

  it('le serveur refuse une photo (trop lourde) : message clair, pas de rafraîchissement si rien n’a été ajouté', async () => {
    const u = userEvent.setup();
    actions.registerRestaurantPhotoAction.mockResolvedValue({
      ok: false,
      error: { code: 'VALIDATION', errorId: 'e', fieldErrors: { file: ['too_large'] } },
    });
    const { container } = renderManager();

    await u.upload(fileInput(container), [image('a.jpg')]);

    expect(await screen.findByText(t.errors.tooLarge)).toBeTruthy();
    expect(actions.refresh).not.toHaveBeenCalled();
  });

  it('un envoi refusé par le stockage est signalé et arrête la série', async () => {
    const u = userEvent.setup();
    const { container } = renderManager({ uploader: vi.fn(async () => false) });

    await u.upload(fileInput(container), [image('a.jpg'), image('b.jpg')]);

    expect(await screen.findByText(t.errors.uploadFailed)).toBeTruthy();
    expect(actions.registerRestaurantPhotoAction).not.toHaveBeenCalled();
  });

  it('la préparation refusée par le serveur (limite de huit atteinte entre-temps) est expliquée', async () => {
    const u = userEvent.setup();
    actions.prepareRestaurantPhotoUploadAction.mockResolvedValue({
      ok: false,
      error: { code: 'VALIDATION', errorId: 'e', fieldErrors: { files: ['limit_reached'] } },
    });
    const { container } = renderManager();

    await u.upload(fileInput(container), [image('a.jpg')]);

    expect(await screen.findByText(t.errors.limitReached)).toBeTruthy();
  });

  it('format de repli : un navigateur sans WebP annonce « jpg » au serveur', async () => {
    const u = userEvent.setup();
    const { container } = renderManager({ optimize: vi.fn(async () => ({ ...optimizedImage, format: 'jpg' as const })) });

    await u.upload(fileInput(container), [image('a.jpg')]);

    await waitFor(() => expect(actions.prepareRestaurantPhotoUploadAction).toHaveBeenCalled());
    expect(actions.prepareRestaurantPhotoUploadAction).toHaveBeenCalledWith({ restaurantId: RESTAURANT, files: [{ format: 'jpg' }] });
  });
});

describe('PhotoManager : principale, ordre, suppression', () => {
  it('« Choisir comme principale » appelle l’action avec la photo choisie', async () => {
    const u = userEvent.setup();
    renderManager({ photos: [photo(1), photo(2)] });

    await u.click(screen.getByRole('button', { name: t.makePrimary }));

    await waitFor(() => expect(actions.setPrimaryRestaurantPhotoAction).toHaveBeenCalledWith({ restaurantId: RESTAURANT, photoId: photo(2).id }));
    await waitFor(() => expect(actions.refresh).toHaveBeenCalled());
  });

  it('« Reculer » envoie le nouvel ordre complet', async () => {
    const u = userEvent.setup();
    renderManager({ photos: [photo(1), photo(2), photo(3)] });

    await u.click(screen.getAllByRole('button', { name: t.moveLater })[0] as HTMLElement);

    await waitFor(() =>
      expect(actions.reorderRestaurantPhotosAction).toHaveBeenCalledWith({
        restaurantId: RESTAURANT,
        photoIds: [photo(2).id, photo(1).id, photo(3).id],
      }),
    );
  });

  it('« Avancer » envoie le nouvel ordre complet', async () => {
    const u = userEvent.setup();
    renderManager({ photos: [photo(1), photo(2), photo(3)] });

    await u.click(screen.getAllByRole('button', { name: t.moveEarlier })[2] as HTMLElement);

    await waitFor(() =>
      expect(actions.reorderRestaurantPhotosAction).toHaveBeenCalledWith({
        restaurantId: RESTAURANT,
        photoIds: [photo(1).id, photo(3).id, photo(2).id],
      }),
    );
  });

  it('la suppression demande une confirmation : « Non, garder » ne supprime rien', async () => {
    const u = userEvent.setup();
    renderManager({ photos: [photo(1), photo(2)] });

    await u.click(screen.getAllByRole('button', { name: t.delete })[1] as HTMLElement);
    const dialog = await screen.findByRole('dialog');
    await u.click(within(dialog).getByRole('button', { name: t.cancel, hidden: true }));

    expect(actions.deleteRestaurantPhotoAction).not.toHaveBeenCalled();
  });

  it('« Oui, supprimer » supprime la photo choisie puis rafraîchit', async () => {
    const u = userEvent.setup();
    renderManager({ photos: [photo(1), photo(2)] });

    await u.click(screen.getAllByRole('button', { name: t.delete })[1] as HTMLElement);
    await u.click(await screen.findByRole('button', { name: t.deleteConfirm }));

    await waitFor(() => expect(actions.deleteRestaurantPhotoAction).toHaveBeenCalledWith({ restaurantId: RESTAURANT, photoId: photo(2).id }));
    await waitFor(() => expect(actions.refresh).toHaveBeenCalled());
  });

  it('une erreur du serveur est signalée sans rafraîchir', async () => {
    const u = userEvent.setup();
    actions.setPrimaryRestaurantPhotoAction.mockResolvedValue({ ok: false, error: { code: 'NOT_FOUND', errorId: 'e' } });
    renderManager({ photos: [photo(1), photo(2)] });

    await u.click(screen.getByRole('button', { name: t.makePrimary }));

    expect(await screen.findByText(t.errors.generic)).toBeTruthy();
    expect(actions.refresh).not.toHaveBeenCalled();
  });
});

describe('photo masquée par la modération (prompt 21)', () => {
  it('seule la photo masquée le signale', () => {
    renderManager({ photos: [photo(1, { hidden: true }), photo(2)] });

    // Testing Library remplace les espaces insécables du texte affiché : le texte cherché doit faire de même.
    expect(screen.getAllByText(t.adminHidden.replace(/\s+/g, ' '))).toHaveLength(1);
  });
});
