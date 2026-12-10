-- Posture de sécurité après les politiques (prompt 08, CLAUDE.md section 5) : « refusé par défaut ». Ce test garde,
-- pour TOUTES les tables présentes et futures, les règles que les politiques ne doivent jamais rompre, et fige
-- la liste exacte de ce que chaque rôle de l'API peut faire : ajouter un droit d'écriture, ouvrir une lecture au
-- visiteur ou exposer une vue oblige à modifier ce test en connaissance de cause (revue de sécurité).
begin;

select plan(37);

-- ---------------------------------------------------------------------------------------------------------
-- Règles génériques
-- ---------------------------------------------------------------------------------------------------------
select is(
  (select coalesce(string_agg(c.relname, ', ' order by c.relname), '')
   from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('r', 'p') and not (c.relrowsecurity and c.relforcerowsecurity)),
  '', 'toute table du schéma public a la RLS activée ET forcée');

select is(
  (select coalesce(string_agg(schemaname || '.' || tablename || ':' || policyname, ', '), '')
   from pg_policies where schemaname in ('public', 'storage') and 'public' = any (roles)),
  '', 'aucune politique ne vise PUBLIC : chaque politique nomme ses rôles (anon, authenticated)');

select is(
  (select coalesce(string_agg(schemaname || '.' || tablename || ':' || policyname, ', '), '')
   from pg_policies where schemaname in ('public', 'storage') and cmd = 'ALL'),
  '', 'aucune politique « ALL » : SELECT, INSERT, UPDATE et DELETE sont écrites séparément');

select is(
  (select coalesce(string_agg(schemaname || '.' || tablename || ':' || policyname, ', '), '')
   from pg_policies
   where schemaname in ('public', 'storage') and cmd in ('INSERT', 'UPDATE', 'DELETE') and (qual = 'true' or with_check = 'true')),
  '', 'aucune politique d''écriture « USING (true) » ou « WITH CHECK (true) »');

select is(
  (select coalesce(string_agg(schemaname || '.' || tablename || ':' || policyname, ', '), '')
   from pg_policies where schemaname = 'public' and cmd = 'SELECT' and qual = 'true' and tablename not in
     ('countries', 'currencies', 'country_admin_levels', 'country_payment_methods', 'administrative_regions')),
  '', 'la lecture « USING (true) » est réservée aux cinq référentiels géographiques sans donnée personnelle');

select is(
  (select coalesce(string_agg(c.relname, ', ' order by c.relname), '')
   from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f')
     and (has_any_column_privilege('anon', c.oid, 'INSERT') or has_any_column_privilege('anon', c.oid, 'UPDATE')
          or has_table_privilege('anon', c.oid, 'DELETE,TRUNCATE,REFERENCES,TRIGGER'))),
  '', 'le visiteur (anon) n''a aucun privilège d''écriture, même sur une colonne');

select is(
  (select coalesce(string_agg(c.relname, ', ' order by c.relname), '')
   from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f')
     and has_table_privilege('authenticated', c.oid, 'TRUNCATE,REFERENCES,TRIGGER')),
  '', 'le compte connecté n''a ni TRUNCATE, ni REFERENCES, ni TRIGGER');

select is(
  (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
   cross join (values ('anon'), ('authenticated')) as r (rolname)
   where n.nspname = 'public' and c.relkind = 'S' and has_sequence_privilege(r.rolname, c.oid, 'USAGE,SELECT,UPDATE')),
  0, 'aucun privilège sur les séquences pour anon et authenticated');

-- Toute écriture ouverte à un client a sa politique : un privilège sans politique ne sert à rien (refusé) et trahit
-- un oubli ; une politique sans privilège est inopérante.
select is(
  (select coalesce(string_agg(c.relname || ':' || op.cmd, ', ' order by c.relname), '')
   from pg_class c join pg_namespace n on n.oid = c.relnamespace
   cross join (values ('INSERT'), ('UPDATE'), ('DELETE')) as op (cmd)
   where n.nspname = 'public' and c.relkind = 'r'
     and (case op.cmd
            when 'INSERT' then has_any_column_privilege('authenticated', c.oid, 'INSERT')
            when 'UPDATE' then has_any_column_privilege('authenticated', c.oid, 'UPDATE')
            else has_table_privilege('authenticated', c.oid, 'DELETE') end)
     and not exists (select 1 from pg_policies p
                     where p.schemaname = 'public' and p.tablename = c.relname and p.cmd = op.cmd and 'authenticated' = any (p.roles))),
  '', 'chaque privilège d''écriture du compte connecté est accompagné d''une politique de la même opération');

