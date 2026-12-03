-- Contrôle en LECTURE SEULE d'une base hébergée après la migration de la gestion par l'administration (phase 21). Aucune
-- écriture, aucune donnée personnelle. Lancement :
--   npx supabase db query --remote=<référence> --read-only --file scripts/admin/hosted-check-management.sql
-- Chaque ligne doit afficher « ok ».
with fonctions (nom) as (
  values ('admin_set_restaurant_status'), ('admin_review_item'), ('admin_attach_locality'), ('admin_set_content_block'),
         ('admin_manage_subscription'), ('admin_begin_refund'), ('admin_record_refund_reference'),
         ('admin_owner_restaurant_slugs'), ('admin_statistics'), ('admin_log_export')
)
select 'migration 20261204100000 appliquée' as controle,
       case when exists (select 1 from supabase_migrations.schema_migrations where version = '20261204100000')
            then 'ok' else 'ECHEC' end as resultat
union all
select 'dix portes publiques, sans droits propres, fermées aux visiteurs',
       case when (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  join fonctions f on f.nom = p.proname
                  where n.nspname = 'public' and not p.prosecdef
                    and not has_function_privilege('anon', p.oid, 'EXECUTE')
                    and has_function_privilege('authenticated', p.oid, 'EXECUTE')) = 10
            then 'ok' else 'ECHEC' end
union all
select 'dix corps privés, protégés, chemin de recherche vide',
       case when (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  join fonctions f on f.nom = p.proname
                  where n.nspname = 'private' and p.prosecdef
                    and p.proconfig @> array['search_path=""']
                    and not has_function_privilege('anon', p.oid, 'EXECUTE')) = 10
            then 'ok' else 'ECHEC' end
union all
select 'permission d''export : présente et donnée au superadministrateur',
       case when exists (select 1 from public.role_permissions
                         where role = 'superadmin' and permission_code = 'exports:create')
                 and (select count(*) from public.permissions) = 26
            then 'ok' else 'ECHEC' end
union all
select 'les huit nouvelles colonnes',
       case when (select count(*) from information_schema.columns
                  where table_schema = 'public' and (table_name, column_name) in (
                    ('restaurants', 'deactivated_by_admin_at'), ('restaurants', 'reviewed_at'),
                    ('restaurants', 'description_reviewed_at'), ('restaurants', 'description_hidden_at'),
                    ('restaurant_photos', 'reviewed_at'), ('restaurant_photos', 'hidden_at'),
                    ('menu_categories', 'blocked_at'), ('restaurant_menus', 'blocked_at'))) = 8
            then 'ok' else 'ECHEC' end
union all
select 'les deux nouveaux déclencheurs',
       case when (select count(*) from pg_trigger t where not t.tgisinternal and t.tgenabled <> 'D'
                    and t.tgname in ('restaurants_b_moderation', 'profiles_y_sync_visibility')) = 2
            then 'ok' else 'ECHEC' end
union all
select 'aucun restaurant visible d''un compte suspendu',
       case when not exists (select 1 from public.restaurants r join public.profiles p on p.id = r.owner_id
                             where r.is_publicly_visible and not p.is_active)
            then 'ok' else 'ECHEC' end
union all
select 'les fichiers masqués ne sont plus lisibles (deux politiques de stockage)',
       case when (select count(*) from pg_policies
                  where schemaname = 'storage' and tablename = 'objects'
                    and policyname in ('storage_photos_select_public', 'storage_photos_select_authenticated')
                    and qual like '%is_masked_file%') = 2
            then 'ok' else 'ECHEC' end
union all
select 'aucune table publique sans RLS',
       case when not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                             where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity
                               and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e'))
            then 'ok' else 'ECHEC' end;
