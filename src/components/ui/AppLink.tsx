import { createNavigation } from 'next-intl/navigation';
import type { ComponentProps } from 'react';
import { routing } from '@/i18n/routing';
import { LinkPending } from './LinkPending';

const { Link: LocalizedLink } = createNavigation(routing);

/**
 * Lien de l'application (exporté comme « Link » par « @/i18n/navigation ») : il conserve la langue courante et NE TÉLÉCHARGE
 * RIEN À L'AVANCE (prompt 26, réseaux faibles). Sans cela, chaque page affichée faisait charger les pages visées par ses liens
 * (20 à 40 Ko de plus, parfois pour rien). « prefetch » reste possible, au cas par cas.
 */
export function AppLink({ children, prefetch = false, ...props }: ComponentProps<typeof LocalizedLink>) {
  return (
    <LocalizedLink {...props} prefetch={prefetch}>
      {children}
      <LinkPending />
    </LocalizedLink>
  );
}
