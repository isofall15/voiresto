-- Contrôle en LECTURE SEULE d'une base hébergée après la migration de la phase 24 (plan de site). Aucune écriture, aucune
-- donnée personnelle. Lancement :
--   npx supabase db query --remote=<référence> --read-only --file scripts/admin/hosted-check-seo.sql
-- Chaque ligne doit afficher « ok ».
select 'migration 20261204170000 appliquée' as controle,
       case when exists (select 1 from supabase_migrations.schema_migrations where version = '20261204170000')
            then 'ok' else 'ECHEC' end as resultat
union all
select 'vue privée : identifiant d''URL et date seulement',
       case when (select string_agg(a.attname, ',' order by a.attnum) from pg_attribute as a
                  where a.attrelid = to_regclass('private.sitemap_restaurants') and a.attnum > 0) = 'slug,last_modified'
            then 'ok' else 'ECHEC' end
union all
select 'vue privée : aucune écriture pour un visiteur ni un compte connecté',
       case when not has_table_privilege('anon', 'private.sitemap_restaurants', 'insert, update, delete')
             and not has_table_privilege('authenticated', 'private.sitemap_restaurants', 'insert, update, delete')
            then 'ok' else 'ECHEC' end
union all
select 'fonction : droits de l''appelant et chemin de recherche vide',
       case when (select not p.prosecdef and p.proconfig::text like '%search_path=%' from pg_proc as p
                  where p.oid = to_regprocedure('public.public_sitemap_restaurants(integer, integer)'))
            then 'ok' else 'ECHEC' end
union all
select 'fonction : appelable par un visiteur et un compte connecté',
       case when has_function_privilege('anon', 'public.public_sitemap_restaurants(integer, integer)', 'execute')
             and has_function_privilege('authenticated', 'public.public_sitemap_restaurants(integer, integer)', 'execute')
            then 'ok' else 'ECHEC' end
union all
-- La fonction n'est pas appelée ici : le compte de lecture n'a pas le droit de l'exécuter (réservée au visiteur et aux comptes
-- connectés). La vue qu'elle lit est comparée à la liste des restaurants visibles.
select 'liste : autant de restaurants que de restaurants visibles',
       case when (select count(*) from private.sitemap_restaurants) = (select count(*) from private.visible_restaurants)
            then 'ok' else 'ECHEC' end;