select is(
  (select coalesce(string_agg(p.tablename || ':' || p.cmd, ', ' order by p.tablename), '')
   from pg_policies p join pg_class c on c.relname = p.tablename and c.relnamespace = 'public'::regnamespace
   where p.schemaname = 'public' and p.cmd in ('INSERT', 'UPDATE', 'DELETE')
     and not (case p.cmd
                when 'INSERT' then has_any_column_privilege('authenticated', c.oid, 'INSERT')
                when 'UPDATE' then has_any_column_privilege('authenticated', c.oid, 'UPDATE')
                else has_table_privilege('authenticated', c.oid, 'DELETE') end)),
  '', 'chaque politique d''écriture correspond à un privilège réellement accordé');

-- ---------------------------------------------------------------------------------------------------------
-- Listes figées : ce que les rôles de l'API peuvent faire
-- ---------------------------------------------------------------------------------------------------------
select is(
  (select string_agg(c.relname, ',' order by c.relname)
   from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r'
     and (has_any_column_privilege('authenticated', c.oid, 'INSERT') or has_any_column_privilege('authenticated', c.oid, 'UPDATE')
          or has_table_privilege('authenticated', c.oid, 'DELETE'))),
  'administrative_regions,advertisements,countries,country_admin_levels,country_payment_methods,currencies,menu_categories,notifications,platform_settings,pricing_plans,profiles,restaurant_drafts,restaurant_menus,restaurant_photos,restaurants,subscriptions,user_permissions,user_roles',
  'liste exacte des tables où un compte connecté peut écrire (sous contrôle des politiques)');

select is(
  (select coalesce(string_agg(c.relname, ',' order by c.relname), '')
   from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r'
     and c.relname in ('payments', 'payment_transactions', 'refunds', 'webhook_events', 'sponsored_restaurants', 'audit_logs')
     and (has_any_column_privilege('authenticated', c.oid, 'INSERT') or has_any_column_privilege('authenticated', c.oid, 'UPDATE')
          or has_table_privilege('authenticated', c.oid, 'DELETE'))),
  '', 'paiements, transactions, remboursements, événements de prestataire, sponsorisations et journal d''audit : écriture exclusivement par le serveur');

select is(
  (select string_agg(c.relname || ':' || c.relkind::text, ',' order by c.relname)
   from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'f') and has_any_column_privilege('anon', c.oid, 'SELECT')),
  'administrative_regions:r,advertisements:r,countries:r,country_admin_levels:r,country_payment_methods:r,currencies:r,pricing_plans:r,public_menu_categories:v,public_restaurant_menus:v,public_restaurant_photos:v,public_restaurants:v',
  'liste exacte de ce que le visiteur peut lire : cinq référentiels, les tarifs, les publicités et les quatre vues publiques');

select is(
  (select string_agg(c.relname, ',' order by c.relname)
   from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'v'),
  'public_menu_categories,public_restaurant_menus,public_restaurant_photos,public_restaurants',
  'liste exacte des vues du schéma exposé');

select is(
  (select coalesce(string_agg(c.relname, ','), '')
   from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'v' and not coalesce(c.reloptions @> array['security_invoker=true'], false)),
  '', 'toute vue exposée est en security_invoker (aucune vue SECURITY DEFINER dans le schéma exposé)');

select is(
  (select coalesce(string_agg(p.proname, ',' order by p.proname), '')
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))
     and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')),
  'admin_attach_locality,admin_begin_refund,admin_create_price_version,admin_end_sponsorship,admin_find_sponsorship_candidates,admin_grant_sponsorship,admin_list_sponsorships,admin_log_export,admin_manage_subscription,admin_owner_restaurant_slugs,admin_record_refund_reference,admin_review_item,admin_set_content_block,admin_set_restaurant_status,admin_statistics,platform_public_settings,public_sitemap_restaurants,search_nearby_restaurants,search_nearby_with_sponsored,search_restaurants',
  'liste fermée des fonctions du schéma exposé exécutables par les rôles de l''API : recherche (phases 16 et 22) et administration (phases 21 et 22), aucune autre RPC');

