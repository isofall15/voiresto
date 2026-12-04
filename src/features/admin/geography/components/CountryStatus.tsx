'use client';

import { useTranslations } from 'next-intl';
import { ConfirmAction } from '../../components/ConfirmAction';
import { setCountryStatusAction } from '../actions/update-country';

type CountryStatusProps = { countryId: string; name: string; active: boolean };

/** Ouvrir ou fermer un pays, après confirmation. */
export function CountryStatus({ countryId, name, active }: CountryStatusProps) {
  const t = useTranslations('admin.geography');
  const values = { country: name };

  return (
    // Pas de clé liée à l'état : la page relue après l'action ne doit pas effacer le message de réussite.
    <ConfirmAction
      label={active ? t('closeCountry') : t('openCountry')}
      icon={active ? 'eyeOff' : 'eye'}
      variant={active ? 'outline' : 'primary'}
      title={active ? t('closeTitle', values) : t('openTitle', values)}
      text={active ? t('closeText') : t('openText')}
      doneMessage={t('saved')}
      run={() => setCountryStatusAction({ countryId, active: !active })}
    />
  );
}
