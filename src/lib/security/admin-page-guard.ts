import 'server-only';
import { notFound } from 'next/navigation';
import { redirect } from '@/i18n/navigation';
import type { Locale } from '@/i18n/config';
import { ForbiddenError, SecondFactorRequiredError } from './errors';
import { requireAdmin, requirePermission, type AuthContext } from './guards';
import { requireUserOrRedirect } from './page-guard';
import type { PermissionCode } from './permissions';

/**
 * Garde d'une page ou d'un gabarit d'ADMINISTRATION (docs/security.md, section 29) :
 *  - sans session valable : redirection vers la connexion (`requireUserOrRedirect`) ;
 *  - administrateur à un seul facteur : redirection vers la page de double authentification ;
 *  - tout autre refus (restaurateur, permission absente) : « introuvable », qui ne révèle rien.
 *
 * Le gabarit l'appelle sans permission ; CHAQUE page l'appelle avec sa permission précise.
 */
export async function requireAdminOrRedirect(
  locale: Locale,
  permission?: PermissionCode,
): Promise<AuthContext> {
  await requireUserOrRedirect(locale);
  try {
    const context = await requireAdmin();
    return permission ? await requirePermission(permission) : context;
  } catch (error) {
    if (error instanceof SecondFactorRequiredError) redirect({ href: '/admin/mfa', locale });
    if (error instanceof ForbiddenError) notFound();
    throw error;
  }
}
