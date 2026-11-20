Schémas Zod partagés, utilisés **côté serveur** (jamais pour la sécurité dans le navigateur). Règles dans [docs/security.md](../../../docs/security.md), section 21.3.

| Fichier | Contenu |
| --- | --- |
| `email.ts` | Adresse e-mail normalisée |
| `phone.ts` | Téléphone E.164, indicatif, numéro national, longueurs par pays fournies par l'appelant (aucune n'est inventée) |
| `coordinates.ts` | Latitude, longitude et couple de coordonnées (bornes, chaînes décimales strictes, arrondi à 6 décimales) |
| `identifiers.ts` | uuid et slug |
| `password.ts` | Schéma Zod du mot de passe (8 caractères au moins dont une lettre et un chiffre, 72 octets au plus) et confirmation |
| `password-rules.ts`, `phone-rules.ts` | Règles du mot de passe et du téléphone **sans dépendance** : partagées entre le schéma Zod du serveur (référence) et les formulaires du navigateur (validation de confort, sans Zod) |
| `image-file.ts` | Type réel d'une image par signature binaire, taille, métadonnées d'envoi |
