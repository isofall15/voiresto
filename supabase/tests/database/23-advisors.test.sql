-- Contrôles équivalents aux analyseurs de sécurité et de performance de Supabase (« advisors »), exécutés sur la base
-- locale à chaque suite (prompt 08, critère « aucune alerte critique des vérificateurs »). Les analyseurs officiels
-- tournent sur un projet hébergé ; leurs règles sont reproduites ici à partir de leur définition publique
-- (supabase/splinter), pour que toute régression soit détectée en local et en intégration continue :
--   0001 clés étrangères sans index, 0003 appels auth.<fonction>() non mis en cache, 0006 politiques permissives
--   multiples, 0007/0008 RLS et politiques, 0009 index en double, 0010 vue SECURITY DEFINER, 0011 chemin de
--   recherche mutable, 0013 RLS désactivée, 0014 extension dans public, 0015 user_metadata dans une politique,
--   0016/0017 vues matérialisées et tables étrangères exposées, 0023 colonnes sensibles, 0024 politiques
--   d'écriture permissives, 0025 seau public listable, 0028/0029 fonctions SECURITY DEFINER exécutables.
-- Les règles 0010, 0013, 0024, 0025, 0028 et 0029 sont aussi vérifiées en 19 et 22 ; elles sont rappelées ici pour
-- que ce fichier reflète la liste complète.
begin;

select plan(16);

-- 0013 : RLS désactivée sur une table exposée (ERREUR).
select is(
  (select coalesce(string_agg(c.relname, ', '), '') from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity),
  '', '0013 rls_disabled_in_public : aucune table exposée sans RLS');

-- 0008 : RLS activée sans aucune politique (INFO) : toutes les tables ont au moins une politique.
select is(
  (select coalesce(string_agg(c.relname, ', '), '') from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
     and not exists (select 1 from pg_policy p where p.polrelid = c.oid)),
  '', '0008 rls_enabled_no_policy : toute table a au moins une politique');

-- 0010 : vue exposée sans security_invoker (ERREUR).
select is(
  (select coalesce(string_agg(c.relname, ', '), '') from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'v' and not coalesce(c.reloptions @> array['security_invoker=true'], false)),
  '', '0010 security_definer_view : aucune vue exposée sans security_invoker');

-- 0011 : fonction exposée sans search_path fixé (WARN).
select is(
  (select coalesce(string_agg(p.proname, ', '), '') from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
     and not coalesce(p.proconfig, array[]::text[]) @> array['search_path=""']),
  '', '0011 function_search_path_mutable : aucune fonction du schéma exposé sans search_path vide');
select is(
  (select coalesce(string_agg(p.proname, ', '), '') from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private' and p.prokind = 'f'
     and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
     and not exists (select 1 from unnest(coalesce(p.proconfig, array[]::text[])) as c (setting) where c.setting like 'search_path=%')),
  '', '0011 (étendu) : toute fonction du schéma private fixe aussi son search_path');

-- 0003 : appel auth.<fonction>() ou current_setting() évalué pour chaque ligne (WARN, performance).
select is(
  (select coalesce(string_agg(tablename || '.' || policyname, ', '), '') from pg_policies
   where schemaname = 'public'
     and ((qual like '%auth.uid()%' and lower(qual) not like '%select auth.uid()%')
       or (qual like '%auth.jwt()%' and lower(qual) not like '%select auth.jwt()%')
       or (qual like '%auth.role()%' and lower(qual) not like '%select auth.role()%')
       or (qual like '%current\_setting(%)%' and lower(qual) not like '%select current\_setting(%)%')
       or (with_check like '%auth.uid()%' and lower(with_check) not like '%select auth.uid()%')
       or (with_check like '%auth.jwt()%' and lower(with_check) not like '%select auth.jwt()%')
       or (with_check like '%auth.role()%' and lower(with_check) not like '%select auth.role()%')
       or (with_check like '%current\_setting(%)%' and lower(with_check) not like '%select current\_setting(%)%'))),
  '', '0003 auth_rls_initplan : les appels d''identité sont écrits « (select auth.uid()) » (évalués une fois par requête)');

