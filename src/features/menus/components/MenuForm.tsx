'use client';

import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { Alert } from '@/components/ui/Alert';
import { AppImage } from '@/components/ui/AppImage';
import { Button } from '@/components/ui/Button';
import { Heading } from '@/components/ui/Heading';
import { Icon } from '@/components/ui/Icon';
import { Input } from '@/components/ui/Input';
import { Text } from '@/components/ui/Text';
import { Textarea } from '@/components/ui/Textarea';
import {
  ImageReadError,
  ImageTooLargeError,
  browserCodec,
  optimizeImage,
  type OptimizedImage,
} from '@/features/restaurant-photos/services/optimize-image';
import { useRouter } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils/cn';
import { useIsHydrated } from '@/lib/utils/use-is-hydrated';
import { createMenuAction, updateMenuAction } from '../actions/menu-crud';
import { prepareMenuPhotoUploadAction, registerMenuPhotoAction, removeMenuPhotoAction } from '../actions/menu-photo';
import { MENU_PHOTOS_BUCKET } from '../services/menu-photo';
import { MENU_DESCRIPTION_MAX, MENU_NAME_MAX } from '../schemas/menu';
import { MAX_MENUS_PER_CATEGORY, type MealService, type MenuView } from '../types/menu';
import { CATEGORY_ICONS } from './category-icons';

/** Envoie un fichier à l'adresse d'envoi préparée par le serveur ; vrai si le stockage l'a reçu. */
export type MenuPhotoUploader = (target: { path: string; token: string }, blob: Blob) => Promise<boolean>;

const browserUploader: MenuPhotoUploader = async (target, blob) => {
  const { error } = await createClient()
    .storage.from(MENU_PHOTOS_BUCKET)
    .uploadToSignedUrl(target.path, target.token, blob, { contentType: blob.type });
  return error === null;
};

type MenuFormProps = {
  restaurantId: string;
  /** Services du restaurant avec leur nombre de menus : un service complet (quinze) n'est pas proposé. */
  categories: readonly { id: string; kind: MealService; count: number }[];
  mode: { kind: 'create'; categoryId: string } | { kind: 'edit'; menu: MenuView };
  /** Préparation de l'image et envoi : remplaçables dans les tests. */
  optimize?: (file: File) => Promise<OptimizedImage>;
  uploader?: MenuPhotoUploader;
};

type MessageKey =
  | 'limitReached'
  | 'notImage'
  | 'unreadable'
  | 'tooLarge'
  | 'invalidFile'
  | 'uploadFailed'
  | 'rateLimited'
  | 'generic';
type FailureShape = { code: string; fieldErrors?: Record<string, string[]> | undefined };

function messageForFailure(error: FailureShape): MessageKey {
  const codes = Object.values(error.fieldErrors ?? {}).flat();
  if (codes.includes('limit_reached')) return 'limitReached';
  if (codes.includes('too_large')) return 'tooLarge';
  const fileCodes = ['unsupported_type', 'extension_mismatch', 'invalid_dimensions', 'private_metadata', 'missing_file', 'empty', 'invalid_slot'];
  if (codes.some((code) => fileCodes.includes(code))) {
    return 'invalidFile';
  }
  if (error.code === 'RATE_LIMITED') return 'rateLimited';
  return 'generic';
}

function looksLikeImage(file: File): boolean {
  return file.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif|gif|bmp|avif)$/i.test(file.name);
}

/** Clé d'erreur d'un champ renvoyée par le serveur (`too_small`, `too_big`, `invalid_characters`...). */
function fieldKey(code: string): 'required' | 'tooLong' | 'invalid' {
  if (code === 'too_small' || code === 'invalid_type' || code === 'required') return 'required';
  if (code === 'too_big' || code === 'too_long') return 'tooLong';
  return 'invalid';
}

/**
 * Création et modification d'un menu : nom (obligatoire), description (facultative, texte simple mis en forme à l'affichage), service
 * (obligatoire, grands boutons à pictogramme), menu affiché ou désactivé, photo carrée (préparée dans le navigateur : rognée au
 * carré, 1 200 px, WebP, miniature de 400 px, comme les photos d'un restaurant).
 *
 * Le menu est d'abord enregistré, puis la photo envoyée : si l'envoi de la photo échoue, le menu existe déjà et un nouvel essai
 * le MODIFIE (aucun doublon). Aucune règle du navigateur ne fait foi : le serveur revalide les champs et la limite de quinze menus.
 */
