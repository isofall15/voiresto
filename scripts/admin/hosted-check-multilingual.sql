-- Contrôle en LECTURE SEULE d'une base hébergée après la migration de la phase 23 (multilinguisme). Aucune écriture, aucune
-- donnée personnelle. Lancement :
--   npx supabase db query --remote=<référence> --read-only --file scripts/admin/hosted-check-multilingual.sql
-- Chaque ligne doit afficher « ok ».
with tables (nom) as (values ('public.restaurant_translations'), ('public.menu_translations'))
select 'migration 20261204150000 appliquée' as controle,
       case when exists (select 1 from supabase_migrations.schema_migrations where version = '20261204150000')
            then 'ok' else 'ECHEC' end as resultat
union all
select 'langue des textes : obligatoire, français par défaut',
       case when exists (select 1 from information_schema.columns
                         where table_schema = 'public' and table_name = 'restaurants' and column_name = 'primary_locale'
                           and is_nullable = 'NO' and column_default like '''fr''%')
            then 'ok' else 'ECHEC' end
union all
select 'langue des textes : liste fermée',
       case when exists (select 1 from pg_constraint where conname = 'restaurants_primary_locale_check')
            then 'ok' else 'ECHEC' end
union all
select 'langue des textes : modifiable par un compte connecté, pas par un visiteur',
       case when has_column_privilege('authenticated', 'public.restaurants', 'primary_locale', 'update')
             and not has_column_privilege('anon', 'public.restaurants', 'primary_locale', 'update')
            then 'ok' else 'ECHEC' end
union all
select 'traductions : RLS activée et forcée sur les deux tables',
       case when (select count(*) from tables as t join pg_class as c on c.oid = to_regclass(t.nom)
                  where c.relrowsecurity and c.relforcerowsecurity) = 2
            then 'ok' else 'ECHEC' end
union all
select 'traductions : aucune écriture pour un client, rien pour le visiteur',
       case when not exists (
              select 1 from tables as t
              where has_table_privilege('anon', t.nom, 'select, insert, update, delete')
                 or has_table_privilege('authenticated', t.nom, 'insert, update, delete')
                 or not has_table_privilege('authenticated', t.nom, 'select'))
            then 'ok' else 'ECHEC' end
union all
select 'traductions : les deux politiques de lecture',
       case when (select count(*) from pg_policies
                  where policyname in ('restaurant_translations_select_own_or_admin', 'menu_translations_select_own_or_admin')
                    and cmd = 'SELECT') = 2
            then 'ok' else 'ECHEC' end
union all
select 'vue publique : la langue des textes en dernière colonne, droits de l’appelant conservés',
       case when (select column_name from information_schema.columns
                  where table_schema = 'public' and table_name = 'public_restaurants'
                  order by ordinal_position desc limit 1) = 'primary_locale'
             and (select reloptions::text from pg_class where oid = 'public.public_restaurants'::regclass)
                 like '%security_invoker=true%'
            then 'ok' else 'ECHEC' end
union all
select 'inscription : la langue des écrans est enregistrée',
       case when pg_get_functiondef('private.handle_new_user()'::regprocedure) like '%preferred_locale%'
             and not has_function_privilege('anon', 'private.handle_new_user()', 'execute')
            then 'ok' else 'ECHEC' end;
