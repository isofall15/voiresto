import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { LanguageSwitcher } from './LanguageSwitcher';

/** En-tête commun des pages publiques : nom du site, navigation principale et choix de la langue. */
export async function SiteHeader() {
  const common = await getTranslations('common');
  const nav = await getTranslations('nav');

  return (
    <header className="flex flex-wrap items-center justify-between gap-4 p-4">
      <Link href="/" className="inline-flex min-h-11 items-center text-xl font-bold">
        {common('brandName')}
      </Link>
      <nav aria-label={nav('main')}>
        <ul className="flex gap-2">
          <li>
            <Link href="/" className="inline-flex min-h-11 items-center px-3 underline">
              {nav('home')}
            </Link>
          </li>
          <li>
            <Link href="/search" className="inline-flex min-h-11 items-center px-3 underline">
              {nav('search')}
            </Link>
          </li>
        </ul>
      </nav>
      <LanguageSwitcher label={common('language')} />
    </header>
  );
}
