import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/Badge';
import { Heading } from '@/components/ui/Heading';
import { Icon } from '@/components/ui/Icon';
import { CATEGORY_ICONS } from '@/features/menus/components/category-icons';
import { endsNextDay } from '@/features/menus/services/times';
import { MEAL_SERVICES } from '@/features/menus/types/menu';
import type { PublicService } from '../types/public-pages';

type ServiceHoursProps = { services: readonly PublicService[] };

/**
 * Horaires de service des QUATRE catégories (petit déjeuner, déjeuner, goûter, dîner), toujours toutes les quatre, dans l'ordre de la
 * journée : un service que le restaurant ne propose pas (désactivé, donc absent des vues publiques) est dit « Non proposé » plutôt
 * que passé sous silence. Heures locales du restaurant, écrites « 11:00 – 15:00 » (de gauche à droite même en arabe), avec la
 * mention « jusqu'au lendemain » si le service passe minuit.
 */
export function ServiceHours({ services }: ServiceHoursProps) {
  const t = useTranslations('publicPages.restaurant.hours');
  const tMenus = useTranslations('menus');

  return (
    <section aria-labelledby="restaurant-hours" className="flex flex-col gap-3">
      <Heading level={2} id="restaurant-hours">
        {t('title')}
      </Heading>
      <ul className="flex flex-col divide-y divide-line rounded-xl border border-line bg-white">
        {MEAL_SERVICES.map((kind) => {
          const service = services.find((item) => item.kind === kind);
          const timed = service && service.startTime !== null && service.endTime !== null;
          return (
            <li key={kind} className="flex flex-wrap items-center gap-x-3 gap-y-1 p-4" data-service={kind}>
              <span
                aria-hidden="true"
                className="flex size-10 shrink-0 items-center justify-center rounded-full bg-green-50 text-green-700"
              >
                <Icon name={CATEGORY_ICONS[kind]} />
              </span>
              <span className="min-w-28 flex-1 text-base font-bold text-ink">{tMenus(`categories.${kind}`)}</span>
              {timed ? (
                <span className="flex flex-wrap items-center gap-2 text-base font-bold text-ink">
                  <Icon name="clock" className="text-green-700" />
                  <span className="sr-only">
                    {tMenus('section.hoursLabel', { start: service.startTime ?? '', end: service.endTime ?? '' })}
                  </span>
                  <span aria-hidden="true" dir="ltr">
                    {tMenus('section.hours', { start: service.startTime ?? '', end: service.endTime ?? '' })}
                  </span>
                  {endsNextDay(service.startTime, service.endTime) ? (
                    <Badge tone="info" icon="sunrise">
                      {tMenus('section.nextDay')}
                    </Badge>
                  ) : null}
                </span>
              ) : (
                <span className="text-base text-ink-muted">{service ? t('noHours') : t('notOffered')}</span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