-- 0006 : plusieurs politiques permissives pour le même rôle et la même opération (WARN, performance).
select is(
  (select coalesce(string_agg(t.k, '; '), '')
   from (
     select c.relname || ':' || r.rolname || ':' || act.cmd as k
     from pg_policy po
     join pg_class c on c.oid = po.polrelid
     join pg_namespace n on n.oid = c.relnamespace
     join pg_roles r on po.polroles @> array[r.oid] or po.polroles = array[0::oid]
     cross join lateral unnest(case po.polcmd
         when 'r' then array['SELECT'] when 'a' then array['INSERT'] when 'w' then array['UPDATE']
         when 'd' then array['DELETE'] else array['SELECT', 'INSERT', 'UPDATE', 'DELETE'] end) as act (cmd)
     where n.nspname = 'public' and c.relkind = 'r' and po.polpermissive and not r.rolbypassrls
       and r.rolname not like 'pg\_%' and r.rolname not like 'supabase%admin'
     group by c.relname, r.rolname, act.cmd
     having count(*) > 1
   ) as t),
  '', '0006 multiple_permissive_policies : une seule politique permissive par table, rôle et opération');

-- 0001 : clé étrangère sans index couvrant (INFO, performance).
select is(
  (select coalesce(string_agg(c.conrelid::regclass::text || '.' || c.conname, ', '), '')
   from pg_constraint c join pg_namespace n on n.oid = c.connamespace
   where c.contype = 'f' and n.nspname = 'public'
     and not exists (
       select 1 from pg_index i
       where i.indrelid = c.conrelid and i.indisvalid
         and (string_to_array(i.indkey::text, ' ')::smallint[])[1:cardinality(c.conkey)] @> c.conkey)),
  '', '0001 unindexed_foreign_keys : toute clé étrangère est couverte par un index');

-- 0009 : index en double (WARN, performance).
select is(
  (select coalesce(string_agg(t.k, '; '), '')
   from (select tablename || ':' || string_agg(indexname, ',') as k from pg_indexes
         where schemaname = 'public' group by tablename, replace(indexdef, indexname, '') having count(*) > 1) as t),
  '', '0009 duplicate_index : aucun index en double');

-- 0014 : extension installée dans le schéma public (WARN).
select is(
  (select coalesce(string_agg(e.extname, ', '), '') from pg_extension e join pg_namespace n on n.oid = e.extnamespace
   where n.nspname = 'public'),
  '', '0014 extension_in_public : aucune extension dans le schéma exposé');

-- 0015 : politique qui lit user_metadata, modifiable par l'utilisateur (ERREUR).
select is(
  (select coalesce(string_agg(schemaname || '.' || tablename || ':' || policyname, ', '), '') from pg_policies
   where schemaname in ('public', 'storage') and (coalesce(qual, '') ilike '%user_metadata%' or coalesce(with_check, '') ilike '%user_metadata%')),
  '', '0015 rls_references_user_metadata : aucune politique ne lit user_metadata');

-- 0016 / 0017 : vue matérialisée ou table étrangère exposée par l'API (WARN).
select is(
  (select coalesce(string_agg(c.relname, ', '), '') from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('m', 'f')),
  '', '0016 et 0017 : aucune vue matérialisée ni table étrangère dans le schéma exposé');

-- 0023 : colonne au nom sensible dans une relation lisible par l'API (ERREUR si sans RLS ; ici, contrôle étendu).
select is(
  (select coalesce(string_agg(c.relname || '.' || a.attname, ', '), '')
   from pg_class c join pg_namespace n on n.oid = c.relnamespace
   join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
   where n.nspname = 'public' and c.relkind in ('r', 'v')
     and (has_table_privilege('anon', c.oid, 'SELECT') or has_table_privilege('authenticated', c.oid, 'SELECT'))
     and replace(lower(a.attname), '-', '_') in ('password', 'passwd', 'secret', 'secret_key', 'private_key', 'api_key', 'apikey',
       'token', 'access_token', 'refresh_token', 'session_token', 'otp', 'ssn', 'card_number', 'cvv', 'iban', 'account_number')),
  '', '0023 sensitive_columns_exposed : aucune colonne au nom sensible lisible en table entière par l''API');

-- 0024 : politique d'écriture toujours vraie (WARN).
select is(
  (select coalesce(string_agg(schemaname || '.' || tablename || ':' || policyname, ', '), '') from pg_policies
   where schemaname in ('public', 'storage') and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL') and (qual = 'true' or with_check = 'true')),
  '', '0024 rls_policy_always_true : aucune politique d''écriture toujours vraie');

-- 0025 : seau public qui autorise la liste de ses fichiers (WARN).
select is(
  (select count(*)::int from storage.buckets where public), 0,
  '0025 public_bucket_allows_listing : aucun seau public');

-- 0028 / 0029 : fonction SECURITY DEFINER du schéma exposé exécutable par anon ou authenticated (WARN).
select is(
  (select coalesce(string_agg(p.proname, ', '), '') from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prosecdef
     and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))),
  '', '0028 et 0029 : aucune fonction SECURITY DEFINER exposée n''est exécutable par anon ou authenticated');

select * from finish();

rollback;
