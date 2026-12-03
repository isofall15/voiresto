import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { PaymentDetailView } from '@/features/admin/payments/components/PaymentDetailView';
import { RefundControl } from '@/features/admin/payments/components/RefundControl';
import { getAdminPayment } from '@/features/admin/payments/queries/list-payments';
import { refundState } from '@/features/admin/payments/services/refund-state';
import { holds } from '@/features/admin/queries/held-permissions';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';
import { requireAdminOrRedirect } from '@/lib/security/admin-page-guard';
import { Alert } from '@/components/ui/Alert';
import { formatMinorAmount } from '@/lib/payments/pricing';
import { getRegistry } from '@/lib/payments/registry';

type PaymentPageProps = { params: Promise<{ locale: string; id: string }> };

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: 'admin.payment' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

// Détail d'un paiement : « payments:read_all » ; le remboursement exige « payments:refund » et un prestataire qui le permet.
export default async function PaymentPage({ params }: PaymentPageProps) {
  const locale = await requireLocale(params);
  const context = await requireAdminOrRedirect(locale, 'payments:read_all');
  const { id } = await params;
  const [payment, canRefund, canReadRestaurants] = await Promise.all([
    getAdminPayment(context.supabase, id),
    holds(context, 'payments:refund'),
    holds(context, 'restaurants:read_all'),
  ]);
  if (!payment) notFound();

  const outcomes = await getTranslations('admin.outcome');
  const { available, remainingMinor, pending } = refundState(payment);
  const supported = Boolean((await getRegistry()).get(payment.provider_code)?.refund);

  return (
    <PaymentDetailView
      locale={locale}
      payment={payment}
      canReadRestaurants={canReadRestaurants}
      refundControl={
        !canRefund ? undefined : !supported && available ? (
          <Alert tone="info">{outcomes('refund_unsupported')}</Alert>
        ) : (
          <div className="flex flex-col gap-3">
            {pending ? <Alert tone="info">{outcomes('refund_in_progress')}</Alert> : null}
            <RefundControl
              paymentId={payment.id}
              available={available && supported}
              amount={formatMinorAmount(
                remainingMinor,
                payment.currency_code,
                payment.currencies?.decimals ?? 0,
                locale,
              )}
            />
          </div>
        )
      }
    />
  );
}
