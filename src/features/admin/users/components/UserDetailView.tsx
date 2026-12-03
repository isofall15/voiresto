import type { ReactNode } from 'react';
import { getFormatter, getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { Badge } from '@/components/ui/Badge';
import { Card, CardBody } from '@/components/ui/Card';
import { Heading } from '@/components/ui/Heading';
import { Icon } from '@/components/ui/Icon';
import { Link } from '@/i18n/navigation';
import { permissionKey } from '../../services/permission-key';
import type { UserDetail } from '../types/user';

type UserDetailViewProps = {
  user: UserDetail;
  /** Commande de suspension ou de réactivation, ou son explication ; absente sans la permission. */
  statusControl?: ReactNode;
  /** Rôles et permissions ; absent pour qui n'est pas superadministrateur. */
  rights?: ReactNode;
};

/** Fiche d'un compte : identité, état et droits ; les commandes sont fournies par la page selon les permissions. */
export async function UserDetailView({ user, statusControl, rights }: UserDetailViewProps) {
  const t = await getTranslations('admin.user');
  const users = await getTranslations('admin.users');
  const names = await getTranslations('admin.roleNames');
  const permissionNames = await getTranslations('admin.permissionNames');
  const format = await getFormatter();

  const rows: [string, ReactNode][] = [
    [t('name'), user.fullName],
    [t('email'), <span key="email" dir="ltr" className="break-all">{user.email}</span>],
    [t('phone'), user.phone ? <span key="phone" dir="ltr">{user.phone}</span> : t('none')],
    [t('language'), user.locale.toUpperCase()],
    [t('registered'), format.dateTime(new Date(user.createdAt), { dateStyle: 'long', timeStyle: 'short', timeZone: 'UTC' })],
    [
      t('status'),
      <Badge key="status" tone={user.active ? 'success' : 'error'}>
        {user.active ? users('active') : users('suspended')}
      </Badge>,
    ],
    [t('roles'), user.roles.length > 0 ? user.roles.map((role) => names(role)).join(', ') : t('none')],
  ];
  if (user.permissions && user.roles.includes('admin')) {
    rows.push([
      t('permissions'),
      user.permissions.length > 0
        ? user.permissions.map((code) => permissionNames(permissionKey(code))).join(', ')
        : t('none'),
    ]);
  }

  return (
    <main className="py-8">
      <Container className="flex max-w-2xl flex-col gap-6">
        <Link href="/admin/users" className="inline-flex min-h-12 items-center gap-2 font-bold text-green-700 underline">
          <Icon name="arrowBack" />
          {t('back')}
        </Link>
        <Heading level={1}>{t('title')}</Heading>
        <Card>
          <CardBody>
            <dl className="flex flex-col gap-3">
              {rows.map(([label, value]) => (
                <div key={label} className="flex flex-col gap-1">
                  <dt className="text-sm font-bold text-ink-muted">{label}</dt>
                  <dd className="text-base break-words text-ink">{value}</dd>
                </div>
              ))}
            </dl>
          </CardBody>
        </Card>
        {statusControl}
        {rights}
      </Container>
    </main>
  );
}
