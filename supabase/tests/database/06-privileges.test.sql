-- Posture de sécurité : RLS forcée, privilèges par défaut révoqués, rôle serveur, accès par l'usage.
--
-- Historique : en phase 6, ce test affirmait « aucune politique, aucun privilège pour anon et authenticated » et
-- annonçait que le prompt 08 le « compléterait par table, jamais affaibli ». La phase 8 ouvre volontairement des
-- droits explicites : les trois assertions qui figeaient l'état « sans politique » (2, 3 et 5) sont REMPLACÉES par
-- des assertions de même intention, plus strictes, formulées pour l'état « refusé par défaut avec droits
-- explicites » ; deux preuves par l'usage (11 et 13) visent désormais une table restée fermée. La liste exacte des
-- droits de chaque rôle est figée dans 22-rls-posture.test.sql ; la matrice complète des accès (tables, opérations,
-- identités) est dans 14 à 21.
begin;

select plan(14);

-- RLS forcée, générique : échoue pour toute table du schéma public qui ne l'est pas.
select is(
  (
    select coalesce(string_agg(c.relname, ', ' order by c.relname), '')
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relforcerowsecurity
  ),
  '',
  'toute table du schéma public a la RLS FORCÉE (liste des tables fautives : vide)'
);

-- Remplace « aucune politique à ce stade » : refusé par défaut. Un privilège accordé à un rôle de l'API sans
-- politique pour ce rôle ne donnerait rien (accès refusé) : c'est un oubli, que ce test révèle.
select is(
  (
    select coalesce(string_agg(r.rolname || ':' || c.relname, ', ' order by c.relname), '')
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    cross join (values ('anon'), ('authenticated')) as r (rolname)
    where n.nspname = 'public' and c.relkind = 'r'
      and has_any_column_privilege(r.rolname, c.oid, 'SELECT')
      and not exists (
        select 1 from pg_policies p
        where p.schemaname = 'public' and p.tablename = c.relname and p.cmd = 'SELECT' and r.rolname = any (p.roles)
      )
  ),
  '',
  'refusé par défaut : tout droit de lecture d''un rôle de l''API sur une table s''accompagne d''une politique SELECT pour ce rôle'
);

-- Remplace « aucun privilège sur les tables » : seules les relations de la liste de lecture publique sont ouvertes
-- au visiteur ; le reste reste fermé.
select is(
  (
    select coalesce(string_agg(c.relname, ', ' order by c.relname), '')
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f')
      and has_any_column_privilege('anon', c.oid, 'SELECT')
      and c.relname not in (
        'countries', 'currencies', 'country_admin_levels', 'country_payment_methods', 'administrative_regions',
        'pricing_plans', 'advertisements',
        'public_restaurants', 'public_restaurant_photos', 'public_menu_categories', 'public_restaurant_menus'
      )
  ),
  '',
  'le visiteur ne lit que les référentiels, les tarifs, les publicités et les vues publiques ; tout le reste est fermé'
);
select is(
  (
    select count(*)::int
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    cross join (values ('anon'), ('authenticated')) as r (rolname)
    where n.nspname = 'public' and c.relkind = 'S'
      and has_sequence_privilege(r.rolname, c.oid, 'USAGE,SELECT,UPDATE')
  ),
  0,
  'anon et authenticated n''ont aucun privilège sur les séquences du schéma public'
);
-- Remplace « aucune fonction exécutable » : seules les fonctions de RECHERCHE (phase 16) et d'ADMINISTRATION (phase 21, refusées
-- aux visiteurs : voir 35) sont dans public, toutes en SECURITY INVOKER ;
-- les fonctions d'aide sont dans private. Liste FERMÉE : toute autre fonction exécutable par les rôles de l'API fait échouer le test.
select is(
  (
    select coalesce(string_agg(distinct p.proname, ',' order by p.proname), '')
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    cross join (values ('anon'), ('authenticated')) as r (rolname)
    where n.nspname = 'public' and has_function_privilege(r.rolname, p.oid, 'EXECUTE')
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  ),
  -- Phase 22 : + tarifs et mises en avant (administration), réglages publics et recherche avec la place sponsorisée.
  -- Phase 24 : + la liste des restaurants du plan de site (voir 39 : restaurants éligibles seulement, deux données publiques).
  'admin_attach_locality,admin_begin_refund,admin_create_price_version,admin_end_sponsorship,admin_find_sponsorship_candidates,admin_grant_sponsorship,admin_list_sponsorships,admin_log_export,admin_manage_subscription,admin_owner_restaurant_slugs,admin_record_refund_reference,admin_review_item,admin_set_content_block,admin_set_restaurant_status,admin_statistics,platform_public_settings,public_sitemap_restaurants,search_nearby_restaurants,search_nearby_with_sponsored,search_restaurants',
  'liste fermée des fonctions du schéma public exécutables : recherche publique, et administration pour les comptes connectés'
);

-- Les privilèges PAR DÉFAUT sont révoqués : un objet futur n'est pas exposé. On le prouve en créant un
-- objet, dans cette transaction, puis en regardant ce qu'il reçoit.
create table public.zz_table_d_essai (id int);
create function public.zz_fonction_d_essai() returns int language sql as 'select 1';
select ok(
  not has_table_privilege('anon', 'public.zz_table_d_essai', 'SELECT')
  and not has_table_privilege('authenticated', 'public.zz_table_d_essai', 'SELECT,INSERT,UPDATE,DELETE'),
  'une table créée plus tard n''est pas accessible à anon ni à authenticated'
);
select ok(
  not has_function_privilege('anon', 'public.zz_fonction_d_essai()', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.zz_fonction_d_essai()', 'EXECUTE'),
  'une fonction créée plus tard n''est exécutable ni par anon ni par authenticated'
);
select ok(
  has_table_privilege('service_role', 'public.zz_table_d_essai', 'SELECT,INSERT,UPDATE,DELETE'),
  'le rôle serveur (service_role) garde l''accès aux objets créés plus tard'
);

-- Le rôle serveur a accès à toutes les tables existantes ; il contourne la RLS.
select is(
  (
    select count(*)::int
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and c.relname not like 'zz_%'
      and not has_table_privilege('service_role', c.oid, 'SELECT,INSERT,UPDATE,DELETE')
  ),
  0,
  'service_role a accès à toutes les tables du schéma public'
);
select ok(
  (select rolbypassrls from pg_roles where rolname = 'service_role'),
  'service_role contourne la RLS (clé secrète, serveur uniquement)'
);

-- Preuve par l'usage : sous le rôle anon ou authenticated, une table fermée est refusée (privilège absent).
set local role anon;
select throws_ok(
  'select * from public.payments', '42501', null, 'anon ne peut pas lire payments (permission refusée)'
);
select throws_ok(
  'select * from public.profiles', '42501', null, 'anon ne peut pas lire profiles (permission refusée)'
);
set local role authenticated;
select throws_ok(
  'select payload from public.payment_transactions', '42501', null,
  'authenticated ne peut pas lire la charge utile brute des transactions (permission refusée)'
);
select throws_ok(
  'insert into public.user_roles (user_id, role) values (gen_random_uuid(), ''superadmin'')',
  '42501', null, 'authenticated ne peut pas s''attribuer un rôle (refusé)'
);
reset role;

select * from finish();

rollback;
