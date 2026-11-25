-- Contrôle en LECTURE SEULE d'une base hébergée après la migration de l'expiration automatique (phase 19). Aucune écriture, aucune
-- donnée personnelle. Lancement : npx supabase db query --remote=<référence> --read-only --file scripts/cron/hosted-check.sql
-- Chaque ligne doit afficher « ok ».
select 'migration 20261125100000 appliquée' as controle,
       case when exists (select 1 from supabase_migrations.schema_migrations where version = '20261125100000') then 'ok' else 'ECHEC' end as resultat
union all
select 'les six fonctions de la tâche : service_role seulement',
       case when (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'public'
                    and p.proname in ('expire_due_subscriptions', 'enqueue_expiry_reminders', 'claim_pending_emails', 'mark_email_delivery', 'start_scheduled_job_run', 'finish_scheduled_job_run')
                    and has_function_privilege('service_role', p.oid, 'EXECUTE')
                    and not has_function_privilege('anon', p.oid, 'EXECUTE')
                    and not has_function_privilege('authenticated', p.oid, 'EXECUTE')) = 6
            then 'ok' else 'ECHEC' end
union all
select 'begin_subscription_payment : service_role seulement',
       case when has_function_privilege('service_role', 'public.begin_subscription_payment(uuid, text, public.payment_method, uuid, integer, text)', 'EXECUTE')
             and not has_function_privilege('anon', 'public.begin_subscription_payment(uuid, text, public.payment_method, uuid, integer, text)', 'EXECUTE')
             and not has_function_privilege('authenticated', 'public.begin_subscription_payment(uuid, text, public.payment_method, uuid, integer, text)', 'EXECUTE')
            then 'ok' else 'ECHEC' end
union all
select 'begin_subscription_payment accepte un restaurant désactivé par l''expiration',
       case when exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                         where n.nspname = 'public' and p.proname = 'begin_subscription_payment' and p.prosrc like '%inactive%expired%')
            then 'ok' else 'ECHEC' end
union all
select 'scheduled_job_runs : RLS activée et forcée',
       case when exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                         where n.nspname = 'public' and c.relname = 'scheduled_job_runs' and c.relrowsecurity and c.relforcerowsecurity)
            then 'ok' else 'ECHEC' end
union all
select 'scheduled_job_runs : lecture réservée à audit:read (une seule politique, aucune écriture client)',
       case when (select count(*) from pg_policies where schemaname = 'public' and tablename = 'scheduled_job_runs') = 1
             and not has_table_privilege('anon', 'public.scheduled_job_runs', 'SELECT')
             and not has_table_privilege('authenticated', 'public.scheduled_job_runs', 'INSERT')
             and not has_table_privilege('authenticated', 'public.scheduled_job_runs', 'UPDATE')
             and not has_table_privilege('authenticated', 'public.scheduled_job_runs', 'DELETE')
            then 'ok' else 'ECHEC' end
union all
select 'notifications : quatre colonnes d''envoi présentes',
       case when (select count(*) from information_schema.columns
                  where table_schema = 'public' and table_name = 'notifications'
                    and column_name in ('sent_at', 'delivery_attempts', 'next_attempt_at', 'delivery_error')) = 4
            then 'ok' else 'ECHEC' end
union all
select 'notifications : un utilisateur ne modifie que read_at',
       case when not has_column_privilege('authenticated', 'public.notifications', 'sent_at', 'UPDATE')
             and not has_column_privilege('authenticated', 'public.notifications', 'delivery_error', 'UPDATE')
             and not has_column_privilege('authenticated', 'public.notifications', 'type', 'UPDATE')
             and has_column_privilege('authenticated', 'public.notifications', 'read_at', 'UPDATE')
            then 'ok' else 'ECHEC' end
union all
select 'déclencheur de réactivation au renouvellement',
       case when exists (select 1 from pg_trigger t where t.tgname = 'subscriptions_c_reactivate_restaurant' and not t.tgisinternal)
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
select 'aucune table de public sans RLS activée et forcée',
       case when not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                             where n.nspname = 'public' and c.relkind = 'r' and not (c.relrowsecurity and c.relforcerowsecurity))
            then 'ok' else 'ECHEC' end;
