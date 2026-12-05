import { createNavigation } from 'next-intl/navigation';
import { routing } from './routing';

// Liens et navigation qui conservent la langue courante (préfixe toujours présent).
// Le lien est celui de l'application : aucun téléchargement à l'avance (voir AppLink).
export { AppLink as Link } from '@/components/ui/AppLink';
export const { redirect, usePathname, useRouter, getPathname } = createNavigation(routing);
