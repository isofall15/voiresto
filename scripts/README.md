Scripts d'outillage : vérification des dépendances, des traductions et de l'environnement, import des données géographiques.

| Script | Rôle |
| --- | --- |
| `assert-safe-env.mjs` | Garde-fou : refuse que les tests ciblent la production et les mélanges d'environnements. Appelé par tous les scripts de test (`npm run guard:env`). |
| `write-local-env.mjs` | `npm run db:env` : écrit `.env.local` à partir de la pile Supabase locale (`--github-env` pour l'intégration continue). |
| `db-types.mjs` | `npm run db:types` : génère `src/lib/supabase/database.types.ts` (`--check` : échoue s'il est périmé). |
| `db-lint.mjs` | `npm run db:lint` : `supabase db lint` sur les schémas `public` et `private` ; échoue au moindre avertissement. |
| `scan-secrets.mjs` | `npm run scan:secrets` : cherche des secrets dans l'historique Git complet et l'arbre de travail. |
| `smoke-test.mjs` | `npm run smoke -- <adresse>` : test de fumée post-déploiement (requêtes de lecture seulement : pages, en-têtes de sécurité, HTTPS, tâche planifiée fermée, aucun secret dans le code du navigateur). Voir `docs/runbooks/deploiement.md`, section 5.3. |
| `check-translations.mjs` | Cohérence des fichiers de traduction. |
| `brand/` | Génération et contrôle des ressources de marque. |
| `test-db.mjs` | `npm run test:db` : recrée la base de zéro (`supabase db reset`), puis lance les tests pgTAP (`supabase test db`) ; `--no-reset` pour itérer. Rejoue au plus deux fois une erreur de connexion passagère, jamais un vrai échec. |
| `geo/` | Import des données géographiques (phase 13) : `npm run geo:build`, `geo:check`, `geo:bounds`, `geo:survey` ; voir `geo/README.md`. |
| `perf/` | Jeu de données **synthétique** d'un million de restaurants et mesure de la recherche (phase 16), **base locale uniquement** ; voir `perf/README.md` |
| `backup/` | Sauvegarde chiffrée de la base, dépôt dans le dépôt privé des copies, rotation et restauration (phase 31) : `npm run test:backup` joue le cycle complet sur la base locale ; voir `backup/README.md` et `docs/runbooks/restauration.md`. |
| `lib/supabase-cli.mjs` | Appel de la CLI Supabase installée dans le projet, avec relance ciblée des erreurs de connexion passagères. |

Voir [docs/runbooks/environments.md](../docs/runbooks/environments.md).
