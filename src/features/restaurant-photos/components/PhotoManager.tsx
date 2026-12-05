'use client';

import { useRef, useState, type ChangeEvent } from 'react';
import { useTranslations } from 'next-intl';
import { Alert } from '@/components/ui/Alert';
import { AppImage } from '@/components/ui/AppImage';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Heading } from '@/components/ui/Heading';
import { Modal } from '@/components/ui/Modal';
import { Icon } from '@/components/ui/Icon';
import { Text } from '@/components/ui/Text';
import { createClient } from '@/lib/supabase/client';
import { useIsHydrated } from '@/lib/utils/use-is-hydrated';
import { useServerRefresh } from '@/lib/utils/use-server-refresh';
import {
  deleteRestaurantPhotoAction,
  reorderRestaurantPhotosAction,
  setPrimaryRestaurantPhotoAction,
} from '../actions/manage-photos';
import {
  prepareRestaurantPhotoUploadAction,
  registerRestaurantPhotoAction,
} from '../actions/upload-photos';
import {
  ImageReadError,
  ImageTooLargeError,
  browserCodec,
  optimizeImage,
  type OptimizedImage,
} from '../services/optimize-image';
import { MAX_PHOTOS_PER_RESTAURANT } from '../services/photo-rules';
import type { PhotoUploadSlot, PhotoView } from '../types/photos';

/** Envoie un fichier à l'adresse d'envoi préparée par le serveur ; vrai si le stockage l'a reçu. */
export type PhotoUploader = (
  target: { path: string; token: string },
  blob: Blob,
) => Promise<boolean>;

/** Envoi direct au stockage (clé publique) avec le jeton à usage unique rendu par le serveur : la RLS a été vérifiée à sa création. */
const browserUploader: PhotoUploader = async (target, blob) => {
  const { error } = await createClient()
    .storage.from('restaurant-photos')
    .uploadToSignedUrl(target.path, target.token, blob, { contentType: blob.type });
  return error === null;
};

type PhotoManagerProps = {
  restaurantId: string;
  photos: readonly PhotoView[];
  /** Faux si la fiche n'est plus modifiable (suspendue ou archivée) : les photos restent visibles, sans commande. */
  canEdit: boolean;
  /** Nombre de photos au plus, réglé par la plateforme (huit par défaut, jamais davantage). */
  max?: number;
  /** Préparation des images et envoi : remplaçables dans les tests. */
  optimize?: (file: File) => Promise<OptimizedImage>;
  uploader?: PhotoUploader;
};

type MessageKey =
  | 'notImage'
  | 'unreadable'
  | 'tooLarge'
  | 'invalidFile'
  | 'limitReached'
  | 'uploadFailed'
  | 'rateLimited'
  | 'generic';

type FailureShape = { code: string; fieldErrors?: Record<string, string[]> | undefined };

/** Message pour une erreur du serveur : un code de refus de fichier, la limite de débit, ou une erreur générique. */
function messageForFailure(error: FailureShape): MessageKey {
  const codes = [...(error.fieldErrors?.file ?? []), ...(error.fieldErrors?.files ?? [])];
  if (codes.includes('limit_reached')) return 'limitReached';
  if (codes.includes('too_large')) return 'tooLarge';
  if (codes.length > 0) return 'invalidFile';
  if (error.code === 'RATE_LIMITED') return 'rateLimited';
  return 'generic';
}

/** Un fichier est traité comme une image si son type l'annonce ou si son extension le laisse croire (le serveur revérifie tout). */
function looksLikeImage(file: File): boolean {
  return file.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif|gif|bmp|avif)$/i.test(file.name);
}

/**
 * Gestion des photos d'un restaurant : ajout MULTIPLE (jusqu'à la limite de la plateforme), choix de la photo principale, réordonnancement par
 * flèches, suppression après confirmation. Interface faite de grands boutons et de pictogrammes.
 *
 * Chaque image est préparée dans le navigateur (1 200 px, WebP, moins de 200 Kio), envoyée directement au stockage avec une adresse
 * d'envoi préparée par le serveur (noms générés par le serveur), puis enregistrée par le serveur, qui relit les fichiers. Aucune
 * vérification du navigateur ne fait foi : le serveur refuse et SUPPRIME tout fichier invalide.
 */
