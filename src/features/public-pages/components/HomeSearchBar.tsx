import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/Button';
import { Heading } from '@/components/ui/Heading';
import { Input } from '@/components/ui/Input';
import type { Locale } from '@/i18n/config';
import { SEARCH_NAME_MAX_LENGTH, SEARCH_NAME_MIN_LENGTH } from '@/features/search/types/search';

type HomeSearchBarProps = { locale: Locale };

/**
 * Barre de recherche de l'accueil : un simple formulaire HTML (méthode GET) qui ouvre la page de recherche avec le nom saisi
 * (`/<langue>/search?q=...`). Elle fonctionne SANS JavaScript et ne rend pas la page dynamique. Le nom est validé par la page de
 * recherche (au moins trois lettres) puis par le serveur ; ici, seuls les contrôles natifs du navigateur aident la saisie.
 * Un nom seul n'est pas une recherche : la page de recherche l'applique autour de la position mémorisée, ou demande un pays.
 */
export function HomeSearchBar({ locale }: HomeSearchBarProps) {
  const t = useTranslations('publicPages.home');

  return (
    <form action={`/${locale}/search`} method="get" role="search" aria-labelledby="home-search-title" className="flex flex-col gap-4">
      <Heading level={2} id="home-search-title">
        {t('searchTitle')}
      </Heading>
      <Input
        id="home-search-name"
        name="q"
        type="search"
        label={t('searchLabel')}
        hint={t('searchHint')}
        icon="restaurant"
        required
        minLength={SEARCH_NAME_MIN_LENGTH}
        maxLength={SEARCH_NAME_MAX_LENGTH}
        autoComplete="off"
        enterKeyHint="search"
      />
      <Button type="submit" icon="search" fullWidth>
        {t('searchSubmit')}
      </Button>
    </form>
  );
}
