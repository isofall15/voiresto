/**
 * Adresse de redirection renvoyée par un prestataire : on n'y envoie le payeur que si elle est SÛRE. Elle est acceptée si
 *  - elle est en `https`, sans identifiant ni mot de passe dans l'adresse (page de paiement du prestataire) ;
 *  - ou elle est de la même origine que le site (adresse absolue) ;
 *  - ou c'est un CHEMIN du site lui-même (« /fr/dashboard/... ») : un seul « / » au début, ni « // » (adresse sans protocole, donc
 *    un autre hôte), ni « \ » (que certains navigateurs lisent comme « / »), ni espace ou caractère de contrôle. C'est ce que
 *    renvoie le prestataire simulé : il ramène le payeur sur la page de retour, quel que soit le port du serveur.
 * Tout le reste (`javascript:`, `data:`, `http:` vers un autre hôte...) est refusé : une réponse inattendue d'un prestataire ne doit
 * jamais devenir une redirection ouverte.
 */
const SITE_PATH = /^\/(?![/\\])[^\s\\\u0000-\u001f\u007f]*$/;

export function isAllowedRedirectUrl(candidate: string, siteUrl: string): boolean {
  if (SITE_PATH.test(candidate)) return true;

  let url: URL;
  let site: URL;
  try {
    url = new URL(candidate);
    site = new URL(siteUrl);
  } catch {
    return false;
  }
  if (url.username !== '' || url.password !== '') return false;
  if (url.origin === site.origin) return true;
  return url.protocol === 'https:';
}
