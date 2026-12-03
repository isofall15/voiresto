import { getFormatter, getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { Alert } from '@/components/ui/Alert';
import { AppImage } from '@/components/ui/AppImage';
import { Card, CardBody } from '@/components/ui/Card';
import { Heading } from '@/components/ui/Heading';
import { Text } from '@/components/ui/Text';
import type { GeoCountry } from '@/features/geography/types/geography';
import type { Locale } from '@/i18n/config';
import { Link } from '@/i18n/navigation';
import { cn } from '@/lib/utils/cn';
import { Pagination } from '../../components/Pagination';
import type { QueuePage } from '../queries/list-queue';
import type { QueueFilters } from '../schemas/queue';
import { REVIEW_KINDS } from '../schemas/review';
import { AttachLocality } from './AttachLocality';
import { ReviewControls } from './ReviewControls';

type ModerationQueueProps = {
  locale: Locale;
  filters: QueueFilters;
  result: QueuePage;
  countries: readonly GeoCountry[];
  canReadRestaurants: boolean;
  canSuspend: boolean;
};

/** File de modération : un onglet par type d'information, une carte par élément avec ses commandes. */
export async function ModerationQueue({
  locale,
  filters,
  result,
  countries,
  canReadRestaurants,
  canSuspend,
}: ModerationQueueProps) {
  const t = await getTranslations('admin.moderation');
  const format = await getFormatter();
  const { kind, page } = filters;

  return (
    <main className="py-8">
      <Container className="flex max-w-2xl flex-col gap-6">
        <Heading level={1}>{t('title')}</Heading>

        <nav aria-label={t('tabsLabel')}>
          <ul className="grid grid-cols-2 gap-2 md:grid-cols-4">
            {REVIEW_KINDS.map((tab) => (
              <li key={tab}>
                <Link
                  href={{ pathname: '/admin/moderation', query: { kind: tab } }}
                  aria-current={tab === kind ? 'page' : undefined}
                  className={cn(
                    'flex min-h-12 items-center justify-center rounded-lg border border-line px-3 text-base font-bold text-green-800 hover:bg-green-50',
                    tab === kind && 'bg-green-100 underline',
                  )}
                >
                  {t(`tabs.${tab}`)}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        {result.items.length === 0 ? (
          <Alert tone="info">{t('count', { count: 0 })}</Alert>
        ) : (
          <Text className="font-bold">{t('count', { count: result.total })}</Text>
        )}

        <ul aria-label={t('listLabel')} className="flex flex-col gap-3">
          {result.items.map((item) => {
            const country = countries.find((candidate) => candidate.id === item.countryId);
            return (
              <li key={`${kind}-${item.id}`}>
                <Card>
                  <CardBody>
                    <Heading level={2}>{item.restaurantName}</Heading>
                    <p className="text-sm text-ink-muted">
                      {t('addedOn', {
                        date: format.dateTime(new Date(item.addedAt), { dateStyle: 'medium', timeZone: 'UTC' }),
                      })}
                    </p>
                    {item.photo ? (
                      <AppImage src={item.photo.url} alt={item.photo.alt} ratio="card" sizes="100vw" unoptimized />
                    ) : null}
                    {item.text ? (
                      <p className="text-base break-words whitespace-pre-line text-ink">
                        {kind === 'manual_locality' ? t('manualText', { value: item.text }) : item.text}
                      </p>
                    ) : null}
                    {canReadRestaurants ? (
                      <Link
                        href={`/admin/restaurants/${item.restaurantId}`}
                        prefetch={false}
                        className="inline-flex min-h-12 items-center font-bold text-green-700 underline"
                      >
                        {t('open')}
                      </Link>
                    ) : null}
                    <ReviewControls kind={kind} id={item.id} canReject={kind !== 'restaurant' || canSuspend} />
                    {kind === 'manual_locality' && country ? (
                      <AttachLocality restaurantId={item.id} locale={locale} country={country} />
                    ) : null}
                  </CardBody>
                </Card>
              </li>
            );
          })}
        </ul>

        <Pagination pathname="/admin/moderation" query={{ kind }} page={page} pageCount={result.pageCount} />
      </Container>
    </main>
  );
}
