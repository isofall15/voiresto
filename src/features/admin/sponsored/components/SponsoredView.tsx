import { getFormatter, getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { Alert } from '@/components/ui/Alert';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardBody } from '@/components/ui/Card';
import { Heading } from '@/components/ui/Heading';
import { Input } from '@/components/ui/Input';
import { Text } from '@/components/ui/Text';
import { SEARCH_NAME_MAX_LENGTH, SEARCH_NAME_MIN_LENGTH } from '@/features/search/types/search';
import type { Locale } from '@/i18n/config';
import { getPathname } from '@/i18n/navigation';
import { Pagination } from '../../components/Pagination';
import type { SponsorshipCandidate } from '../queries/find-candidates';
import type { AdminSponsorshipPage } from '../queries/list-sponsorships';
import { canBeEnded, type SponsorshipState } from '../services/sponsorship-state';
import { EndSponsorship, GrantSponsorship } from './SponsorshipControls';

const TONES: Record<SponsorshipState, BadgeTone> = {
  pending: 'warning',
  scheduled: 'info',
  running: 'success',
  ended: 'neutral',
  canceled: 'neutral',
};

type SponsoredViewProps = {
  locale: Locale;
  result: AdminSponsorshipPage;
  /** Texte tapé dans la recherche d'un restaurant (nom public : il peut figurer dans l'adresse). */
  typed: string;
  /** Restaurants trouvés ; nul tant qu'aucun nom assez long n'a été cherché. */
  candidates: SponsorshipCandidate[] | null;
};

/** Mises en avant : offrir un mois à un restaurant, puis la liste (en cours et à venir d'abord). */
export async function SponsoredView({ locale, result, typed, candidates }: SponsoredViewProps) {
  const t = await getTranslations('admin.sponsored');
  const format = await getFormatter();
  const day = (value: string) => format.dateTime(new Date(value), { dateStyle: 'medium', timeZone: 'UTC' });

  return (
    <main className="py-8">
      <Container className="flex flex-col gap-8">
        <div className="flex flex-col gap-2">
          <Heading level={1}>{t('title')}</Heading>
          <Text>{t('intro')}</Text>
        </div>

        <section aria-labelledby="grant-title" className="flex flex-col gap-4">
          <Heading level={2} id="grant-title">
            {t('offerTitle')}
          </Heading>
          <form
            key={typed}
            method="get"
            action={getPathname({ href: '/admin/sponsored', locale })}
            role="search"
            className="flex flex-col gap-3"
          >
            <Input
              id="candidate-name"
              name="q"
              type="search"
              label={t('searchLabel')}
              hint={t('searchHint', { min: SEARCH_NAME_MIN_LENGTH })}
              maxLength={SEARCH_NAME_MAX_LENGTH}
              defaultValue={typed}
            />
            <Button type="submit" variant="outline" icon="search" fullWidth>
              {t('search')}
            </Button>
          </form>
          {candidates === null ? null : candidates.length === 0 ? (
            <Alert tone="info">{t('noCandidate')}</Alert>
          ) : (
            <ul aria-label={t('candidatesLabel')} className="flex flex-col gap-3">
              {candidates.map((candidate) => (
                <li key={candidate.id}>
                  <Card>
                    <CardBody>
                      <p className="text-lg font-bold break-words">{candidate.name}</p>
                      <Text className="text-sm break-all">{candidate.slug}</Text>
                      <GrantSponsorship restaurantId={candidate.id} name={candidate.name} />
                    </CardBody>
                  </Card>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="sponsorships-title" className="flex flex-col gap-4">
          <Heading level={2} id="sponsorships-title">
            {t('listTitle')}
          </Heading>
          <Text className="font-bold">{t('count', { count: result.total })}</Text>
          {result.sponsorships.length === 0 ? <Alert tone="info">{t('empty')}</Alert> : null}
          <ul aria-label={t('listLabel')} className="flex flex-col gap-3">
            {result.sponsorships.map((item) => (
              <li key={item.id}>
                <Card>
                  <CardBody>
                    <p className="text-lg font-bold break-words">{item.restaurantName}</p>
                    <p className="flex flex-wrap gap-2">
                      <Badge tone={TONES[item.state]}>{t(`state.${item.state}`)}</Badge>
                      <Badge tone="neutral" icon={item.offered ? 'check' : 'creditCard'}>
                        {item.offered ? t('offered') : t('paid')}
                      </Badge>
                    </p>
                    <Text className="text-sm">
                      {t('period', { from: day(item.startsAt), to: day(item.endsAt) })}
                    </Text>
                    <EndSponsorship
                      sponsorshipId={item.id}
                      name={item.restaurantName}
                      endable={canBeEnded(item.state)}
                    />
                  </CardBody>
                </Card>
              </li>
            ))}
          </ul>
          <Pagination pathname="/admin/sponsored" query={{}} page={result.page} pageCount={result.pageCount} />
        </section>
      </Container>
    </main>
  );
}
