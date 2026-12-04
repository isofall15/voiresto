'use client';

import { useTranslations } from 'next-intl';
import { localeLabels, type Locale } from '@/i18n/config';
import { ConfirmAction } from '../../components/ConfirmAction';
import { setLanguageAction } from '../actions/set-language';

type LanguageToggleProps = {
  locale: Exclude<Locale, 'fr'>;
  enabled: boolean;
};

/** Désactiver ou réactiver une langue, après confirmation. */
export function LanguageToggle({ locale, enabled }: LanguageToggleProps) {
  const t = useTranslations('admin.languages');
  const language = localeLabels[locale];

  return (
    // Pas de clé liée à l'état : la page relue après l'action ne doit pas effacer le message de réussite.
    <ConfirmAction
      label={enabled ? t('disable', { language }) : t('enable', { language })}
      icon={enabled ? 'eyeOff' : 'eye'}
      title={enabled ? t('disableTitle', { language }) : t('enableTitle', { language })}
      text={enabled ? t('disableText') : t('enableText')}
      doneMessage={t('saved')}
      run={() => setLanguageAction({ locale, enabled: !enabled })}
    />
  );
}
