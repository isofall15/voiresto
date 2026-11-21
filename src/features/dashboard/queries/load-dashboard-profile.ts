import 'server-only';
import type { Locale } from '@/i18n/config';
import { requireUserOrRedirect } from '@/lib/security/page-guard';

export type DashboardProfile = {
  fullName: string;
};

/**
 * Authentifie l'appelant (garde obligatoire d'une page privée : sans session valable, redirection vers la page de connexion
 * de sa langue avec l'adresse de retour) puis lit son profil avec son propre client : la RLS ne lui renvoie que sa ligne. Toute
 * autre erreur (compte suspendu, lecture impossible) remonte à la page d'erreur : l'accès n'est jamais accordé par défaut.
 */
export async function loadDashboardProfile(locale: Locale): Promise<DashboardProfile> {
  const auth = await requireUserOrRedirect(locale);

  const { data, error } = await auth.supabase
    .from('profiles')
    .select('full_name')
    .eq('id', auth.userId)
    .single();
  if (error) throw new Error('Lecture du profil impossible');

  return { fullName: data.full_name };
}
