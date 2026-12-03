'use client';

import { useState } from 'react';
import { GeoSelect } from '@/features/geography/components/GeoSelect';
import type { GeoCountry } from '@/features/geography/types/geography';
import type { Locale } from '@/i18n/config';

type GeoFilterProps = {
  locale: Locale;
  countries: readonly GeoCountry[];
  /** Filtres appliqués : pays, et unité la plus précise choisie. */
  country: string;
  unit: string;
  /** Chaîne des unités jusqu'à l'unité choisie, pour retrouver les listes après un rechargement. */
  unitIds: string[];
};

/**
 * Pays et zone d'un filtre : les listes en cascade, reportées dans deux champs cachés du formulaire (le pays et l'unité la
 * plus précise). Tant que les listes ne sont pas chargées, les champs gardent les valeurs appliquées.
 */
export function GeoFilter({ locale, countries, country, unit, unitIds }: GeoFilterProps) {
  const [value, setValue] = useState({ country, unit });
  const [touched, setTouched] = useState(false);

  return (
    <div className="flex flex-col gap-4" onChange={() => setTouched(true)}>
      <GeoSelect
        locale={locale}
        countries={countries}
        allowManualLocality={false}
        idPrefix="filter-geo"
        initialValue={{ countryId: country, unitIds }}
        onChange={(next) => {
          if (touched) setValue({ country: next.countryId, unit: next.unitIds.at(-1) ?? '' });
        }}
      />
      <input type="hidden" name="country" value={value.country} />
      <input type="hidden" name="unit" value={value.unit} />
    </div>
  );
}
