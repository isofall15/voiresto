import { getTranslations } from 'next-intl/server';
import { buttonClasses } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Link } from '@/i18n/navigation';

type PaginationProps = {
  /** Adresse de la liste, sans paramètres. */
  pathname: string;
  /** Filtres en cours, conservés d'une page à l'autre. */
  query: Record<string, string>;
  page: number;
  pageCount: number;
};

/** Pages précédente et suivante d'une liste de l'administration (liens ordinaires, sans JavaScript). */
export async function Pagination({ pathname, query, page, pageCount }: PaginationProps) {
  const t = await getTranslations('admin.pagination');
  if (pageCount <= 1) return null;
  const link = (target: number) => ({ pathname, query: { ...query, page: String(target) } });
  const classes = buttonClasses({ variant: 'outline' });

  return (
    <nav aria-label={t('label')} className="flex flex-wrap items-center justify-between gap-3">
      {page > 1 ? (
        <Link href={link(page - 1)} className={classes} rel="prev">
          <Icon name="arrowBack" />
          {t('previous')}
        </Link>
      ) : (
        <span />
      )}
      <p className="text-base font-bold text-ink">{t('position', { page, pages: pageCount })}</p>
      {page < pageCount ? (
        <Link href={link(page + 1)} className={classes} rel="next">
          {t('next')}
          <Icon name="arrowForward" />
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}
