'use client';

import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import { FormFeedbackAlert } from '@/features/auth/components/FormFeedbackAlert';
import { feedbackFor, type FormFeedback } from '@/features/auth/services/action-feedback';
import type { Locale } from '@/i18n/config';
import { useRouter } from '@/i18n/navigation';
import type { PaymentMethod } from '@/lib/payments/methods';
import { useIsHydrated } from '@/lib/utils/use-is-hydrated';
import { startPaymentAction } from '../actions/start-payment';
import type { StartPaymentResult } from '../types/subscription';

type PayPanelProps = {
  restaurantId: string;
  locale: Locale;
  /** « Payer » (premier paiement) ou « Renouveler ». */
  action: 'pay' | 'renew';
  /** Moyens utilisables (déjà filtrés par le serveur : actifs dans le pays ET encaissés par un prestataire activé). */
  methods: PaymentMethod[];
  /** Prix d'un mois, déjà formaté par le serveur (lu dans `pricing_plans`) : le navigateur ne le calcule ni ne l'envoie. */
  priceLabel: string;
  /** Vrai si le prestataire reçoit le nom et l'e-mail du restaurateur : il en est informé AVANT de choisir comment payer. */
  sharesIdentity?: boolean;
};

/**
 * Bouton « Payer » ou « Renouveler », puis le choix du moyen de paiement : de GROS boutons avec pictogramme, un seul geste pour
 * payer. Le navigateur n'envoie QUE le restaurant, le moyen et la langue : le montant est calculé par le serveur. Le paiement
 * n'est jamais confirmé ici : l'action renvoie l'adresse du prestataire, où l'on va ; la confirmation arrive par le webhook.
 */
export function PayPanel({
  restaurantId,
  locale,
  action,
  methods,
  priceLabel,
  sharesIdentity = false,
}: PayPanelProps) {
  const t = useTranslations('subscriptions');
  const router = useRouter();
  const hydrated = useIsHydrated();
  const [open, setOpen] = useState(false);
  const [busyMethod, setBusyMethod] = useState<PaymentMethod | null>(null);
  const [reason, setReason] = useState<
    Extract<StartPaymentResult, { outcome: 'unavailable' }>['reason'] | null
  >(null);
  const [feedback, setFeedback] = useState<FormFeedback | null>(null);
  const lock = useRef(false);

  async function start(method: PaymentMethod) {
    if (lock.current) return;
    lock.current = true;
    setBusyMethod(method);
    setReason(null);
    setFeedback(null);
    try {
      const result = await startPaymentAction({ restaurantId, method, locale });
      if (!result.ok) {
        setFeedback(feedbackFor(result.error));
      } else if (result.data.outcome === 'redirect') {
        // On quitte le site pour la page du prestataire : le bouton reste occupé jusqu'au changement de page.
        window.location.assign(result.data.redirectUrl);
        return;
      } else if (result.data.outcome === 'in_progress') {
        router.push(`/dashboard/subscriptions/return?ref=${result.data.reference}`);
        return;
      } else {
        setReason(result.data.reason);
      }
    } catch {
      setFeedback({ kind: 'offline' });
    }
    lock.current = false;
    setBusyMethod(null);
  }

  return (
    <div className="flex flex-col gap-3">
      <Button
        icon="creditCard"
        fullWidth
        aria-expanded={open}
        disabled={!hydrated}
        onClick={() => setOpen((value) => !value)}
      >
        {t(action === 'pay' ? 'pay' : 'renew')}
      </Button>
      {open ? (
        <div role="group" aria-label={t('choose')} className="flex flex-col gap-2">
          <Text className="font-bold">{t('choose')}</Text>
          <Text>{priceLabel}</Text>
          {sharesIdentity ? <Alert tone="info">{t('identityNotice')}</Alert> : null}
          {methods.map((method) => (
            <Button
              key={method}
              variant="outline"
              fullWidth
              icon={method === 'card' ? 'creditCard' : 'phone'}
              loading={busyMethod === method}
              loadingLabel={t('starting')}
              disabled={busyMethod !== null}
              onClick={() => void start(method)}
            >
              {t(`methods.${method}`)}
            </Button>
          ))}
          {reason ? <Alert tone="warning">{t(`unavailable.${reason}`)}</Alert> : null}
          {feedback ? <FormFeedbackAlert feedback={feedback} /> : null}
        </div>
      ) : null}
    </div>
  );
}
