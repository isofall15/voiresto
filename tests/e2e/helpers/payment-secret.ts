/**
 * Secret partagé du prestataire de paiement SIMULÉ pour les tests de parcours : valeur d'essai (jamais un vrai secret), posée dans
 * l'environnement du serveur de test par playwright.config.ts et utilisée par les tests pour SIGNER leurs événements. Fichier sans
 * aucune dépendance : le fichier de configuration de Playwright l'importe.
 */
export const MOCK_WEBHOOK_SECRET = 'essai-secret-paiement-parcours-0123456789abcdef';
