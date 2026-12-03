import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { holds } from '@/features/admin/queries/held-permissions';
import { RightsPanel } from '@/features/admin/roles/components/RightsPanel';
import { UserDetailView } from '@/features/admin/users/components/UserDetailView';
import { UserStatusSection } from '@/features/admin/users/components/UserStatusSection';
import { getUserDetail } from '@/features/admin/users/queries/get-user';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';
import { requireAdminOrRedirect } from '@/lib/security/admin-page-guard';

type UserPageProps = { params: Promise<{ locale: string; id: string }> };

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: 'admin.user' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

// Fiche d'un compte : permission « users:read » ; chaque commande n'apparaît qu'avec SA permission (et son action la revérifie).
export default async function UserPage({ params }: UserPageProps) {
  const locale = await requireLocale(params);
  const context = await requireAdminOrRedirect(locale, 'users:read');
  const { id } = await params;
  const [canSuspend, canManageRoles, canGrant] = await Promise.all([
    holds(context, 'users:suspend'),
    holds(context, 'roles:manage'),
    holds(context, 'permissions:grant'),
  ]);

  const user = await getUserDetail(context.supabase, id, { withPermissions: canGrant });
  if (!user) notFound();

  return (
    <UserDetailView
      user={user}
      statusControl={
        canSuspend ? <UserStatusSection user={user} viewer={context} /> : undefined
      }
      rights={
        canManageRoles ? <RightsPanel supabase={context.supabase} user={user} canGrant={canGrant} /> : undefined
      }
    />
  );
}
