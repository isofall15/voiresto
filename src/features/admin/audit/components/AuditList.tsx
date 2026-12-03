import { getFormatter, getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { Alert } from '@/components/ui/Alert';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { Button, buttonClasses } from '@/components/ui/Button';
import { Card, CardBody } from '@/components/ui/Card';
import { Heading } from '@/components/ui/Heading';
import { Icon } from '@/components/ui/Icon';
import { Input } from '@/components/ui/Input';
import { Text } from '@/components/ui/Text';
import { Link } from '@/i18n/navigation';
import { Pagination } from '../../components/Pagination';
import { queryOf } from '../../schemas/list-params';
import { searchAuditAction } from '../actions/search-audit';
import type { AuditEntryView, AuditPage } from '../queries/list-audit';
import type { AuditFilters } from '../schemas/audit-filters';

type AuditListProps = {
  filters: AuditFilters;
  result: AuditPage;
  /** Langue de la page, transmise avec les filtres. */
  locale: string;
};

const tones: Record<AuditEntryView['outcome'], BadgeTone> = {
  success: 'success',
  denied: 'warning',
  error: 'error',
};

/** Journal d'audit en lecture seule : filtres par auteur, action et dates, 20 entrées par page. */
export async function AuditList({ filters, result, locale }: AuditListProps) {
  const t = await getTranslations('admin.audit');
  const format = await getFormatter();
  const { page, actor, ...criteria } = filters;

  function author(entry: AuditEntryView): string {
    if (!entry.actorId) return t('system');
    return entry.actorName ?? t('account', { id: entry.actorId });
  }

  return (
    <main className="py-8">
      <Container className="flex flex-col gap-6">
        <Heading level={1}>{t('title')}</Heading>

        {/* La clé reconstruit le formulaire quand les filtres appliqués changent : sans elle, la navigation sans rechargement
            gardait l'ancienne saisie dans les champs, au-dessus d'une liste non filtrée. */}
        <form
          key={JSON.stringify(filters)}
          action={searchAuditAction}
          aria-label={t('filtersLabel')}
          className="grid gap-4 md:grid-cols-2"
        >
          <input type="hidden" name="locale" value={locale} />
          <Input id="actor" name="actor" label={t('actorLabel')} defaultValue={filters.actor ?? ''} maxLength={254} />
          <Input id="action" name="action" label={t('actionLabel')} defaultValue={filters.action ?? ''} maxLength={100} />
          <Input id="from" name="from" type="date" label={t('fromLabel')} hint={t('dateHint')} defaultValue={filters.from ?? ''} />
          <Input id="to" name="to" type="date" label={t('toLabel')} hint={t('dateHint')} defaultValue={filters.to ?? ''} />
          <Button type="submit" icon="search" fullWidth>
            {t('filter')}
          </Button>
          <Link href="/admin/audit" className={buttonClasses({ variant: 'outline', fullWidth: true })}>
            <Icon name="close" />
            {t('reset')}
          </Link>
        </form>

        <Text className="font-bold">{t('count', { count: result.total })}</Text>
        {result.entries.length === 0 ? <Alert tone="info">{t('empty')}</Alert> : null}

        <ol aria-label={t('listLabel')} className="flex flex-col gap-3">
          {result.entries.map((entry) => (
            <li key={entry.id}>
              <Card as="article">
                <CardBody>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Heading level={3} as="h2" className="break-all">
                      <span dir="ltr">{entry.action}</span>
                    </Heading>
                    <Badge tone={tones[entry.outcome]}>{t(`outcomes.${entry.outcome}`)}</Badge>
                  </div>
                  <time dateTime={entry.occurredAt} className="text-sm text-ink-muted">
                    {format.dateTime(new Date(entry.occurredAt), { dateStyle: 'medium', timeStyle: 'medium', timeZone: 'UTC' })}
                  </time>
                  <dl className="flex flex-col gap-2 text-base">
                    <div>
                      <dt className="text-sm font-bold text-ink-muted">{t('author')}</dt>
                      <dd className="break-all text-ink">{author(entry)}</dd>
                    </div>
                    <div>
                      <dt className="text-sm font-bold text-ink-muted">{t('resource')}</dt>
                      <dd className="break-all text-ink" dir="ltr">
                        {entry.resourceType}
                        {entry.resourceId ? ` ${entry.resourceId}` : ''}
                      </dd>
                    </div>
                  </dl>
                  {entry.before || entry.after ? (
                    <details>
                      <summary className="min-h-12 cursor-pointer py-3 font-bold text-green-700 underline">
                        {t('details')}
                      </summary>
                      <dl className="flex flex-col gap-2">
                        {entry.before ? (
                          <div>
                            <dt className="text-sm font-bold text-ink-muted">{t('before')}</dt>
                            <dd className="break-all rounded-lg bg-surface p-2 text-sm text-ink" dir="ltr">
                              {entry.before}
                            </dd>
                          </div>
                        ) : null}
                        {entry.after ? (
                          <div>
                            <dt className="text-sm font-bold text-ink-muted">{t('after')}</dt>
                            <dd className="break-all rounded-lg bg-surface p-2 text-sm text-ink" dir="ltr">
                              {entry.after}
                            </dd>
                          </div>
                        ) : null}
                      </dl>
                    </details>
                  ) : null}
                </CardBody>
              </Card>
            </li>
          ))}
        </ol>

        <Pagination pathname="/admin/audit" query={queryOf(criteria, Boolean(actor))} page={page} pageCount={result.pageCount} />
      </Container>
    </main>
  );
}
