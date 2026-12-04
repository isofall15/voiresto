'use client';

import { useTranslations } from 'next-intl';
import { ReasonedAction } from '../../components/ReasonedAction';
import { endSponsorshipAction, grantSponsorshipAction } from '../actions/manage-sponsorship';

/** Offre d'un mois de mise en avant à un restaurant (motif obligatoire, seconde confirmation). */
export function GrantSponsorship({ restaurantId, name }: { restaurantId: string; name: string }) {
  const t = useTranslations('admin.sponsored');

  return (
    <ReasonedAction
      label={t('grant')}
      icon="arrowUp"
      variant="primary"
      title={t('grantTitle', { name })}
      text={t('grantText')}
      doneMessage={t('grantDone')}
      double
      run={({ reason }) => grantSponsorshipAction({ restaurantId, reason })}
    />
  );
}

/** Arrêt d'une mise en avant ; la commande reste montée une fois arrêtée pour que son message demeure. */
export function EndSponsorship({
  sponsorshipId,
  name,
  endable,
}: {
  sponsorshipId: string;
  name: string;
  endable: boolean;
}) {
  const t = useTranslations('admin.sponsored');

  return (
    <ReasonedAction
      hidden={!endable}
      label={t('end')}
      icon="close"
      variant="danger"
      title={t('endTitle', { name })}
      text={t('endText')}
      doneMessage={t('endDone')}
      double
      run={({ reason }) => endSponsorshipAction({ sponsorshipId, reason })}
    />
  );
}
