/**
 * Constantes de la récupération du mot de passe (prompt 12), sans dépendance : importées par les actions et par les tests.
 * Justification et menaces : docs/security.md, section 6.3.
 */

/**
 * À partir de cette tentative DE L'HEURE (la troisième), pour une même adresse e-mail, le serveur exige le défi Cloudflare
 * Turnstile : les deux premières demandes, celles d'une personne qui s'est trompée ou qui n'a rien reçu, ne sont pas
 * alourdies. Le défi s'ajoute à la limite de cinq tentatives par heure (règle `passwordReset`), il ne la remplace pas.
 */
export const PASSWORD_RESET_CHALLENGE_AFTER = 3;
