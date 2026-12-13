import { getTranslations } from 'next-intl/server';
import { Logo } from '@/components/brand/Logo';
import { Link } from '@/i18n/navigation';
import { Container } from './Container';

/** Pied de page : fond vert 900, texte blanc, liens or 300 soulignés (contraste vérifié). */
export async function Footer() {
  const common = await getTranslations('common');
  const nav = await getTranslations('nav');

  const linkClasses =
    'inline-flex min-h-12 items-center rounded-lg px-1 text-base font-bold text-gold-300 underline hover:text-gold-200 focus-visible:outline-gold-300';

  return (
    <footer className="bg-green-900 text-white">
      <Container className="flex flex-col gap-4 py-8">
        {/* « self-start » : sans lui, la colonne étire l'image sur toute sa largeur et déforme le logo. */}
        <Logo variant="white" size="md" className="self-start" />
        <nav aria-label={nav('footer')}>
          <ul className="flex flex-wrap gap-x-6">
            <li>
              <Link href="/" className={linkClasses}>
                {nav('home')}
              </Link>
            </li>
            <li>
              <Link href="/search" className={linkClasses}>
                {nav('search')}
              </Link>
            </li>
            <li>
              <Link href="/dashboard" prefetch={false} className={linkClasses}>
                {nav('professionalSpace')}
              </Link>
            </li>
          </ul>
        </nav>
        <nav aria-label={nav('legal')}>
          <ul className="flex flex-wrap gap-x-6">
            <li>
              <Link href="/privacy" prefetch={false} className={linkClasses}>
                {nav('privacy')}
              </Link>
            </li>
            <li>
              <Link href="/terms" prefetch={false} className={linkClasses}>
                {nav('terms')}
              </Link>
            </li>
            <li>
              <Link href="/legal-notice" prefetch={false} className={linkClasses}>
                {nav('legalNotice')}
              </Link>
            </li>
          </ul>
        </nav>
        <p className="text-sm">{common('copyright', { year: new Date().getFullYear() })}</p>
      </Container>
    </footer>
  );
}
