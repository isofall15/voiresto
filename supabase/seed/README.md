Données de départ chargées par `supabase db reset`, dans l'ordre alphabétique. Scripts idempotents (rejouables sans doublon). Chaque valeur provient d'une source officielle vérifiée, citée en tête du fichier et dans [docs/geography-strategy.md](../../docs/geography-strategy.md), sections 4.3 et 4.4 : aucune donnée n'est saisie de mémoire.

| Fichier | Contenu | Origine |
| --- | --- | --- |
| `001_currencies.sql` | 12 devises | Écrit à la main, sources citées en tête |
| `002_countries.sql` | 24 pays du cahier (tous actifs au premier chargement ; `is_active` n'est jamais réécrit au rejeu) | Écrit à la main, sources citées en tête |
| `003_pricing_plans.sql` | Prix de base de l'abonnement dans les 12 devises : 3 000 FCFA (XOF, XAF) ou son équivalent arrondi au-dessus (taux ExchangeRate-API du 22/11/2026, décision du propriétaire) | Écrit à la main, calcul consigné en tête du fichier |
| `004_country_bounds.sql` | Emprises des 24 pays (contrôle des coordonnées GPS) | **Généré** par `npm run geo:bounds` (Natural Earth) |
| `005_geography_<pays>.sql` | Niveaux et subdivisions de chacun des 24 pays (24 fichiers : 185 unités pour le Sénégal, de 39 à 3 844 pour les autres) | **Généré** par `npm run geo:build -- <PAYS>` (OCHA COD-AB) |

Les fichiers **générés** ne se modifient pas à la main : un test compare chacun à ce que le script produit à partir des données versionnées de `scripts/geo/data/`. Pour changer un pays, voir [scripts/geo/README.md](../../scripts/geo/README.md) et le guide [docs/runbooks/geography-import.md](../../docs/runbooks/geography-import.md).
