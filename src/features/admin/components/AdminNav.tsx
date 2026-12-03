'use client';

import { useTranslations } from 'next-intl';
import { Icon } from '@/components/ui/Icon';
import type { IconName } from '@/components/ui/icon-data';
import { Link, usePathname } from '@/i18n/navigation';
import { cn } from '@/lib/utils/cn';

export type AdminNavItem = {
  key: 'overview' | 'users' | 'audit';
  href: string;
  icon: IconName;
};

/**
 * Navigation de l'administration : barre en bas sur téléphone, colonne latérale sur ordinateur. Pictogramme et texte, cibles
 * de 48 px ; la rubrique courante est signalée par « aria-current » et par un fond, jamais par la couleur seule.
 */
export function AdminNav({ items }: { items: AdminNavItem[] }) {
  const t = useTranslations('admin.nav');
  const pathname = usePathname();

  return (
    <nav
      aria-label={t('label')}
      className="sticky bottom-0 z-10 order-last border-t border-line bg-white md:static md:order-first md:w-56 md:shrink-0 md:border-t-0 md:border-e"
    >
      <ul className="flex justify-around gap-1 p-1 md:flex-col md:justify-start md:p-3">
        {items.map((item) => {
          const current =
            item.key === 'overview' ? pathname === item.href : pathname.startsWith(item.href);
          return (
            <li key={item.key} className="flex-1 md:flex-none">
              <Link
                href={item.href}
                aria-current={current ? 'page' : undefined}
                className={cn(
                  'flex min-h-12 flex-col items-center justify-center gap-1 rounded-lg px-3 py-1 text-sm font-bold text-green-800 hover:bg-green-50 md:flex-row md:justify-start md:text-base',
                  current && 'bg-green-100 underline',
                )}
              >
                <Icon name={item.icon} />
                {t(item.key)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
