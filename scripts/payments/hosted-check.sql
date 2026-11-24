-- Contrôle en LECTURE SEULE d'une base hébergée après la migration des paiements (phase 18). Aucune écriture, aucune donnée
-- personnelle. Lancement : npx supabase db query --remote=<référence> --file scripts/payments/hosted-check.sql
-- Chaque ligne doit afficher « ok ».
select 'migration 20261124120000 appliquée' as controle,
       case when exists (select 1 from supabase_migrations.schema_migrations where version = '20261124120000') then 'ok' else 'ECHEC' end as resultat
union all
select 'migration 20261124100000 (phase 17) appliquée',
       case when exists (select 1 from supabase_migrations.schema_migrations where version = '20261124100000') then 'ok' else 'ECHEC' end
union all
select 'begin_subscription_payment : service_role seulement',
       case when has_function_privilege('service_role', 'public.begin_subscription_payment(uuid, text, public.payment_method, uuid, integer, text)', 'EXECUTE')
             and not has_function_privilege('anon', 'public.begin_subscription_payment(uuid, text, public.payment_method, uuid, integer, text)', 'EXECUTE')
             and not has_function_privilege('authenticated', 'public.begin_subscription_payment(uuid, text, public.payment_method, uuid, integer, text)', 'EXECUTE')
            then 'ok' else 'ECHEC' end
union all
select 'process_payment_webhook : service_role seulement',
       case when has_function_privilege('service_role', 'public.process_payment_webhook(text, text, text, text, jsonb, text, bigint, text, text, text)', 'EXECUTE')
             and not has_function_privilege('anon', 'public.process_payment_webhook(text, text, text, text, jsonb, text, bigint, text, text, text)', 'EXECUTE')
             and not has_function_privilege('authenticated', 'public.process_payment_webhook(text, text, text, text, jsonb, text, bigint, text, text, text)', 'EXECUTE')
            then 'ok' else 'ECHEC' end
union all
select 'liste fermée des fonctions exposées (recherche seulement)',
       case when (select string_agg(p.proname, ',' order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'public' and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))
                    and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')) = 'search_nearby_restaurants,search_restaurants'
            then 'ok' else 'ECHEC' end
union all
select 'aucune fonction SECURITY DEFINER sans search_path vide',
       case when not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                             where n.nspname in ('public', 'private') and p.prosecdef and not coalesce(p.proconfig, array[]::text[]) @> array['search_path=""'])
            then 'ok' else 'ECHEC' end
union all
select 'tables de paiement : RLS activée et forcée',
       case when (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
                  where n.nspname = 'public' and c.relname in ('payments', 'payment_transactions', 'webhook_events', 'refunds', 'subscriptions')
                    and c.relrowsecurity and c.relforcerowsecurity) = 5 then 'ok' else 'ECHEC' end
union all
select 'machines d''états présentes (private.subscription_next_status et payment_next_status)',
       case when (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'private' and p.proname in ('subscription_next_status', 'payment_next_status') and (p.prosrc like '%payment_succeeded%' or p.prosrc like '%refund_full%')) = 2
            then 'ok' else 'ECHEC' end;
