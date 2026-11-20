Schémas Zod partagés, utilisés **côté serveur** (jamais pour la sécurité dans le navigateur). Règles dans [docs/security.md](../../../docs/security.md), section 21.3.

| Fichier | Contenu |
| --- | --- |
| `email.ts` | Adresse e-mail normalisée |
| `phone.ts` | Téléphone E.164, indicatif, numéro national, longueurs par pays fournies par l'appelant (aucune n'est inventée) |
| `coordinates.ts` | Latitude, longitude et couple de coordonnées (bornes, chaînes décimales strictes, arrondi à 6 décimales) |
| `identifiers.ts` | uuid et slug |
| `password.ts` | Mot de passe (10 caractères au moins, 72 octets au plus) et confirmation |
| `image-file.ts` | Type réel d'une image par signature binaire, taille, métadonnées d'envoi |
