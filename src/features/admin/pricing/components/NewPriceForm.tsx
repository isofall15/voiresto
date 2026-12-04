'use client';

import { useId, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { Text } from '@/components/ui/Text';
import { SubmitFeedback } from '../../components/SubmitFeedback';
import { useAdminSubmit } from '../../components/use-admin-submit';
import { createPriceAction } from '../actions/create-price';
import { AMOUNT_MAX_LENGTH, type PlanCode } from '../schemas/pricing';
import { parseAmount } from '../services/amount';

type NewPriceFormProps = {
  planCode: PlanCode;
  currencies: { code: string; name: string; decimals: number }[];
};

/**
 * Nouveau prix d'un produit : devise, montant, puis confirmation. Le montant est contrôlé ici pour prévenir tôt, puis
 * relu et converti par le serveur.
 */
export function NewPriceForm({ planCode, currencies }: NewPriceFormProps) {
  const t = useTranslations('admin.pricing');
  const id = useId();
  const { state, submit } = useAdminSubmit();
  const [currencyCode, setCurrencyCode] = useState(currencies[0]?.code ?? '');
  const [amount, setAmount] = useState('');
  const [invalid, setInvalid] = useState(false);
  const [open, setOpen] = useState(false);
  const currency = currencies.find((entry) => entry.code === currencyCode);

  function ask(event: FormEvent) {
    event.preventDefault();
    if (!currency || parseAmount(amount, currency.decimals) === null) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setOpen(true);
  }

  async function confirm() {
    const succeeded = await submit(() => createPriceAction({ planCode, currencyCode, amount }));
    setOpen(false);
    if (succeeded) setAmount('');
  }

  return (
    <form onSubmit={ask} noValidate aria-label={t(`plans.${planCode}`)} className="flex flex-col gap-3">
      <Select
        id={`${id}-currency`}
        label={t('currencyLabel')}
        value={currencyCode}
        onChange={(event) => setCurrencyCode(event.target.value)}
      >
        {currencies.map((entry) => (
          <option key={entry.code} value={entry.code}>
            {[entry.code, entry.name].join(' · ')}
          </option>
        ))}
      </Select>
      <Input
        id={`${id}-amount`}
        inputMode="decimal"
        maxLength={AMOUNT_MAX_LENGTH}
        label={t('amountLabel')}
        hint={t('amountHint')}
        error={invalid ? t('amountError') : undefined}
        value={amount}
        onChange={(event) => setAmount(event.target.value)}
      />
      <SubmitFeedback state={state} doneMessage={t('saved')} />
      <Button type="submit" icon="check" fullWidth disabled={!state.hydrated}>
        {t('publish')}
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title={t('confirmTitle')} closeLabel={t('cancel')}>
        <div className="flex flex-col gap-4">
          <Text className="font-bold">{t('confirmPrice', { amount, currency: currencyCode, plan: t(`plans.${planCode}`) })}</Text>
          <Text>{t('confirmText')}</Text>
          <Button icon="check" fullWidth loading={state.pending} loadingLabel={t('confirm')} onClick={confirm}>
            {t('confirm')}
          </Button>
          <Button variant="outline" icon="close" fullWidth onClick={() => setOpen(false)}>
            {t('cancel')}
          </Button>
        </div>
      </Modal>
    </form>
  );
}
