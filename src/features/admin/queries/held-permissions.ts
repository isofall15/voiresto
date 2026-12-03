import 'server-only';
import { cache } from 'react';
import type { AuthContext } from '@/lib/security/guards';
import { holdsPermission } from '@/lib/security/identity';
import type { PermissionCode } from '@/lib/security/permissions';
import { ADMIN_SECTIONS, type AdminSection } from '../services/sections';

/** Vrai si le compte connecté détient la permission (pour AFFICHER ou non une commande ; l'action la revérifie). */
export async function holds(context: AuthContext, permission: PermissionCode): Promise<boolean> {
  return holdsPermission(
    context.supabase,
    context.userId,
    { active: true, roles: context.roles },
    permission,
  );
}

/** Rubriques ouvertes au compte connecté, mémorisées le temps d'un rendu (gabarit et accueil). */
export const openSections = cache(async (context: AuthContext): Promise<AdminSection[]> => {
  const allowed = await Promise.all(
    ADMIN_SECTIONS.map((section) => holds(context, section.permission)),
  );
  return ADMIN_SECTIONS.filter((_, index) => allowed[index]);
});
