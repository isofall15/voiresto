Gestion des menus d’un restaurant (prompt 15) : quatre services de repas (petit déjeuner, déjeuner, goûter, dîner) avec horaires et interrupteur, jusqu’à quinze menus par service, description mise en forme, photo carrée, ordre.

- `schemas/menu.ts` : schémas Zod stricts (horaires « HH:MM » ; fin antérieure au début = le lendemain ; nom, description, photo). Aucun champ réservé (restaurant du menu, position, chemins de photo) n’y figure.
- `services/times.ts` : horaires purs (fin le lendemain, durée, ouverture à une heure donnée) ; `services/menu-photo.ts` : emplacement signé, enregistrement et retrait de la photo carrée dans le seau `menu-photos` (contrôles partagés avec `restaurant-photos`).
- `actions/` : horaires et activation d’un service, création, modification, activation, ordre et suppression d’un menu, photo. Toutes par `safeAction` avec la garde `owner` et la RLS (client de l’utilisateur, jamais la clé de service). La limite de quinze est vérifiée par le serveur (message clair) et garantie par la base.
- `queries/load-menus.ts` : services et menus du restaurateur sous la RLS, miniatures signées.
- `components/` : `CategoryBlock` (un service : horaires, compteur « 12/15 », ajout désactivé à quinze, liste) et `MenuForm` (clients) ; `MenuSection` : composant **public** d’affichage, réutilisé par les pages publiques (prompt 17) ; écrans assemblés par les pages minces.

Description : `src/components/ui/RichDescription.tsx` et `src/lib/utils/rich-text.ts` (texte simple converti en structure, jamais de HTML). Dépend de `restaurant-photos` (préparation et contrôle des images). Voir docs/security.md, section 24.
