import 'server-only';
import { defaultLocale, isSupportedLocale, type Locale } from '@/i18n/config';
import { requireUserOrRedirect } from '@/lib/security/page-guard';

export type Profile = {
  fullName: string;
  /** Adresse e-mail du compte : affichée, jamais modifiable ici (elle dépend du service d'authentification). */
  email: string;
  /** Téléphone au format international, ou nul. */
  phone: string | null;
  preferredLocale: Locale;
};

/**
 * Authentifie l'appelant (garde obligatoire d'une page privée : sans session valable, redirection vers la connexion de sa
 * langue avec l'adresse de retour) puis lit SON profil avec son propre client : la RLS ne lui renvoie que sa ligne, et la
 * lecture est limitée à son identifiant. Toute autre erreur (compte suspendu, lecture impossible) remonte à la page d'erreur :
 * l'accès n'est jamais accordé par défaut.
 */
export async function loadProfile(locale: Locale): Promise<Profile> {
  const auth = await requireUserOrRedirect(locale);

  const { data, error } = await auth.supabase
    .from('profiles')
    .select('full_name, email, phone, preferred_locale')
    .eq('id', auth.userId)
    .single();
  if (error) throw new Error('Lecture du profil impossible');

  return {
    fullName: data.full_name,
    email: data.email,
    phone: data.phone,
    preferredLocale: isSupportedLocale(data.preferred_locale) ? data.preferred_locale : defaultLocale,
  };
}