select is(
  (select string_agg(p.proname, ',' order by p.proname)
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private'
     and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))),
  'admin_attach_locality,admin_begin_refund,admin_end_sponsorship,admin_find_sponsorship_candidates,admin_grant_sponsorship,admin_list_sponsorships,admin_log_export,admin_manage_subscription,admin_owner_restaurant_slugs,admin_record_refund_reference,admin_review_item,admin_set_content_block,admin_set_restaurant_status,admin_statistics,can_edit_restaurant,has_any_permission,has_permission,has_role,is_active_account,is_admin,is_masked_file,is_payment_owner,is_registered_file,is_restaurant_eligible,is_restaurant_owner,search_normalize,storage_restaurant_id,user_has_role',
  'liste fermée des fonctions du schéma private exécutables par les rôles de l''API');

select is(
  (select coalesce(string_agg(n.nspname || '.' || p.proname, ','), '')
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'private') and p.prosecdef
     and not coalesce(p.proconfig, array[]::text[]) @> array['search_path=""']),
  '', 'aucune fonction SECURITY DEFINER sans search_path vide');

select is(
  (select coalesce(string_agg(n.nspname || '.' || p.proname, ','), '')
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'private')
     and exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0 and a.privilege_type = 'EXECUTE')),
  '', 'aucune fonction des schémas public et private n''est exécutable par PUBLIC');

-- ---------------------------------------------------------------------------------------------------------
-- Privilèges de colonnes : ce qu'un client ne peut JAMAIS écrire
-- ---------------------------------------------------------------------------------------------------------
select is(
  (select coalesce(string_agg(t.tbl || '.' || t.col || ':' || t.op, ', ' order by t.tbl, t.col), '')
   from (values
     ('restaurants', 'owner_id', 'UPDATE'), ('restaurants', 'is_publicly_visible', 'INSERT'), ('restaurants', 'is_publicly_visible', 'UPDATE'),
     ('restaurants', 'status', 'INSERT'), ('restaurants', 'published_at', 'INSERT'), ('restaurants', 'published_at', 'UPDATE'),
     ('restaurants', 'archived_at', 'INSERT'), ('restaurants', 'archived_at', 'UPDATE'),
     ('restaurants', 'manual_locality_flagged_at', 'INSERT'), ('restaurants', 'manual_locality_flagged_at', 'UPDATE'),
     ('restaurants', 'manual_locality_reviewed_at', 'INSERT'), ('restaurants', 'manual_locality_reviewed_at', 'UPDATE'),
     ('profiles', 'id', 'UPDATE'), ('profiles', 'email', 'UPDATE'), ('profiles', 'created_at', 'UPDATE'),
     ('subscriptions', 'amount_minor', 'UPDATE'), ('subscriptions', 'currency_code', 'UPDATE'), ('subscriptions', 'payment_status', 'UPDATE'),
     ('subscriptions', 'restaurant_id', 'UPDATE'), ('subscriptions', 'last_payment_at', 'UPDATE'), ('subscriptions', 'transaction_reference', 'UPDATE'),
     ('user_roles', 'role', 'UPDATE'), ('user_roles', 'granted_by', 'INSERT'), ('user_permissions', 'granted_by', 'INSERT'),
     ('restaurant_menus', 'restaurant_id', 'UPDATE'), ('restaurant_photos', 'storage_path', 'UPDATE'),
     ('menu_categories', 'restaurant_id', 'UPDATE'), ('menu_categories', 'kind', 'UPDATE'),
     ('notifications', 'user_id', 'UPDATE'), ('notifications', 'payload', 'UPDATE'),
     ('advertisements', 'created_by', 'INSERT'), ('advertisements', 'created_by', 'UPDATE'),
     ('pricing_plans', 'amount_minor', 'UPDATE'), ('platform_settings', 'updated_by', 'INSERT'), ('platform_settings', 'key', 'UPDATE')
   ) as t (tbl, col, op)
   where has_column_privilege('authenticated', format('public.%I', t.tbl)::regclass, t.col, t.op)),
  '', 'aucune colonne réservée (propriétaire, visibilité, montants, statuts, auteurs, chemins...) n''est ouverte à l''écriture');

select is(
  (select coalesce(string_agg(t.tbl || '.' || t.col || ':' || t.op, ', ' order by t.tbl, t.col), '')
   from (values
     ('restaurants', 'name', 'INSERT'), ('restaurants', 'name', 'UPDATE'), ('restaurants', 'owner_id', 'INSERT'),
     ('restaurants', 'status', 'UPDATE'), ('profiles', 'full_name', 'UPDATE'), ('profiles', 'is_active', 'UPDATE'),
     ('restaurant_menus', 'name', 'UPDATE'), ('menu_categories', 'start_time', 'UPDATE'), ('notifications', 'read_at', 'UPDATE'),
     ('subscriptions', 'status', 'UPDATE'), ('subscriptions', 'expires_at', 'UPDATE'), ('pricing_plans', 'is_active', 'UPDATE')
   ) as t (tbl, col, op)
   where not has_column_privilege('authenticated', format('public.%I', t.tbl)::regclass, t.col, t.op)),
  '', 'les colonnes que le métier doit pouvoir écrire sont bien ouvertes (le contrôle fin revient aux politiques et aux déclencheurs)');

