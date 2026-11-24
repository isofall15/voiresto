import { Icon } from '@/components/ui/Icon';
import type { IconName } from '@/components/ui/icon-data';
import { Link } from '@/i18n/navigation';

export type NavItem = {
  href: '/' | '/search' | '/dashboard';
  label: string;
  icon?: IconName;
};

type MobileNavProps = {
  /** Libellé du bouton d'ouverture, déjà traduit (par exemple « Ouvrir le menu »). */
  openLabel: string;
  /** Libellé de la navigation contenue dans le menu. */
  navLabel: string;
  items: readonly NavItem[];
};

/**
 * Navigation mobile : un menu déroulant natif (<details>), sans JavaScript, utilisable au clavier
 * et au lecteur d'écran. Il disparaît dès la largeur « md », où la navigation s'affiche en ligne.
 */
export function MobileNav({ openLabel, navLabel, items }: MobileNavProps) {
  return (
    <details className="relative md:hidden">
      <summary
        aria-label={openLabel}
        className="flex size-12 cursor-pointer list-none items-center justify-center rounded-lg text-green-700 hover:bg-green-50"
      >
        <Icon name="menu" size="lg" />
      </summary>
      <nav aria-label={navLabel} className="absolute end-0 top-full z-10 mt-2">
        <ul className="flex w-64 flex-col gap-1 rounded-xl border border-line bg-white p-2 shadow-sm">
          {items.map((item) => (
            <li key={item.href}>
              <Link
                href={item.href}
                prefetch={item.href === '/dashboard' ? false : undefined}
                className="flex min-h-12 items-center gap-3 rounded-lg px-3 text-base font-bold text-green-700 hover:bg-green-50"
              >
                {item.icon ? <Icon name={item.icon} /> : null}
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </details>
  );
}
