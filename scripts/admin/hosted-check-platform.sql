-- Contrôle en LECTURE SEULE d'une base hébergée après les migrations de la phase 22 (publicités, mises en avant, paramètres,
-- tarifs). Aucune écriture, aucune donnée personnelle. Lancement :
--   npx supabase db query --remote=<référence> --read-only --file scripts/admin/hosted-check-platform.sql
-- Chaque ligne doit afficher « ok ».
with portes (nom) as (
  values ('platform_public_settings'), ('admin_create_price_version'), ('admin_grant_sponsorship'), ('admin_end_sponsorship'),
         ('admin_list_sponsorships'), ('admin_find_sponsorship_candidates'), ('search_nearby_with_sponsored')
),
services (nom) as (
  values ('begin_sponsorship_payment'), ('process_payment_webhook'), ('expire_due_sponsorships')
)
select 'migrations 20261204120000 et 20261204130000 appliquées' as controle,
       case when (select count(*) from supabase_migrations.schema_migrations
                  where version in ('20261204120000', '20261204130000')) = 2
            then 'ok' else 'ECHEC' end as resultat
union all
select 'sept fonctions de la phase 22 présentes',
       case when (select count(distinct p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  join portes f on f.nom = p.proname where n.nspname = 'public') = 7
            then 'ok' else 'ECHEC' end
union all
select 'fonctions d''administration fermées aux visiteurs',
       case when not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                             where n.nspname = 'public' and p.proname like 'admin\_%'
                               and has_function_privilege('anon', p.oid, 'EXECUTE'))
            then 'ok' else 'ECHEC' end
union all
select 'paiements et expiration réservés au serveur',
       case when (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  join services f on f.nom = p.proname
                  where n.nspname = 'public'
                    and not has_function_privilege('anon', p.oid, 'EXECUTE')
                    and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                    and has_function_privilege('service_role', p.oid, 'EXECUTE')) = 3
            then 'ok' else 'ECHEC' end
union all
select 'ancien traitement des paiements rangé, fermé à tous les rôles de l''API',
       case when exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                         where n.nspname = 'private' and p.proname = 'process_subscription_webhook'
                           and not has_function_privilege('anon', p.oid, 'EXECUTE')
                           and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                           and not has_function_privilege('service_role', p.oid, 'EXECUTE'))
            then 'ok' else 'ECHEC' end
union all
select 'les dix nouveaux déclencheurs',
       case when (select count(*) from pg_trigger t where not t.tgisinternal and t.tgenabled <> 'D'
                    and t.tgname in ('countries_z_audit', 'currencies_z_audit', 'country_admin_levels_z_audit',
                                     'administrative_regions_z_audit', 'country_payment_methods_z_audit',
                                     'pricing_plans_z_audit', 'advertisements_z_audit', 'platform_settings_z_audit',
                                     'platform_settings_b_validate')) = 9
                 and exists (select 1 from pg_trigger t where not t.tgisinternal and t.tgenabled <> 'D'
                               and t.tgname = 'payments_z_cancel_refunded_sponsorship')
            then 'ok' else 'ECHEC' end
union all
select 'images de publicité : espace privé, 512 Kio, WebP ou JPEG',
       case when exists (select 1 from storage.buckets
                         where id = 'ad-images' and not public and file_size_limit = 524288
                           and allowed_mime_types @> array['image/webp', 'image/jpeg']
                           and array_length(allowed_mime_types, 1) = 2)
            then 'ok' else 'ECHEC' end
union all
select 'images de publicité : quatre règles d''accès',
       case when (select count(*) from pg_policies
                  where schemaname = 'storage' and tablename = 'objects'
                    and policyname in ('storage_ads_select_live', 'storage_ads_select_manager',
                                       'storage_ads_insert_manager', 'storage_ads_delete_manager')) = 4
            then 'ok' else 'ECHEC' end
union all
select 'les deux colonnes de la mise en avant offerte',
       case when (select count(*) from information_schema.columns
                  where table_schema = 'public' and table_name = 'sponsored_restaurants'
                    and column_name in ('offered_by', 'offered_at')) = 2
            then 'ok' else 'ECHEC' end
union all
select 'douze prix d''abonnement toujours actifs',
       case when (select count(*) from public.pricing_plans
                  where is_active and plan_code = 'restaurant_base') = 12
            then 'ok' else 'ECHEC' end
union all
select 'aucune table publique sans RLS',
       case when not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                             where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity
                               and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e'))
            then 'ok' else 'ECHEC' end;
