import { useTranslations } from 'next-intl';
import { AppImage } from '@/components/ui/AppImage';
import { Badge } from '@/components/ui/Badge';
import { Card, CardBody } from '@/components/ui/Card';
import { Heading } from '@/components/ui/Heading';
import { Icon } from '@/components/ui/Icon';
import { RichDescription } from '@/components/ui/RichDescription';
import { contentLanguage, type Locale } from '@/i18n/config';
import { endsNextDay } from '../services/times';
import type { MealService, MenuPhotoView } from '../types/menu';
import { CATEGORY_ICONS } from './category-icons';
import { HourRange } from './HourRange';

/** Plat tel que la page publique l'affiche : jamais de statut ni de donnée de gestion. */
export type PublicMenu = {
  id: string;
  name: string;
  description: string | null;
  photo: MenuPhotoView | null;
};

export type MenuSectionProps = {
  category: { kind: MealService; startTime: string | null; endTime: string | null };
  menus: readonly PublicMenu[];
  /** Langue principale des textes du restaurateur : elle fixe le sens de lecture des plats. */
  contentLocale?: Locale | undefined;
};

/**
 * Service de repas de la page publique d'un restaurant (réutilisé par les pages publiques du prompt 17) : pictogramme et nom du
 * service, HORAIRES bien visibles (« 11:00 – 15:00 », avec « jusqu'au lendemain » et un pictogramme si le service passe minuit),
 * puis les plats en grille adaptée au téléphone (une colonne, deux dès la tablette, trois sur ordinateur). Chaque plat montre sa
 * photo carrée (composant `AppImage`), son nom et sa description mise en forme par `RichDescription` (aucun HTML interprété).
 *
 * Composant d'AFFICHAGE : il reçoit des données déjà filtrées par l'appelant (menus et services actifs seulement, restaurant
 * éligible) et rend `null` s'il n'y a aucun plat. Les textes viennent de l'espace de noms `menus` (`categories`, `section`).
 */
export function MenuSection({ category, menus, contentLocale }: MenuSectionProps) {
  const t = useTranslations('menus');
  if (menus.length === 0) return null;

  const hasHours = category.startTime !== null && category.endTime !== null;
  const nextDay = endsNextDay(category.startTime, category.endTime);
  const titleId = `menu-section-${category.kind}`;

  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-4" data-category={category.kind}>
      <div className="flex flex-wrap items-center gap-3">
        <span
          aria-hidden="true"
          className="flex size-14 shrink-0 items-center justify-center rounded-full bg-green-50 text-green-700"
        >
          <Icon name={CATEGORY_ICONS[category.kind]} size="xl" />
        </span>
        <div className="flex flex-col gap-1">
          <Heading level={2} id={titleId}>
            {t(`categories.${category.kind}`)}
          </Heading>
          {hasHours ? (
            <p className="flex flex-wrap items-center gap-2 text-base font-bold text-ink">
              <Icon name="clock" className="text-green-700" />
              <HourRange start={category.startTime ?? ''} end={category.endTime ?? ''} />
              {nextDay ? (
                <Badge tone="info" icon="sunrise">
                  {t('section.nextDay')}
                </Badge>
              ) : null}
            </p>
          ) : null}
        </div>
      </div>

      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {menus.map((menu) => (
          <li key={menu.id} className="flex">
            <Card as="article" className="flex w-full flex-col">
              {menu.photo ? (
                <AppImage
                  src={menu.photo.url}
                  alt={menu.photo.alt}
                  ratio="dish"
                  rounded="none"
                  sizes="400px"
                  unoptimized
                />
              ) : null}
              <CardBody>
                <div className="flex flex-col gap-3" {...contentLanguage(contentLocale)}>
                  <Heading level={3}>{menu.name}</Heading>
                  {menu.description ? <RichDescription text={menu.description} /> : null}
                </div>
              </CardBody>
            </Card>
          </li>
        ))}
      </ul>
    </section>
  );
}
