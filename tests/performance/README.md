Tests de performance et de montée en charge.

- **Recherche géographique (phase 16)** : les mesures sur un million de restaurants synthétiques sont dans `scripts/perf/` (`measure-search.mjs`) et leurs résultats dans [docs/scalability.md](../../docs/scalability.md), section 14. Elles demandent le jeu de données de `scripts/perf/generate-restaurants.mjs` (une vingtaine de minutes) : elles ne font pas partie de `npm run check`.
- **Plafond de la taille de la réponse JSON** : `src/features/search/__tests__/response-size.test.ts` (dix restaurants au pire cas : 12 Kio avant compression au plus), exécuté par `npm test`.
- **Plan d'exécution** : `supabase/tests/database/30-proximity-search.test.sql` vérifie que l'index GiST partiel est utilisable par la requête de proximité (pas de parcours séquentiel de la table des restaurants).
- Les scénarios de charge de la phase 12 (pages de restaurants, notifications de paiement, expiration) s'ajouteront ici ([docs/scalability.md](../../docs/scalability.md), section 11).
