-- Retrait de l'index trigramme sur le nom BRUT des restaurants (phase 16, décision du 23/11/2026).
--
-- Pourquoi : depuis la migration 20261123160000, toute recherche par nom passe par l'index trigramme du nom NORMALISÉ (minuscules, sans
-- accents : restaurants_name_search_trgm_idx). L'index sur le nom brut (restaurants_name_trgm_idx, migration 20261119220100) ne sert plus
-- à aucune requête : il coûterait pour rien
--   - de l'espace : 32 Mo par million de restaurants, à garder en mémoire pour être utile ;
--   - de la vitesse d'écriture : un index GIN est l'un des plus coûteux à maintenir, à chaque création et chaque renommage ;
-- et sa présence ne protège de rien (aucune donnée, aucun droit).
--
-- Avenir : une recherche par nom dans l'espace d'administration (phase 20) utilisera la même expression,
-- `private.search_normalize(name)`, couverte par l'index restaurants_name_search_trgm_idx. Réversible : l'index se recrée par
-- `create index restaurants_name_trgm_idx on public.restaurants using gin (name extensions.gin_trgm_ops);` (quelques secondes pour
-- un million de lignes).

drop index if exists public.restaurants_name_trgm_idx;
