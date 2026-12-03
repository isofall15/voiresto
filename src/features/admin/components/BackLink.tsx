import type { ReactNode } from 'react';
import { Icon } from '@/components/ui/Icon';
import { Link } from '@/i18n/navigation';

/** Retour à la liste d'une rubrique de l'administration. */
export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="inline-flex min-h-12 items-center gap-2 font-bold text-green-700 underline">
      <Icon name="arrowBack" />
      {children}
    </Link>
  );
}
