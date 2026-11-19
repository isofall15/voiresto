-- Privilèges par défaut : retirer à « anon » et « authenticated » tout accès automatique au schéma public.
--
-- But : par défaut, Supabase accorde à anon et authenticated tous les droits sur chaque table, séquence et
-- fonction créée dans le schéma public (vérifié dans pg_default_acl). Avec la RLS, ces droits ne suffisent pas à
-- lire une ligne, mais ils exposent la structure et laissent un oubli de politique devenir une faille. On
-- inverse le principe : aucun droit par défaut ; chaque droit est accordé explicitement, table par table et
-- colonne par colonne, par la migration qui en a besoin (politiques de l'API : prompt 08).
--
-- Cette migration passe AVANT la création de toute table, pour qu'aucune table ne reçoive jamais de droits par
-- défaut. Elle concerne les objets créés par le rôle « postgres », qui exécute les migrations.
-- Le rôle « service_role » (clé secrète, serveur uniquement) conserve ses droits : il contourne la RLS.

-- 1. Objets futurs du schéma public.
alter default privileges for role postgres in schema public
  revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke all on functions from anon, authenticated;

-- 2. Fonctions futures, dans tous les schémas : PostgreSQL accorde EXECUTE à PUBLIC par défaut. On le retire :
--    une fonction n'est exécutable que par les rôles qui en reçoivent le droit explicitement.
alter default privileges for role postgres revoke execute on functions from public;

-- 3. Objets déjà présents dans le schéma public.
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from anon, authenticated;

-- 4. Le rôle serveur garde un accès explicite aux objets futurs du schéma public.
alter default privileges for role postgres in schema public
  grant all on tables to service_role;
alter default privileges for role postgres in schema public
  grant all on sequences to service_role;
alter default privileges for role postgres in schema public
  grant execute on functions to service_role;
