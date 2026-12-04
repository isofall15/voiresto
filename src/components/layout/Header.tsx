import { getTranslations } from 'next-intl/server';
import { Logo } from '@/components/brand/Logo';
import { Icon } from '@/components/ui/Icon';
import { Link } from '@/i18n/navigation';
import { getEnabledLocales } from '@/lib/platform/public-settings';
import { Container } from './Container';
import { LanguageSwitcher } from './LanguageSwitcher';
import { MobileNav, type NavItem } from './MobileNav';

/**
 * En-tête des pages publiques : logo horizontal, accès à l'espace professionnel, menu mobile, choix de
 * la langue, et filet or de 2 px en bas (écho du cadre doré du logo). Pas de signature anglaise.
 */
export async function Header() {
  const common = await getTranslations('common');
  const nav = await getTranslations('nav');
  const available = await getEnabledLocales();

  const items: NavItem[] = [
    { href: '/', label: nav('home') },
    { href: '/search', label: nav('search'), icon: 'location' },
    { href: '/dashboard', label: nav('professionalSpace'), icon: 'user' },
  ];

  return (
    <header className="border-b-2 border-gold-500 bg-white">
      <Container className="flex flex-col gap-1 py-2">
        <div className="flex items-center justify-between gap-3">
          <Link href="/" className="flex min-h-12 items-center rounded-lg">
            <Logo variant="horizontal" size="md" priority />
          </Link>

          <div className="flex items-center gap-1">
            <nav aria-label={nav('main')} className="hidden md:block">
              <ul className="flex items-center gap-1">
                {items
                  .filter((item) => item.href !== '/dashboard')
                  .map((item) => (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        className="inline-flex min-h-12 items-center gap-2 rounded-lg px-3 text-base font-bold text-green-700 underline hover:bg-green-50"
                      >
                        {item.icon ? <Icon name={item.icon} /> : null}
                        {item.label}
                      </Link>
                    </li>
                  ))}
              </ul>
            </nav>
            {/* Accès rapide à la recherche sur téléphone (dès « md », le lien « Recherche » de la navigation prend le relais). */}
            <Link
              href="/search"
              aria-label={nav('quickSearch')}
              className="inline-flex size-12 items-center justify-center rounded-lg text-green-700 hover:bg-green-50 md:hidden"
            >
              <Icon name="search" />
            </Link>
            <Link
              href="/dashboard"
              prefetch={false}
              aria-label={nav('professionalSpace')}
              className="inline-flex min-h-12 min-w-12 items-center justify-center gap-2 rounded-lg px-3 text-base font-bold text-green-700 hover:bg-green-50"
            >
              <Icon name="user" />
              <span className="hidden underline md:inline">{nav('professionalSpace')}</span>
            </Link>
            <MobileNav openLabel={nav('openMenu')} navLabel={nav('mobile')} items={items} />
          </div>
        </div>
        <LanguageSwitcher label={common('language')} available={available} />
      </Container>
    </header>
  );
}
