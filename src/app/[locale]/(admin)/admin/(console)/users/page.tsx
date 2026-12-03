import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { UserList } from '@/features/admin/users/components/UserList';
import { listUsers } from '@/features/admin/users/queries/list-users';
import { parseUserFilters } from '@/features/admin/users/schemas/user-filters';
import { recallSearch } from '@/features/admin/services/search-memory';
import type { SearchParams } from '@/features/admin/schemas/list-params';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';
import { requireAdminOrRedirect } from '@/lib/security/admin-page-guard';

type UsersPageProps = LocaleParams & { searchParams: Promise<SearchParams> };

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: 'admin.users' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

// Comptes : permission « users:read » ; filtres validés, texte cherché hors de l'adresse, jamais plus de 20 comptes par page.
export default async function UsersPage({ params, searchParams }: UsersPageProps) {
  const locale = await requireLocale(params);
  const context = await requireAdminOrRedirect(locale, 'users:read');
  const query = await searchParams;
  const filters = parseUserFilters(query, await recallSearch('users', query));
  const result = await listUsers(context.supabase, filters);

  return <UserList filters={filters} result={result} locale={locale} />;
}