export function MenuForm({
  restaurantId,
  categories,
  mode,
  optimize = (file) => optimizeImage(file, browserCodec, { square: true }),
  uploader = browserUploader,
}: MenuFormProps) {
  const t = useTranslations('menus');
  const router = useRouter();
  const hydrated = useIsHydrated();
  const submitLock = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const initial = mode.kind === 'edit' ? mode.menu : null;
  const [name, setName] = useState(initial?.name ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [categoryId, setCategoryId] = useState(mode.kind === 'edit' ? mode.menu.categoryId : mode.categoryId);
  const [isActive, setIsActive] = useState(initial?.isActive ?? true);
  const [menuId, setMenuId] = useState<string | null>(initial?.id ?? null);
  const [existingPhoto, setExistingPhoto] = useState(initial?.photo ?? null);
  const [pending, setPending] = useState<{ image: OptimizedImage; preview: string } | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<MessageKey | null>(null);
  const [serverCodes, setServerCodes] = useState<Record<string, string>>({});
  const [showErrors, setShowErrors] = useState(false);

  const nameProblem = name.trim() === '' ? 'required' : name.trim().length > MENU_NAME_MAX ? 'tooLong' : null;
  const descriptionProblem = description.length > MENU_DESCRIPTION_MAX ? 'tooLong' : null;
  const nameError = serverCodes.name ? fieldKey(serverCodes.name) : showErrors ? nameProblem : null;
  const descriptionError = serverCodes.description ? fieldKey(serverCodes.description) : showErrors ? descriptionProblem : null;

  async function choosePhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setMessage(null);
    if (!looksLikeImage(file)) {
      setMessage('notImage');
      return;
    }
    setPreparing(true);
    try {
      const image = await optimize(file);
      setPending((current) => {
        if (current) URL.revokeObjectURL(current.preview);
        return { image, preview: URL.createObjectURL(image.thumbnail) };
      });
    } catch (error) {
      setMessage(error instanceof ImageReadError ? 'unreadable' : error instanceof ImageTooLargeError ? 'tooLarge' : 'generic');
    }
    setPreparing(false);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // Double clic : le verrou est posé avant tout `await` et avant le prochain rendu.
    if (submitLock.current) return;
    if (nameProblem || descriptionProblem || categoryId === '') {
      setShowErrors(true);
      document.getElementById('menu-name')?.focus();
      return;
    }

    submitLock.current = true;
    setSubmitting(true);
    setMessage(null);
    setServerCodes({});
    try {
      const fields = { categoryId, name, description, isActive };
      const saved =
        menuId === null
          ? await createMenuAction({ restaurantId, ...fields })
          : await updateMenuAction({ restaurantId, menuId, ...fields });
      if (!saved.ok) {
        if (saved.error.code === 'VALIDATION') {
          const first: Record<string, string> = {};
          for (const [field, codes] of Object.entries(saved.error.fieldErrors ?? {})) if (codes[0]) first[field] = codes[0];
          setServerCodes(first);
        }
        setMessage(messageForFailure(saved.error));
        submitLock.current = false;
        setSubmitting(false);
        return;
      }
      const id = saved.data.menuId;
      setMenuId(id);

      // Photo : envoyée après l'enregistrement du menu ; un échec laisse le menu enregistré (nouvel essai = modification).
      if (pending) {
        const slot = await prepareMenuPhotoUploadAction({ restaurantId, menuId: id, format: pending.image.format });
        if (!slot.ok) throw new PhotoStepError(messageForFailure(slot.error));
        const sent =
          (await uploader(slot.data.main, pending.image.main)) && (await uploader(slot.data.thumbnail, pending.image.thumbnail));
        if (!sent) throw new PhotoStepError('uploadFailed');
        const registered = await registerMenuPhotoAction({ restaurantId, menuId: id, slot: slot.data.slot });
        if (!registered.ok) throw new PhotoStepError(messageForFailure(registered.error));
        URL.revokeObjectURL(pending.preview);
        setPending(null);
      } else if (existingPhoto === null && initial?.photo) {
        const removed = await removeMenuPhotoAction({ restaurantId, menuId: id });
        if (!removed.ok) throw new PhotoStepError(messageForFailure(removed.error));
      }
      // La navigation est en cours : le bouton reste inactif pour éviter un second envoi.
      router.push(`/dashboard/restaurants/${restaurantId}/menus`);
      return;
    } catch (error) {
      setMessage(error instanceof PhotoStepError ? error.key : 'generic');
    }
    submitLock.current = false;
    setSubmitting(false);
  }

  const shownPhoto = pending ? { url: pending.preview, alt: name } : existingPhoto;

  return (
    <form onSubmit={handleSubmit} method="post" noValidate className="flex flex-col gap-6">
      {message ? <Alert tone="error">{t(`errors.${message}`)}</Alert> : null}

      <Input
        id="menu-name"
        icon="cutlery"
        label={t('form.name.label')}
        placeholder={t('form.name.placeholder')}
        required
        value={name}
        onChange={(event) => {
          setName(event.target.value);
          setServerCodes((current) => without(current, 'name'));
        }}
        {...(nameError ? { error: t(`errors.${nameError}`) } : {})}
      />

      <fieldset className="flex flex-col gap-3">
        <legend className="text-base font-bold text-ink">{t('form.category.label')}</legend>
        <div className="grid grid-cols-2 gap-3">
          {categories.map((category) => {
            const full = category.count >= MAX_MENUS_PER_CATEGORY && category.id !== initial?.categoryId;
            const selected = categoryId === category.id;
            return (
              <label
                key={category.id}
                className={cn(
                  'flex min-h-24 cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 p-3 text-center text-base font-bold',
                  selected ? 'border-green-700 bg-green-50 text-green-900' : 'border-line bg-white text-ink',
                  full && 'cursor-not-allowed opacity-60',
                )}
              >
                <input
                  type="radio"
                  name="category"
                  value={category.id}
                  checked={selected}
                  disabled={full}
                  className="sr-only"
                  onChange={() => {
                    setCategoryId(category.id);
                    setServerCodes((current) => without(current, 'categoryId'));
                  }}
                />
                <Icon name={CATEGORY_ICONS[category.kind]} size="xl" className="text-green-700" />
                <span>{t(`categories.${category.kind}`)}</span>
                {full ? <span className="text-sm font-normal">{t('form.category.full')}</span> : null}
              </label>
            );
          })}
        </div>
        {serverCodes.categoryId === 'limit_reached' ? <Text className="font-bold text-error-text">{t('errors.limitReached')}</Text> : null}
      </fieldset>

      <Textarea
        id="menu-description"
        label={t('form.description.label')}
        hint={t('form.description.hint')}
        value={description}
        onChange={(event) => {
          setDescription(event.target.value);
          setServerCodes((current) => without(current, 'description'));
        }}
        {...(descriptionError ? { error: t(`errors.${descriptionError}`) } : {})}
      />

      <div className="flex flex-col gap-3">
        <Heading level={3} as="h2">{t('form.photo.label')}</Heading>
        {shownPhoto ? (
          <div className="w-40">
            <AppImage src={shownPhoto.url} alt={shownPhoto.alt === '' ? t('form.photo.label') : shownPhoto.alt} ratio="dish" sizes="160px" unoptimized />
          </div>
        ) : null}
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          hidden
          tabIndex={-1}
          aria-label={t('form.photo.choose')}
          onChange={(event) => void choosePhoto(event)}
        />
        <div className="flex flex-wrap gap-3">
          <Button
            variant="outline"
            icon="camera"
            disabled={!hydrated || preparing || submitting}
            loading={preparing}
            loadingLabel={t('form.photo.preparing')}
            onClick={() => fileInput.current?.click()}
          >
            {shownPhoto ? t('form.photo.change') : t('form.photo.choose')}
          </Button>
          {shownPhoto ? (
            <Button
              variant="outline"
              icon="trash"
              disabled={!hydrated || submitting}
              onClick={() => {
                if (pending) URL.revokeObjectURL(pending.preview);
                setPending(null);
                setExistingPhoto(null);
              }}
            >
              {t('form.photo.remove')}
            </Button>
          ) : null}
        </div>
      </div>

      <Button
        role="switch"
        aria-checked={isActive}
        aria-label={t('actionFor', { name: t('form.active.label'), action: isActive ? t('menu.visible') : t('menu.hidden') })}
        variant={isActive ? 'primary' : 'outline'}
        icon={isActive ? 'eye' : 'eyeOff'}
        disabled={!hydrated}
        onClick={() => setIsActive((value) => !value)}
      >
        {isActive ? t('menu.visible') : t('menu.hidden')}
      </Button>
      <Text tone="muted">{t('form.active.hint')}</Text>

      <Button type="submit" icon="check" disabled={!hydrated || preparing} loading={submitting} loadingLabel={t('form.saving')}>
        {t('form.save')}
      </Button>
    </form>
  );
}

/** Copie d'un objet sans une clé. */
function without(record: Record<string, string>, key: string): Record<string, string> {
  return Object.fromEntries(Object.entries(record).filter(([name]) => name !== key));
}

/** Échec de l'étape « photo » : le menu est déjà enregistré, seule la photo est à refaire. */
class PhotoStepError extends Error {
  constructor(readonly key: MessageKey) {
    super('Étape photo en échec');
    this.name = 'PhotoStepError';
  }
}
