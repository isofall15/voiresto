import { passwordProblems } from '@/lib/validation/password-rules';

/**
 * Solidité d'un mot de passe pour l'indicateur visuel de l'inscription (confort, jamais une règle de sécurité : la règle
 * est dans password-rules.ts et la référence est le serveur). Trois niveaux :
 *  - « weak » : le mot de passe ne respecte pas encore la règle (trop court, sans lettre ou sans chiffre...) ;
 *  - « medium » : il respecte la règle, sans plus ;
 *  - « strong » : il respecte la règle et mêle au moins deux des atouts suivants : 12 caractères ou plus, majuscules et
 *    minuscules, caractère spécial, 16 caractères ou plus.
 * `null` pour un champ vide : l'indicateur n'est pas affiché.
 */
export type PasswordStrength = 'weak' | 'medium' | 'strong';

export function passwordStrength(password: string): PasswordStrength | null {
  if (password.length === 0) return null;
  if (passwordProblems(password).length > 0) return 'weak';

  let assets = 0;
  if (password.length >= 12) assets++;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) assets++;
  if (/[^A-Za-z0-9]/.test(password)) assets++;
  if (password.length >= 16) assets++;
  return assets >= 2 ? 'strong' : 'medium';
}
