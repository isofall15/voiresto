-- Contrôle en LECTURE SEULE d'une base hébergée après la migration de l'espace d'administration (phase 20). Aucune écriture,
-- aucune donnée personnelle. Lancement : npx supabase db query --remote=<référence> --read-only --file scripts/admin/hosted-check.sql
-- Chaque ligne doit afficher « ok ».
select 'migration 20261203100000 appliquée' as controle,
       case when exists (select 1 from supabase_migrations.schema_migrations where version = '20261203100000') then 'ok' else 'ECHEC' end as resultat
union all
select 'admin_session_ok : présente, sans exécution pour anon ni authenticated',
       case when exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                         where n.nspname = 'private' and p.proname = 'admin_session_ok' and p.prosecdef
                           and not has_function_privilege('anon', p.oid, 'EXECUTE')
                           and not has_function_privilege('authenticated', p.oid, 'EXECUTE'))
            then 'ok' else 'ECHEC' end
union all
select 'has_role et has_permission exigent le second facteur',
       case when (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'private' and p.proname in ('has_role', 'has_permission')
                    and p.prosrc like '%admin_session_ok%') = 2
            then 'ok' else 'ECHEC' end
union all
select 'le propriétaire de la fonction peut lire les seconds facteurs',
       case when exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                         where n.nspname = 'private' and p.proname = 'admin_session_ok'
                           and has_schema_privilege(pg_get_userbyid(p.proowner), 'auth', 'USAGE')
                           and has_table_privilege(pg_get_userbyid(p.proowner), 'auth.mfa_factors', 'SELECT'))
            then 'ok' else 'ECHEC' end
union all
select 'les trois déclencheurs de traçabilité',
       case when (select count(*) from pg_trigger t where not t.tgisinternal and t.tgenabled <> 'D'
                    and t.tgname in ('user_roles_z_audit', 'user_permissions_z_audit', 'profiles_z_audit_state')) = 3
            then 'ok' else 'ECHEC' end
union all
select 'les deux index des listes d''administration',
       case when (select count(*) from pg_indexes
                  where schemaname = 'public' and indexname in ('profiles_created_at_idx', 'audit_logs_action_occurred_idx')) = 2
            then 'ok' else 'ECHEC' end;
