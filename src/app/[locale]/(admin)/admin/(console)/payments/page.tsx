import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { ExportButton } from '@/features/admin/components/ExportButton';
import { exportPaymentsAction } from '@/features/admin/payments/actions/export-payments';
import { PaymentList } from '@/features/admin/payments/components/PaymentList';
import { listAdminPayments } from '@/features/admin/payments/queries/list-payments';
import { parsePaymentFilters } from '@/features/admin/payments/schemas/payment-filters';
import { holds } from '@/features/admin/queries/held-permissions';
import { queryOf, type SearchParams } from '@/features/admin/schemas/list-params';
import { recallSearch } from '@/features/admin/services/search-memory';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';
import { requireAdminOrRedirect } from '@/lib/security/admin-page-guard';

type PaymentsPageProps = LocaleParams & { searchParams: Promise<SearchParams> };

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: 'admin.payments' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

// Paiements : permission « payments:read_all » ; référence cherchée hors de l'adresse, 20 par page.
export default async function PaymentsPage({ params, searchParams }: PaymentsPageProps) {
  const locale = await requireLocale(params);
  const context = await requireAdminOrRedirect(locale, 'payments:read_all');
  const query = await searchParams;
  const filters = parsePaymentFilters(query, await recallSearch('payments', query));
  const [result, canExport] = await Promise.all([
    listAdminPayments(context.supabase, filters),
    holds(context, 'exports:create'),
  ]);
  const { status, from, to, q } = filters;

  return (
    <PaymentList
      locale={locale}
      filters={filters}
      result={result}
      exportControl={
        canExport ? (
          <ExportButton
            run={exportPaymentsAction.bind(null, { locale, query: queryOf({ status, from, to }, Boolean(q)) })}
          />
        ) : undefined
      }
    />
  );
}
