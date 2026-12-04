Moteur de recherche géographique (phase 16) : proximité PostGIS, recherche par nom et par zone, route publique `GET /api/search`, page de recherche. Règles : [docs/security.md](../../../docs/security.md), section 25 ; mesures : [docs/scalability.md](../../../docs/scalability.md), section 14 ; décisions : [docs/architecture.md](../../../docs/architecture.md), ADR-003.

| Dossier | Contenu |
| --- | --- |
| `api/` | `searchRoute` (`safeRoute`) : paramètres validés, limitation de débit (toutes les recherches **et** les pages suivantes), position arrondie, curseur signé, réponse minimale, cache public court ; `src/app/api/search/route.ts` la ré-exporte seulement |
| `queries/` | `searchRestaurants` : appelle `search_nearby_restaurants` (proximité seule) ou `search_restaurants` (nom, zone) avec le client **public** (rôle `anon`, aucun cookie), relit les sept colonnes avec un schéma **strict**, signe les miniatures en une requête |
| `schemas/` | `searchParamsSchema` : schéma strict des paramètres d'adresse (position arrondie à trois décimales, nom de trois caractères au moins, zone, quartier, curseur, taille de page ramenée à dix) |
| `services/` | `cursor.ts` (curseur signé, lié à la recherche et à la profondeur), `distance.ts` (mètres sous 1 km, kilomètres au-delà, chiffres latins), `whatsapp.ts` (lien `https://wa.me/` ou aucun), `search-query.ts` et `search-client.ts` et `use-search.ts` (navigateur : adresse de la requête, lecture vérifiée, pages successives) |
| `components/` | `SearchExperience` (page), `ManualSearch` (repli par zone), `SearchResults` (liste, « Voir plus », erreurs), `RestaurantCard` (carte publique, utilisée partout) |
| `types/` | Types et constantes partagés (page de dix, profondeur de cinquante, budget de poids de la réponse) |
| `__tests__/` | Schémas, curseur, route, requête, distance, WhatsApp, taille de réponse, composants, écran de recherche |

Règles à retenir :

- **Aucune distance n'est calculée dans le navigateur ni dans le serveur applicatif** : tout vient de PostGIS (`<->` sur `geography`, en mètres).
- **Dix résultats au plus**, imposés par la base, par le schéma, par la route (`slice`) et par le client ; **cinquante au plus** en profondeur (cinq pages, curseur signé).
- **Une zone ou une position sont exigées** ; le nom les précise sans les remplacer (un nom seul obligerait la base à trier des dizaines de milliers de lignes).
- **La position est arrondie à trois décimales** (environ 110 m) avant de quitter le navigateur, puis de nouveau par le serveur ; elle n'entre dans aucun journal.
- **Localisation approximative par l'adresse IP** : demandée par le visiteur après un échec de la position, lue **par le serveur** dans les en-têtes de Vercel (jamais fournie par le client), arrondie à deux décimales, **jamais de distance affichée**.
- `RestaurantCard` du **public** (ici) n'est pas la carte du tableau de bord du restaurateur (`features/restaurants/components/RestaurantCard`).
- **Place sponsorisée** (prompt 22) : pour une position précise seulement, la route demande `search_nearby_with_sponsored` ; la base choisit au plus un restaurant éligible et proche, le met en deuxième place et le marque ; le navigateur n'affiche « Sponsorisé » que si le marquage vaut exactement `true`. Règles : [docs/security.md](../../../docs/security.md), section 31.
