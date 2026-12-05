Tests de performance et de montée en charge.

- **Budgets des pages publiques (phase 26)** : `pages.spec.ts` (poids, nombre de téléchargements, aucun téléchargement à l'avance, LCP, CLS, INP, réponse de recherche), plafonds dans `budgets.ts`. Groupe Playwright « perf », joué après les autres parcours et seul : `npx playwright test --project=perf --no-deps` après `npm run build`.
- **Lighthouse CI (phase 26)** : `lighthouse.spec.ts` (cinq pages clés, trois passages chacune), seuils dans `lighthouserc.js`, groupe « lighthouse », joué après les budgets : `npx playwright test --project=lighthouse --no-deps` après `npm run build`. Résumé dans `test-results/lighthouse/summary.json`. Relevé sur « 3G lente », sans seuil : variable `LIGHTHOUSE_NETWORK=3g`. Données d’essai communes avec les budgets : `seed.ts`.
- **En-têtes de cache (phase 26)** : `cache.spec.ts` (public pour le statique et la recherche, jamais gardé pour le privé), groupe « cache ».
- **Rendu (phase 26)** : `rendering.test.ts` (aucun rendu forcé à chaque requête hors des routes autorisées), exécuté par `npm test`.
- **Requêtes critiques (phase 26)** : `node scripts/perf/explain-critical.mjs` (base locale, données annulées à la fin) ; résultats dans [docs/performance.md](../../docs/performance.md).

- **Recherche géographique (phase 16)** : les mesures sur un million de restaurants synthétiques sont dans `scripts/perf/` (`measure-search.mjs`) et leurs résultats dans [docs/scalability.md](../../docs/scalability.md), section 14. Elles demandent le jeu de données de `scripts/perf/generate-restaurants.mjs` (une vingtaine de minutes) : elles ne font pas partie de `npm run check`.
- **Plafond de la taille de la réponse JSON** : `src/features/search/__tests__/response-size.test.ts` (dix restaurants au pire cas : 12 Kio avant compression au plus), exécuté par `npm test`.
- **Plan d'exécution** : `supabase/tests/database/30-proximity-search.test.sql` vérifie que l'index GiST partiel est utilisable par la requête de proximité (pas de parcours séquentiel de la table des restaurants).
- Les scénarios de charge de la phase 12 (pages de restaurants, notifications de paiement, expiration) s'ajouteront ici ([docs/scalability.md](../../docs/scalability.md), section 11).
