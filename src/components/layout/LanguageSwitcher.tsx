'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { useLocale } from 'next-intl';
import { cn } from '@/lib/utils/cn';
import { localeLabels, locales, type Locale } from '@/i18n/config';
import { rememberLocale } from '@/i18n/locale-cookie';
import { Link, usePathname } from '@/i18n/navigation';

type LanguageSwitcherProps = {
  /** Libellé accessible du groupe de liens, déjà traduit par le composant serveur parent. */
  label: string;
  /** Langues proposées (celles que l'administration n'a pas désactivées) ; toutes par défaut. */
  available?: readonly Locale[];
};

/**
 * Sélecteur de langue : une simple liste de liens, qui fonctionne sans JavaScript.
 * Chaque langue est nommée dans sa propre langue ; le lien conserve la page courante et les paramètres de son adresse.
 * La langue courante est en gras, avec le filet or de 2 px de la charte.
 *
 * Les paramètres ne sont connus que dans le navigateur : sur une page préparée à l'avance, la liste est d'abord écrite sans
 * eux (limite « Suspense »), ce qui garde la page statique.
 */
export function LanguageSwitcher(props: LanguageSwitcherProps) {
  return (
    <Suspense fallback={<LanguageList {...props} query="" />}>
      <LanguageListWithQuery {...props} />
    </Suspense>
  );
}

function LanguageListWithQuery(props: LanguageSwitcherProps) {
  return <LanguageList {...props} query={useSearchParams()?.toString() ?? ''} />;
}

function LanguageList({ label, available = locales, query }: LanguageSwitcherProps & { query: string }) {
  const current = useLocale();
  const pathname = usePathname();
  const href = query ? `${pathname}?${query}` : pathname;

  return (
    <nav aria-label={label}>
      <ul className="flex flex-wrap gap-x-1">
        {available.map((code) => {
          const isCurrent = code === current;
          return (
            <li key={code}>
              <Link
                href={href}
                locale={code}
                lang={code}
                hrefLang={code}
                aria-current={isCurrent ? 'true' : undefined}
                onClick={() => rememberLocale(code)}
                className={cn(
                  'inline-flex min-h-12 min-w-12 items-center justify-center border-b-2 px-3 text-sm',
                  isCurrent
                    ? 'border-gold-500 font-bold text-ink'
                    : 'border-transparent text-green-700 underline hover:bg-green-50',
                )}
              >
                {localeLabels[code]}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
