import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';

// Page « introuvable » dans la langue du visiteur (voir aussi [...rest]/page.tsx).
export default async function NotFound() {
  const t = await getTranslations('errors.notFound');

  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center gap-4 p-6">
      <h1 className="text-3xl font-bold">{t('title')}</h1>
      <p className="text-lg">{t('description')}</p>
      <Link href="/" className="inline-flex min-h-11 items-center underline">
        {t('backHome')}
      </Link>
    </main>
  );
}
