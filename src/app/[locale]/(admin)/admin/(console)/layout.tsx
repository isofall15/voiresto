import type { ReactNode } from 'react';
import { AdminNav, type AdminNavItem } from '@/features/admin/components/AdminNav';
import { openSections } from '@/features/admin/queries/held-permissions';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';
import { requireAdminOrRedirect } from '@/lib/security/admin-page-guard';

type ConsoleLayoutProps = LocaleParams & { children: ReactNode };

// Console d'administration : compte d'administration et double authentification exigés ici ET par chaque page, qui ajoute sa
// permission précise (un gabarit n'est pas rendu à chaque navigation).
export default async function ConsoleLayout({ children, params }: ConsoleLayoutProps) {
  const locale = await requireLocale(params);
  const context = await requireAdminOrRedirect(locale);
  const sections = await openSections(context);

  const items: AdminNavItem[] = [
    { key: 'overview', href: '/admin', icon: 'settings' },
    ...sections.map(({ key, href, icon }) => ({ key, href, icon })),
  ];

  return (
    <div className="flex flex-1 flex-col md:flex-row">
      <AdminNav items={items} />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
