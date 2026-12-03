'use client';

import { useTranslations } from 'next-intl';
import { ReasonedAction } from '../../components/ReasonedAction';
import { setContentBlockAction } from '../actions/set-content-block';

type ContentBlockControlProps = {
  kind: 'menu' | 'category';
  id: string;
  /** Nom affiché dans la demande de confirmation. */
  name: string;
  blocked: boolean;
};

/** Désactiver, ou rétablir, un menu ou un service de repas (motif obligatoire). */
export function ContentBlockControl({ kind, id, name, blocked }: ContentBlockControlProps) {
  const t = useTranslations('admin.menus');
  const key = kind === 'menu' ? 'Menu' : 'Category';

  return (
    <ReasonedAction
      label={blocked ? t(`unblock${key}`) : t(`block${key}`)}
      icon={blocked ? 'check' : 'eyeOff'}
      title={blocked ? t('unblockTitle', { name }) : t('blockTitle', { name })}
      text={blocked ? t('unblockText') : t('blockText')}
      doneMessage={blocked ? t('unblockedDone') : t('blockedDone')}
      double={!blocked}
      run={({ reason }) => setContentBlockAction({ kind, id, blocked: !blocked, reason })}
    />
  );
}
