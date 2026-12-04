import { getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { Badge } from '@/components/ui/Badge';
import { buttonClasses } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Heading } from '@/components/ui/Heading';
import { Icon } from '@/components/ui/Icon';
import { Text } from '@/components/ui/Text';
import { Link } from '@/i18n/navigation';
import type { AdminCountry } from '../queries/get-geography';

type CountryListProps = {
  countries: AdminCountry[];
  /** Vrai pour qui peut rattacher les localités saisies à la main (file de modération). */
  canAttachLocalities: boolean;
};

/** Tous les pays, ouverts ou fermés. */
export async function CountryList({ countries, canAttachLocalities }: CountryListProps) {
  const t = await getTranslations('admin.geography');

  return (
    <main className="py-8">
      <Container className="flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <Heading level={1}>{t('title')}</Heading>
          <Text>{t('intro')}</Text>
        </div>
        {canAttachLocalities ? (
          <Link
            href={{ pathname: '/admin/moderation', query: { kind: 'manual_locality' } }}
            className={buttonClasses({ variant: 'outline', fullWidth: true })}
          >
            <Icon name="location" />
            {t('manualLink')}
          </Link>
        ) : null}
        <ul aria-label={t('countriesLabel')} className="grid gap-3 md:grid-cols-2">
          {countries.map((country) => (
            <li key={country.id}>
              <Card>
                <Link
                  href={`/admin/geography/${country.id}`}
                  prefetch={false}
                  className="flex min-h-12 flex-wrap items-center justify-between gap-2 p-4 hover:bg-green-50"
                >
                  <span className="text-lg font-bold break-words text-green-800 underline">{country.name}</span>
                  <Badge tone={country.isActive ? 'success' : 'neutral'} icon={country.isActive ? 'eye' : 'eyeOff'}>
                    {country.isActive ? t('open') : t('closed')}
                  </Badge>
                </Link>
              </Card>
            </li>
          ))}
        </ul>
      </Container>
    </main>
  );
}
