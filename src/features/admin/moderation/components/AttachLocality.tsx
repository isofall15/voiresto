'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { GeoSelect } from '@/features/geography/components/GeoSelect';
import type { GeoCountry } from '@/features/geography/types/geography';
import type { Locale } from '@/i18n/config';
import { ReasonedAction } from '../../components/ReasonedAction';
import { attachLocalityAction } from '../actions/attach-locality';

type AttachLocalityProps = {
  restaurantId: string;
  locale: Locale;
  /** Le seul pays du restaurant : une localité ne change pas de pays. */
  country: GeoCountry;
};

/** Rattacher une localité saisie à la main à une zone officielle, choisie dans les listes en cascade. */
export function AttachLocality({ restaurantId, locale, country }: AttachLocalityProps) {
  const t = useTranslations('admin.moderation');
  const [unitId, setUnitId] = useState('');

  return (
    <ReasonedAction
      label={t('attach')}
      icon="search"
      title={t('attachTitle')}
      text={t('attachText')}
      doneMessage={t('attachDone')}
      missing={unitId ? undefined : t('attachMissing')}
      extra={
        <GeoSelect
          locale={locale}
          countries={[country]}
          initialValue={{ countryId: country.id }}
          allowManualLocality={false}
          idPrefix={`attach-${restaurantId}`}
          onChange={(value) => setUnitId(value.unitIds.at(-1) ?? '')}
        />
      }
      run={({ reason }) => attachLocalityAction({ restaurantId, unitId, reason })}
    />
  );
}
