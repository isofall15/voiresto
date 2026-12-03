import { getFormatter, getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Button, buttonClasses } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Heading } from '@/components/ui/Heading';
import { Icon } from '@/components/ui/Icon';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Text } from '@/components/ui/Text';
import { Link } from '@/i18n/navigation';
import { Pagination } from '../../components/Pagination';
import { queryOf } from '../../schemas/list-params';
import { searchUsersAction } from '../actions/search-users';
import { ASSIGNABLE_ROLES, type UserFilters } from '../schemas/user-filters';
import type { UserPage } from '../types/user';

type UserListProps = {
  filters: UserFilters;
  result: UserPage;
  /** Langue de la page, transmise avec les filtres. */
  locale: string;
};

/** Liste des comptes : filtres envoyés au serveur (formulaire sans JavaScript), 20 comptes par page, une carte par compte. */
export async function UserList({ filters, result, locale }: UserListProps) {
  const t = await getTranslations('admin.users');
  const names = await getTranslations('admin.roleNames');
  const format = await getFormatter();
  const { page, q, ...criteria } = filters;
  const query = queryOf(criteria, Boolean(q));

  return (
    <main className="py-8">
      <Container className="flex flex-col gap-6">
        <Heading level={1}>{t('title')}</Heading>

        {/* La clé reconstruit le formulaire quand les filtres appliqués changent (voir AuditList). */}
        <form
          key={JSON.stringify(filters)}
          action={searchUsersAction}
          aria-label={t('filtersLabel')}
          className="grid gap-4 md:grid-cols-2"
        >
          <input type="hidden" name="locale" value={locale} />
          <Input id="q" name="q" type="search" label={t('searchLabel')} defaultValue={filters.q ?? ''} maxLength={100} />
          <Select id="role" name="role" label={t('roleLabel')} defaultValue={filters.role ?? ''}>
            <option value="">{t('all')}</option>
            {ASSIGNABLE_ROLES.map((role) => (
              <option key={role} value={role}>
                {names(role)}
              </option>
            ))}
          </Select>
          <Select id="status" name="status" label={t('statusLabel')} defaultValue={filters.status ?? ''}>
            <option value="">{t('all')}</option>
            <option value="active">{t('active')}</option>
            <option value="suspended">{t('suspended')}</option>
          </Select>
          <Input id="from" name="from" type="date" label={t('fromLabel')} defaultValue={filters.from ?? ''} />
          <Input id="to" name="to" type="date" label={t('toLabel')} defaultValue={filters.to ?? ''} />
          <div className="flex flex-col justify-end gap-2">
            <Button type="submit" icon="search" fullWidth>
              {t('filter')}
            </Button>
            <Link href="/admin/users" className={buttonClasses({ variant: 'outline', fullWidth: true })}>
              <Icon name="close" />
              {t('reset')}
            </Link>
          </div>
        </form>

        <Text className="font-bold">{t('count', { count: result.total })}</Text>
        {result.users.length === 0 ? <Alert tone="info">{t('empty')}</Alert> : null}

        <ul aria-label={t('listLabel')} className="flex flex-col gap-3">
          {result.users.map((user) => (
            <li key={user.id}>
              <Card>
                <Link href={`/admin/users/${user.id}`} prefetch={false} className="flex flex-col gap-2 p-4 hover:bg-green-50">
                  <span className="text-lg font-bold break-words text-green-800 underline">{user.fullName}</span>
                  <span className="text-base break-all text-ink" dir="ltr">
                    {user.email}
                  </span>
                  <span className="flex flex-wrap gap-2">
                    <Badge tone={user.active ? 'success' : 'error'}>{user.active ? t('active') : t('suspended')}</Badge>
                    {user.roles.map((role) => (
                      <Badge key={role} tone="neutral" icon="user">
                        {names(role)}
                      </Badge>
                    ))}
                    {user.roles.length === 0 ? <Badge tone="neutral" icon="user">{t('noRole')}</Badge> : null}
                  </span>
                  <span className="text-sm text-ink-muted">
                    {t('registeredOn', {
                      date: format.dateTime(new Date(user.createdAt), { dateStyle: 'medium', timeZone: 'UTC' }),
                    })}
                  </span>
                </Link>
              </Card>
            </li>
          ))}
        </ul>

        <Pagination pathname="/admin/users" query={query} page={page} pageCount={result.pageCount} />
      </Container>
    </main>
  );
}
