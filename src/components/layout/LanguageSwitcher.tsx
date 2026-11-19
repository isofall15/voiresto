'use client';

import { useLocale } from 'next-intl';
import { localeLabels, locales } from '@/i18n/config';
import { rememberLocale } from '@/i18n/locale-cookie';
import { Link, usePathname } from '@/i18n/navigation';

type LanguageSwitcherProps = {
  /** Libellé accessible du groupe de liens, déjà traduit par le composant serveur parent. */
  label: string;
};

/**
 * Sélecteur de langue : une simple liste de liens, qui fonctionne sans JavaScript.
 * Chaque langue est nommée dans sa propre langue ; le lien conserve la page courante.
 */
export function LanguageSwitcher({ label }: LanguageSwitcherProps) {
  const current = useLocale();
  const pathname = usePathname();

  return (
    <nav aria-label={label}>
      <ul className="flex flex-wrap gap-2">
        {locales.map((code) => (
          <li key={code}>
            <Link
              href={pathname}
              locale={code}
              lang={code}
              hrefLang={code}
              aria-current={code === current ? 'true' : undefined}
              onClick={() => rememberLocale(code)}
              className={`inline-flex min-h-11 min-w-11 items-center justify-center px-3 underline${
                code === current ? ' font-bold' : ''
              }`}
            >
              {localeLabels[code]}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
