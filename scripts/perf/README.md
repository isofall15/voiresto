Mesure de la recherche géographique sur un jeu de données **synthétique** (phase 16). Résultats et analyse : [docs/scalability.md](../../docs/scalability.md), section 14.

**Ces scripts ne s'exécutent JAMAIS en préproduction ni en production.** Ils n'ouvrent aucune connexion réseau : tout passe par `docker exec` dans le conteneur de la base **locale** (`supabase_db_<project_id>`, voir `lib/local-database.mjs`). Un test (`scripts/__tests__/perf-scripts.test.ts`) vérifie qu'aucun d'eux ne contient d'adresse, de variable de connexion ni de clé.

| Fichier | Rôle |
| --- | --- |
| `generate-restaurants.mjs` | Crée un million de restaurants (par défaut) avec leurs abonnements et photos, par lots (`generate-batch.sql`). Les index sans contrainte sont retirés pendant le chargement puis recréés (chaque recréation est mesurée). `--clean` retire tout (propriétaire synthétique `00000000-0000-4000-8000-000000000f16`, slugs `perf-<numéro>`) |
| `generate-batch.sql` | Données déterministes : positions groupées en villes (semis gaussien autour de 2 000 centres), 2 % de positions identiques, 94 % de restaurants éligibles, 3 % d'abonnements échus dans le temps, 3 % de restaurants suspendus, photo principale pour 70 % |
| `measure-search.mjs` | Latence (médiane, 95e centile, maximum, à froid et à chaud) de chaque scénario avec les droits d'un visiteur (`anon`), et plan réel (`auto_explain`) des requêtes internes ; échoue si la proximité n'utilise pas l'index GiST partiel ou dépasse le budget |
| `measure-concurrency.mjs` | Charge **concurrente** : `pgbench` (lancé dans le conteneur) rejoue pendant 30 s, avec 1, 4, 8, 16, 32 puis 64 clients, un mélange qui reproduit l'API (80 % proximité, 10 % nom courant avec position, 10 % zone sans position, chaque requête dans une transaction avec le rôle `anon`, protocole préparé) ; débit, médiane, 95e et 99e centiles et maximum de la latence (journal de pgbench). Crée puis supprime une table de 20 000 positions d'essai (`perf_conc_points`). Options : `--points` (positions distinctes tirées, 2 000 par défaut ; **plus il y en a, plus le jeu de travail dépasse la mémoire et plus la mesure devient celle du disque**), `--zones` (régions tirées pour la recherche par zone, 60), `--proximity-only` (la seule proximité), `--clients`, `--seconds`, `--warmup`, `--json` |
| `lib/local-database.mjs` | Accès à la base locale par `docker exec` (variables psql limitées à des mots simples) |

```powershell
npm run db:start
node scripts/perf/generate-restaurants.mjs          # environ vingt minutes pour un million de lignes
node scripts/perf/measure-search.mjs --runs 100     # latences et plans
node scripts/perf/measure-concurrency.mjs           # débit et latences sous charge (environ 4 minutes)
node scripts/perf/generate-restaurants.mjs --clean  # retire le jeu synthétique
```

Ne laissez pas le jeu synthétique dans la base pendant les suites de tests : les tests de la recherche supposent une base sans restaurant (`npm run db:reset` la remet à l'état des migrations).

**Condition de validité de la mesure sous charge :** la mémoire disponible doit contenir le jeu de travail. Sur un poste dont la mémoire est saturée (la machine virtuelle de Docker est alors paginée sur le disque de Windows), les débits s'effondrent et ne mesurent plus que le disque : vérifiez que la mémoire libre de Windows reste supérieure à 1 Go pendant la mesure, ou réduisez `--points` (50 positions : un jeu de travail de quelques dizaines de mégaoctets). Les mesures de référence sont consignées dans [docs/scalability.md](../../docs/scalability.md), section 14.7.