select is(
  (select coalesce(string_agg(t.tbl || '.' || t.col, ', '), '')
   from (values ('payment_transactions', 'payload')) as t (tbl, col)
   where has_column_privilege('authenticated', format('public.%I', t.tbl)::regclass, t.col, 'SELECT')),
  '', 'la charge utile brute des transactions n''est pas lisible par l''API');

select is(
  (select coalesce(string_agg(t.col, ', '), '')
   from (values ('status'), ('created_by'), ('updated_at')) as t (col)
   where has_column_privilege('anon', 'public.advertisements'::regclass, t.col, 'SELECT')),
  '', 'le visiteur ne lit ni le statut, ni l''auteur interne des publicités');

-- ---------------------------------------------------------------------------------------------------------
-- Une table créée demain n'est ouverte à personne (privilèges par défaut révoqués)
-- ---------------------------------------------------------------------------------------------------------
create table public.zz_table_future (id int);
select ok(
  not has_table_privilege('anon', 'public.zz_table_future', 'SELECT')
  and not has_table_privilege('authenticated', 'public.zz_table_future', 'SELECT,INSERT,UPDATE,DELETE'),
  'une table créée plus tard n''est ouverte ni à anon ni à authenticated');

-- ---------------------------------------------------------------------------------------------------------
-- Les vues publiques n'exposent aucune colonne privée
-- ---------------------------------------------------------------------------------------------------------
select is(
  (select coalesce(string_agg(table_name || '.' || column_name, ', '), '')
   from information_schema.columns
   where table_schema = 'public' and table_name like 'public\_%'
     and column_name in ('owner_id', 'status', 'is_publicly_visible', 'published_at', 'archived_at', 'email', 'user_id',
                         'manual_locality_flagged_at', 'manual_locality_reviewed_at', 'created_by', 'updated_by', 'granted_by')),
  '', 'aucune vue publique n''expose de propriétaire, de statut, de donnée de modération, d''e-mail ni d''auteur');

select is(
  (select string_agg(column_name, ',' order by ordinal_position)
   from information_schema.columns where table_schema = 'public' and table_name = 'public_restaurants'),
  'id,slug,name,description,country_id,region_id,department_id,arrondissement_id,commune_id,locality_id,neighborhood,manual_locality,phone_country_code,phone_number,latitude,longitude,timezone,primary_locale',
  'colonnes exactes de public_restaurants (liste fermée : toute nouvelle colonne publique est une décision)');

-- ---------------------------------------------------------------------------------------------------------
-- Preuves par l'usage
-- ---------------------------------------------------------------------------------------------------------
set local role anon;
select throws_ok('select * from public.profiles', '42501', null, 'anon ne peut pas lire profiles');
select throws_ok('select * from public.restaurants', '42501', null, 'anon ne peut pas lire la table restaurants (seulement les vues publiques)');
select throws_ok('select owner_id from public.public_restaurants', '42703', null, 'la vue publique n''a pas de colonne owner_id');
select lives_ok('select * from public.public_restaurants', 'anon lit la vue publique des restaurants éligibles');
select lives_ok('select * from public.countries', 'anon lit les pays');
select throws_ok('insert into public.countries (iso2) values (''ZZ'')', '42501', null, 'anon ne peut rien écrire dans les pays');
select lives_ok('select count(*) from private.visible_restaurants', 'anon lit la couche privée sous-jacente des vues publiques (autorisée, non exposée par l''API)');
select throws_ok('select private.has_role(''admin'')', '42501', null, 'anon n''exécute pas les fonctions d''identité');
reset role;

set local role authenticated;
select throws_ok('select * from public.payment_transactions', '42501', null, 'un compte connecté ne lit pas la charge utile brute des transactions (select * refusé)');
select throws_ok('insert into public.payments (restaurant_id, amount_minor, currency_code, provider_code) values (gen_random_uuid(), 1, ''XOF'', ''wave'')', '42501', null, 'un compte connecté ne crée pas de paiement');
select lives_ok('select private.has_role(''admin'')', 'un compte connecté peut appeler les fonctions d''identité utilisées par les politiques');
reset role;

select * from finish();

rollback;
