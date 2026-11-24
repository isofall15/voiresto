import { useTranslations } from 'next-intl';
import { AppImage } from '@/components/ui/AppImage';
import { Icon } from '@/components/ui/Icon';
import type { PublicPhoto } from '../types/public-pages';

type RestaurantGalleryProps = {
  name: string;
  photos: readonly PublicPhoto[];
};

/**
 * Galerie LÉGÈRE d'un restaurant, sans JavaScript : la photo principale en grand (1 200 px au plus, la seule image chargée tout de
 * suite : c'est elle qui s'affiche d'abord), puis une bande de vignettes carrées de 400 px (chargées à la demande, défilement tactile).
 * Chaque vignette est un lien vers la photo en grand, ouverte dans un nouvel onglet (`rel="noopener noreferrer"`).
 *
 * Le texte alternatif est écrit ici (« Photo 2 de <nom> »), pas lu dans la base : celui de la base est le nom du restaurant, identique
 * pour toutes les photos. Une photo dont l'adresse n'a pas pu être signée est ignorée. Sans photo : un cadre neutre avec un pictogramme.
 */
export function RestaurantGallery({ name, photos }: RestaurantGalleryProps) {
  const t = useTranslations('publicPages.restaurant.gallery');

  // La photo principale d'abord, puis l'ordre choisi par le restaurateur.
  const ordered = [...photos]
    .filter((photo) => photo.fullUrl !== null || photo.thumbnailUrl !== null)
    .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.position - b.position);
  const [hero, ...others] = ordered;

  if (!hero) {
    return (
      <div
        className="flex aspect-4/3 w-full items-center justify-center rounded-lg bg-surface text-green-700"
        role="img"
        aria-label={t('none')}
      >
        <Icon name="restaurant" size="xl" className="size-16" />
      </div>
    );
  }

  return (
    <section aria-label={t('label')} className="flex flex-col gap-3">
      <AppImage
        src={hero.fullUrl ?? hero.thumbnailUrl ?? ''}
        alt={t('photoAlt', { name, index: 1 })}
        ratio="card"
        sizes="(min-width: 1024px) 640px, 100vw"
        priority
        unoptimized
      />
      {others.length > 0 ? (
        <ul className="flex snap-x gap-2 overflow-x-auto pb-1" aria-label={t('moreLabel')}>
          {others.map((photo, index) => (
            <li key={photo.id} className="w-24 shrink-0 snap-start">
              <a
                href={photo.fullUrl ?? photo.thumbnailUrl ?? ''}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={t('open', { index: index + 2 })}
                className="block rounded-lg"
              >
                <AppImage
                  src={photo.thumbnailUrl ?? photo.fullUrl ?? ''}
                  alt={t('photoAlt', { name, index: index + 2 })}
                  ratio="dish"
                  sizes="96px"
                  unoptimized
                />
              </a>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
