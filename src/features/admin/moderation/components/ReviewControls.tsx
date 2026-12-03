'use client';

import { useTranslations } from 'next-intl';
import { ReasonedAction } from '../../components/ReasonedAction';
import { reviewItemAction } from '../actions/review-item';
import type { ReviewKind } from '../schemas/review';

type ReviewControlsProps = {
  kind: ReviewKind;
  id: string;
  /** Le rejet d'une fiche la suspend : sans cette permission, il n'est pas proposé. */
  canReject: boolean;
};

/** Approuver (sans motif) ou rejeter (motif obligatoire) un élément de la file. */
export function ReviewControls({ kind, id, canReject }: ReviewControlsProps) {
  const t = useTranslations('admin.moderation');

  return (
    <div className="grid gap-3 md:grid-cols-2">
      <ReasonedAction
        label={t('approve')}
        icon="check"
        variant="primary"
        title={t('approveTitle')}
        text={t(`approveText.${kind}`)}
        doneMessage={t('approved')}
        needsReason={false}
        run={() => reviewItemAction({ decision: 'approve', kind, id })}
      />
      {canReject ? (
        <ReasonedAction
          label={t('reject')}
          icon="close"
          title={t('rejectTitle')}
          text={t(`rejectText.${kind}`)}
          doneMessage={t('rejected')}
          double={kind === 'restaurant'}
          run={({ reason }) => reviewItemAction({ decision: 'reject', kind, id, reason })}
        />
      ) : null}
    </div>
  );
}
