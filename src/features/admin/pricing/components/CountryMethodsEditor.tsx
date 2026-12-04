'use client';

import { useId } from 'react';
import { useTranslations } from 'next-intl';
import { Checkbox } from '@/components/ui/Checkbox';
import { PAYMENT_METHODS, type PaymentMethod } from '@/lib/payments/methods';
import { SubmitFeedback } from '../../components/SubmitFeedback';
import { useAdminSubmit } from '../../components/use-admin-submit';
import { setPaymentMethodAction } from '../actions/set-payment-method';

type CountryMethodsEditorProps = {
  countryId: string;
  countryName: string;
  active: PaymentMethod[];
};

/** Moyens de paiement proposés dans un pays : une case par moyen, enregistrée dès qu'elle change. */
export function CountryMethodsEditor({ countryId, countryName, active }: CountryMethodsEditorProps) {
  const t = useTranslations('admin.pricing');
  const methods = useTranslations('subscriptions.methods');
  const id = useId();
  const { state, submit } = useAdminSubmit();

  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="sr-only">{t('methodsFor', { country: countryName })}</legend>
      {PAYMENT_METHODS.map((method) => (
        <Checkbox
          key={method}
          id={`${id}-${method}`}
          label={methods(method)}
          checked={active.includes(method)}
          disabled={!state.hydrated || state.pending}
          onChange={(event) => {
            const checked = event.target.checked;
            void submit(() => setPaymentMethodAction({ countryId, method, active: checked }));
          }}
        />
      ))}
      <SubmitFeedback state={state} doneMessage={t('methodSaved')} />
    </fieldset>
  );
}
