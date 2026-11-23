Gestion des restaurants par leur propriétaire (prompt 14) : tableau de bord (cartes, état vide), assistant de création et de modification en quatre étapes (identité, contact, lieu, position GPS) avec brouillon, fiche, statuts, archivage.

- `schemas/restaurant.ts` : schémas Zod stricts (champs obligatoires du cahier, partie 4.2) ; aucun champ réservé (propriétaire, statut, visibilité, identifiant d’URL) n’y figure.
- `actions/` : `createRestaurantAction`, `updateRestaurantAction` (garde `owner`), `archiveRestaurantAction` (confirmation explicite), `deleteRestaurantAction` (superadministrateur), brouillon. Toutes passent par `safeAction`.
- `services/` : identifiant d’URL (`slug.ts`), présentation des statuts (`status.ts`), revalidation du lieu (`location.ts`), colonnes écrites par le propriétaire (`restaurant-columns.ts`), règles du navigateur (`wizard-rules.ts`), transitions de statut du serveur (`restaurant-status.ts`, seule exception à l’usage du client administrateur : docs/security.md, section 23).
- `queries/` : lectures sous la RLS avec la garde de page (`listOwnerRestaurants`, `loadOwnerRestaurant`, `loadRestaurantDraft`).
- `components/` : assistant (`RestaurantWizard`, seul composant client avec `ArchiveRestaurant`), cartes, badges, écrans assemblés par les pages minces de `(dashboard)/dashboard/restaurants/`.

Dépend de `geography` (cascade, position GPS, chaîne validée), `restaurant-photos` (photos de la fiche), `auth` (indicatifs, messages de formulaire) et `profile` (découpe du numéro). Voir docs/security.md, section 23.
