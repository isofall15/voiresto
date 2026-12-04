import { useLocale, useTranslations } from 'next-intl';
import { getDirection, type Locale } from '@/i18n/config';
import { formatHourRange } from '@/i18n/formats';

type HourRangeProps = {
  start: string;
  end: string;
  /** Ajoute la phrase lue par les lecteurs d'écran (« Horaires du service : de … à … »). */
  withLabel?: boolean;
};

/**
 * Plage horaire d'un service (« 11:00 – 15:00 »), écrite selon l'usage de la langue et dans son sens de
 * lecture. Les textes viennent de l'espace de noms `menus.section`.
 */
export function HourRange({ start, end, withLabel = true }: HourRangeProps) {
  const locale = useLocale() as Locale;
  const t = useTranslations('menus.section');
  const hours = formatHourRange(start, end, locale);

  return (
    <>
      {withLabel ? <span className="sr-only">{t('hoursLabel', hours)}</span> : null}
      <span dir={getDirection(locale)} {...(withLabel ? { 'aria-hidden': true } : {})}>
        {t('hours', hours)}
      </span>
    </>
  );
}
