import { getFormatter, getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { Alert } from '@/components/ui/Alert';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { buttonClasses } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Heading } from '@/components/ui/Heading';
import { Icon } from '@/components/ui/Icon';
import { Text } from '@/components/ui/Text';
import { Link } from '@/i18n/navigation';
import { Pagination } from '../../components/Pagination';
import type { AdminAdPage } from '../queries/get-ads';
import { displayStatus, periodDays, type AdDisplayStatus } from '../services/ad-rules';

const TONES: Record<AdDisplayStatus, BadgeTone> = {
  draft: 'neutral',
  scheduled: 'info',
  active: 'success',
  paused: 'warning',
  ended: 'neutral',
  expired: 'neutral',
};

/** Toutes les publicités, des plus récentes aux plus anciennes. */
export async function AdList({ result }: { result: AdminAdPage }) {
  const t = await getTranslations('admin.ads');
  const format = await getFormatter();
  const day = (value: string) =>
    format.dateTime(new Date(`${value}T00:00:00Z`), { dateStyle: 'medium', timeZone: 'UTC' });

  return (
    <main className="py-8">
      <Container className="flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <Heading level={1}>{t('title')}</Heading>
          <Text>{t('intro')}</Text>
        </div>
        <Link href="/admin/advertisements/new" className={buttonClasses({ variant: 'primary', fullWidth: true })}>
          <Icon name="plus" />
          {t('newAd')}
        </Link>
        <Text className="font-bold">{t('count', { count: result.total })}</Text>
        {result.ads.length === 0 ? <Alert tone="info">{t('empty')}</Alert> : null}
        <ul aria-label={t('listLabel')} className="flex flex-col gap-3">
          {result.ads.map((ad) => {
            const status = displayStatus(ad.status, ad.startsAt, ad.endsAt, result.readAt);
            const { startsOn, endsOn } = periodDays(ad.startsAt, ad.endsAt);
            return (
              <li key={ad.id}>
                <Card>
                  <Link
                    href={`/admin/advertisements/${ad.id}`}
                    prefetch={false}
                    className="flex flex-col gap-2 p-4 hover:bg-green-50"
                  >
                    <span className="text-lg font-bold break-words text-green-800 underline">{ad.title}</span>
                    <span className="break-words">{ad.advertiserName}</span>
                    <span className="flex flex-wrap gap-2">
                      <Badge tone={TONES[status]}>{t(`status.${status}`)}</Badge>
                      <Badge tone="neutral" icon="location">
                        {t(`placements.${ad.placement}`)}
                      </Badge>
                      {ad.imagePath ? null : <Badge tone="warning">{t('noImage')}</Badge>}
                    </span>
                    <span className="text-sm text-ink-muted">{t('period', { from: day(startsOn), to: day(endsOn) })}</span>
                  </Link>
                </Card>
              </li>
            );
          })}
        </ul>
        <Pagination pathname="/admin/advertisements" query={{}} page={result.page} pageCount={result.pageCount} />
      </Container>
    </main>
  );
}
