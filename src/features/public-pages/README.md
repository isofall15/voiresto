Pages publiques (phase 17) : accueil, fiche d'un restaurant, page de ses menus. Règles : [docs/security.md](../../../docs/security.md), section 26 ; rendu : [docs/rendering-strategy.md](../../../docs/rendering-strategy.md), sections 2.1, 3 et 4 ; décisions : [docs/architecture.md](../../../docs/architecture.md), ADR-001 et ADR-009.

La page de recherche (`/search`) vit dans `features/search` ; les pages de `src/app/[locale]/(public)` ne font qu'assembler des fonctionnalités.

| Dossier | Contenu |
| --- | --- |
| `queries/` | `loadPublicRestaurant(slug)` : lit un restaurant par les **quatre vues publiques** seulement (`public_restaurants`, `public_restaurant_photos`, `public_menu_categories`, `public_restaurant_menus`) avec le client **public** (rôle `anon`, aucun cookie), valide chaque ligne avec un schéma **strict**, signe les adresses d'images (24 h), met le tout en cache sous l'étiquette `restaurant:<identifiant d'URL>` (dix minutes). `null` : restaurant inexistant, non éligible ou identifiant d'URL invalide |
| `services/` | `contact.ts` (liens WhatsApp et `tel:`, mêmes règles de prudence), `open-now.ts` (état « ouvert maintenant » : fonction **pure**, fuseau du restaurant, service passant minuit), `location-text.ts` (localisation en texte, du plus fin au plus large) |
| `components/` | `HomePage`, `HomeSearchBar` (formulaire HTML GET), `NearbyRestaurants` (**îlot client** : bouton de position et liste), `RestaurantPage`, `RestaurantMenusPage`, `RestaurantGallery` (sans JavaScript), `ServiceHours` (les quatre services), `ContactButtons`, `OpenNow` (enveloppe serveur) et `OpenNowIndicator` (**îlot client**) |
| `types/` | Cliché public d'un restaurant (`PublicRestaurantSnapshot`) et constantes (intervalle de régénération, durée des adresses d'images, aperçu de quatre plats) |
| `__tests__/` | Services purs, lecture publique, pages (accessibilité comprise), îlots clients |

Règles à retenir :

- **Pages statiques ou ISR, jamais dynamiques** : l'accueil est statique ; la fiche et les menus sont en ISR (`revalidate = 600`, un littéral), produites à la première visite (`generateStaticParams` vide : aucun compteur de consultations n'existe encore pour désigner les « plus consultés », voir le prompt 21). Aucune lecture de cookie, d'en-tête ni de paramètre de requête.
- **« Ouvert maintenant » n'est jamais dans le HTML mis en cache** : il est calculé dans le navigateur (`OpenNowIndicator`) à partir des horaires et du fuseau du restaurant.
- **Un restaurant non éligible (expiré, suspendu, archivé, inexistant) renvoie 404**, avec la même réponse dans tous les cas.
- **Invalidation à la demande** : toute écriture qui change ce que voit le public appelle `revalidateRestaurantPages` (`src/lib/cache/restaurant-pages.ts`, réexporté par `features/restaurants/services/revalidate-public.ts`). **Les phases suivantes doivent l'appeler** à chaque changement de statut, de visibilité ou d'abonnement : webhook de paiement (prompt 18), expiration planifiée (prompt 19), suspension et modération par l'administration (prompts 20 et 21).
- **Aucun texte saisi n'est interprété** : le nom, les plats et la description passent par React (échappement) ; la description passe en plus par `RichDescription`.
- **Liens externes** : `target="_blank"` toujours avec `rel="noopener noreferrer"` (galerie, WhatsApp).
- **Images** : toujours `AppImage`, première photo prioritaire, les autres différées ; vignettes de 400 px et photo de 1 200 px au plus (préparées dans le navigateur du restaurateur).
