import 'server-only';
import { redirect } from '@/i18n/navigation';
import type { Locale } from '@/i18n/config';
import { UnauthenticatedError } from '@/lib/security/errors';
import { requireUser, type AuthContext } from '@/lib/security/guards';

export type DashboardProfile = {
  fullName: string;
};

/**
 * Authentifie l'appelant (garde obligatoire d'une page privée) puis lit son profil avec son propre client : la RLS ne
 * lui renvoie que sa ligne. Sans session valide, redirection vers la page de connexion de sa langue ; toute autre
 * erreur (compte suspendu, lecture impossible) remonte à la page d'erreur : l'accès n'est jamais accordé par défaut.
 */
export async function loadDashboardProfile(locale: Locale): Promise<DashboardProfile> {
  let auth: AuthContext;
  try {
    auth = await requireUser();
  } catch (error) {
    if (error instanceof UnauthenticatedError) redirect({ href: '/login', locale });
    throw error;
  }

  const { data, error } = await auth.supabase
    .from('profiles')
    .select('full_name')
    .eq('id', auth.userId)
    .single();
  if (error) throw new Error('Lecture du profil impossible');

  return { fullName: data.full_name };
}