export function PhotoManager({
  restaurantId,
  photos,
  canEdit,
  optimize = (file) => optimizeImage(file, browserCodec),
  uploader = browserUploader,
  max = MAX_PHOTOS_PER_RESTAURANT,
}: PhotoManagerProps) {
  const t = useTranslations('restaurantPhotos');
  const { refreshing, refresh } = useServerRefresh();
  const hydrated = useIsHydrated();
  const inputRef = useRef<HTMLInputElement>(null);
  const busyLock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [message, setMessage] = useState<{ tone: 'error' | 'success'; key: MessageKey | 'added' } | null>(null);
  const [toDelete, setToDelete] = useState<PhotoView | null>(null);

  const remaining = max - photos.length;
  // Les commandes attendent la fin de l'opération ET l'affichage des photos à jour.
  const waiting = busy || refreshing;

  /** Une opération à la fois : verrou posé avant tout `await` (double clic, deux fichiers choisis coup sur coup). */
  async function run(task: () => Promise<void>) {
    if (busyLock.current) return;
    busyLock.current = true;
    setBusy(true);
    setMessage(null);
    try {
      await task();
    } catch {
      // Connexion perdue pendant l'opération.
      setMessage({ tone: 'error', key: 'generic' });
    }
    busyLock.current = false;
    setBusy(false);
    setProgress(null);
  }

  async function addFiles(files: File[]) {
    if (files.length === 0) return;
    if (!files.every(looksLikeImage)) {
      setMessage({ tone: 'error', key: 'notImage' });
      return;
    }
    if (files.length > remaining) {
      setMessage({ tone: 'error', key: 'limitReached' });
      return;
    }

    await run(async () => {
      setProgress({ done: 0, total: files.length });

      // 1. Préparation dans le navigateur (une image après l'autre : la mémoire d'un téléphone est comptée).
      const prepared: OptimizedImage[] = [];
      for (const file of files) {
        try {
          prepared.push(await optimize(file));
        } catch (error) {
          const key =
            error instanceof ImageReadError
              ? 'unreadable'
              : error instanceof ImageTooLargeError
                ? 'tooLarge'
                : 'generic';
          setMessage({ tone: 'error', key });
          return;
        }
      }

      // 2. Le serveur choisit les noms et obtient les adresses d'envoi.
      const preparation = await prepareRestaurantPhotoUploadAction({
        restaurantId,
        files: prepared.map((image) => ({ format: image.format })),
      });
      if (!preparation.ok) {
        setMessage({ tone: 'error', key: messageForFailure(preparation.error) });
        return;
      }
      const slots: PhotoUploadSlot[] = preparation.data.slots;

      // 3. Envoi direct au stockage puis enregistrement par le serveur, photo après photo.
      let added = 0;
      let failure: MessageKey | null = null;
      for (const [index, image] of prepared.entries()) {
        const slot = slots[index];
        if (!slot) break;
        const sent =
          (await uploader(slot.main, image.main)) && (await uploader(slot.thumbnail, image.thumbnail));
        if (!sent) {
          failure = 'uploadFailed';
          break;
        }
        const saved = await registerRestaurantPhotoAction({ restaurantId, slot: slot.slot });
        if (!saved.ok) {
          failure = messageForFailure(saved.error);
          break;
        }
        added += 1;
        setProgress({ done: added, total: files.length });
      }

      if (added > 0) refresh();
      setMessage(
        failure
          ? { tone: 'error', key: failure }
          : { tone: 'success', key: 'added' },
      );
    });
  }

  function handleInput(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    // Le champ est vidé : choisir de nouveau le même fichier déclenche encore l'événement.
    event.target.value = '';
    void addFiles(files);
  }

  async function act(action: () => Promise<{ ok: true } | { ok: false; error: FailureShape }>) {
    await run(async () => {
      const result = await action();
      if (result.ok) refresh();
      else setMessage({ tone: 'error', key: messageForFailure(result.error) });
    });
  }

  function move(photo: PhotoView, offset: -1 | 1) {
    const ids = photos.map((item) => item.id);
    const from = ids.indexOf(photo.id);
    const to = from + offset;
    if (from < 0 || to < 0 || to >= ids.length) return;
    [ids[from], ids[to]] = [ids[to] as string, ids[from] as string];
    void act(() => reorderRestaurantPhotosAction({ restaurantId, photoIds: ids }));
  }

  return (
    <section aria-labelledby="photos-title" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Heading level={2} id="photos-title">
          {t('title')}
        </Heading>
        <Text tone="muted" aria-live="polite">
          {t('count', { count: photos.length, max })}
        </Text>
      </div>

      {message ? (
        <Alert tone={message.tone === 'success' ? 'success' : 'error'}>
          {t(message.key === 'added' ? 'added' : `errors.${message.key}`)}
        </Alert>
      ) : null}

      {canEdit ? (
        <div className="flex flex-col gap-2">
          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            multiple
            hidden
            tabIndex={-1}
            aria-label={t('add')}
            onChange={handleInput}
          />
          <Button
            icon="plus"
            fullWidth
            disabled={!hydrated || waiting || remaining <= 0}
            onClick={() => inputRef.current?.click()}
          >
            {t('add')}
          </Button>
          {remaining <= 0 ? <Text tone="muted">{t('limit', { max })}</Text> : null}
          {progress ? (
            <p role="status" className="flex items-center gap-2 text-base text-ink">
              <Icon name="spinner" className="animate-spin motion-reduce:animate-none" />
              {t('progress', { done: progress.done, total: progress.total })}
            </p>
          ) : null}
        </div>
      ) : null}

      {photos.length === 0 ? (
        <Text tone="muted">{t('empty')}</Text>
      ) : (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {photos.map((photo, index) => (
            <li
              key={photo.id}
              className="flex flex-col gap-3 rounded-xl border border-line bg-white p-3"
              data-photo-id={photo.id}
            >
              <AppImage src={photo.url} alt={photo.alt} ratio="dish" sizes="400px" unoptimized />
              {photo.isPrimary ? <Badge tone="success" icon="check">{t('primary')}</Badge> : null}
              {photo.hidden ? <Badge tone="error">{t('adminHidden')}</Badge> : null}
              {canEdit ? (
                <div className="flex flex-col gap-2">
                  {!photo.isPrimary ? (
                    <Button
                      variant="outline"
                      icon="check"
                      disabled={!hydrated || waiting}
                      onClick={() =>
                        void act(() =>
                          setPrimaryRestaurantPhotoAction({ restaurantId, photoId: photo.id }),
                        )
                      }
                    >
                      {t('makePrimary')}
                    </Button>
                  ) : null}
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      variant="outline"
                      icon="arrowBack"
                      aria-label={t('moveEarlier')}
                      disabled={!hydrated || waiting || index === 0}
                      onClick={() => move(photo, -1)}
                    />
                    <Button
                      variant="outline"
                      icon="arrowForward"
                      aria-label={t('moveLater')}
                      disabled={!hydrated || waiting || index === photos.length - 1}
                      onClick={() => move(photo, 1)}
                    />
                  </div>
                  <Button variant="danger" icon="close" disabled={!hydrated || waiting} onClick={() => setToDelete(photo)}>
                    {t('delete')}
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      <Modal
        open={toDelete !== null}
        onClose={() => setToDelete(null)}
        title={t('deleteTitle')}
        closeLabel={t('close')}
      >
        <div className="flex flex-col gap-3">
          <Text>{t('deleteText')}</Text>
          <Button
            variant="danger"
            icon="close"
            disabled={waiting}
            onClick={() => {
              const target = toDelete;
              setToDelete(null);
              if (target) {
                void act(() => deleteRestaurantPhotoAction({ restaurantId, photoId: target.id }));
              }
            }}
          >
            {t('deleteConfirm')}
          </Button>
          <Button variant="outline" onClick={() => setToDelete(null)}>
            {t('cancel')}
          </Button>
        </div>
      </Modal>
    </section>
  );
}
