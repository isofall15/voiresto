import { getTranslations } from 'next-intl/server';
import { HomeIntro } from '@/features/home/components/HomeIntro';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';

// La page ne fait qu'assembler une fonctionnalité (CLAUDE.md, section 3).
export default async function HomePage({ params }: LocaleParams) {
  await requireLocale(params);
  const t = await getTranslations('home');

  return (
    <HomeIntro title={t('title')} description={t('description')} notice={t('provisionalNotice')} />
  );
}
