import { getTranslations } from 'next-intl/server';
import { SearchIntro } from '@/features/search/components/SearchIntro';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';

export default async function SearchPage({ params }: LocaleParams) {
  await requireLocale(params);
  const t = await getTranslations('search');

  return <SearchIntro title={t('title')} notice={t('provisionalNotice')} />;
}
