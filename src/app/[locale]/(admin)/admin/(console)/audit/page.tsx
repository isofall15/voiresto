import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { AuditList } from '@/features/admin/audit/components/AuditList';
import { listAudit } from '@/features/admin/audit/queries/list-audit';
import { parseAuditFilters } from '@/features/admin/audit/schemas/audit-filters';
import { holds } from '@/features/admin/queries/held-permissions';
import { recallSearch } from '@/features/admin/services/search-memory';
import type { SearchParams } from '@/features/admin/schemas/list-params';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';
import { requireAdminOrRedirect } from '@/lib/security/admin-page-guard';

type AuditPageProps = LocaleParams & { searchParams: Promise<SearchParams> };

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: 'admin.audit' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

// Journal d'audit : permission « audit:read », lecture seule.
export default async function AuditPage({ params, searchParams }: AuditPageProps) {
  const locale = await requireLocale(params);
  const context = await requireAdminOrRedirect(locale, 'audit:read');
  const query = await searchParams;
  const filters = parseAuditFilters(query, await recallSearch('audit', query));
  const result = await listAudit(context.supabase, filters, {
    withNames: await holds(context, 'users:read'),
  });

  return <AuditList filters={filters} result={result} locale={locale} />;
}
