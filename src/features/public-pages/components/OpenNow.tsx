import { NextIntlClientProvider } from 'next-intl';
import { getMessages } from 'next-intl/server';
import type { Locale } from '@/i18n/config';
import type { PublicService } from '../types/public-pages';
import { OpenNowIndicator } from './OpenNowIndicator';

type OpenNowProps = {
  locale: Locale;
  timezone: string;
  services: readonly PublicService[];
};

/**
 * Enveloppe SERVEUR de l'îlot « ouvert maintenant » : seuls les quelques textes dont il a besoin (l'état et les noms des services)
 * partent vers le navigateur, avec les horaires utiles (jamais un nom de plat ni une description). L'îlot lui-même est le seul code
 * client de la page d'un restaurant.
 */
export async function OpenNow({ locale, timezone, services }: OpenNowProps) {
  const { publicPages, menus } = await getMessages();

  return (
    <NextIntlClientProvider
      locale={locale}
      messages={{ publicPages: { openNow: publicPages.openNow }, menus: { categories: menus.categories } }}
    >
      <OpenNowIndicator
        timezone={timezone}
        services={services.map(({ kind, startTime, endTime }) => ({ kind, startTime, endTime }))}
      />
    </NextIntlClientProvider>
  );
}
