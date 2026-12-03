'use client';

import { useTranslations } from 'next-intl';
import { ReasonedAction } from '../../components/ReasonedAction';
import { refundPaymentAction } from '../actions/refund-payment';

type RefundControlProps = {
  paymentId: string;
  /** Montant restant, déjà mis en forme par le serveur (le serveur le recalcule au remboursement). */
  amount: string;
  /** Faux quand il n'y a plus rien à rembourser : seul le résultat reste affiché. */
  available: boolean;
};

/** Remboursement du montant restant (« payments:refund ») : motif puis seconde confirmation. */
export function RefundControl({ paymentId, amount, available }: RefundControlProps) {
  const t = useTranslations('admin.payment');

  return (
    <ReasonedAction
      hidden={!available}
      label={t('refund')}
      icon="creditCard"
      variant="danger"
      title={t('refundTitle')}
      text={t('refundText', { amount })}
      doneMessage={t('refundDone')}
      double
      run={({ reason }) => refundPaymentAction({ paymentId, reason })}
    />
  );
}
