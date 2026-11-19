-- Posture de sécurité : RLS forcée sans politique, aucun privilège pour anon et authenticated, privilèges par
-- défaut révoqués. Les politiques (prompt 08) accorderont explicitement ce qui est nécessaire ; ce test devra
-- alors être complété par table, jamais affaibli pour faire passer une migration.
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

-- Aucune politique à ce stade : l'accès est refusé par défaut. Quand le prompt 08 en ajoutera, ce test
-- sera remplacé par un test par politique (accès autorisé et accès interdit).
select is(
  (select count(*)::int from pg_policies where schemaname = 'public'),
  0,
  'aucune politique RLS dans le schéma public à ce stade (accès refusé par défaut)'
);

-- Aucun privilège pour anon et authenticated sur les objets du schéma public.
select is(
  (
    select count(*)::int
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    cross join (values ('anon'), ('authenticated')) as r (rolname)
    where n.nspname = 'public'
      and c.relkind in ('r', 'p', 'v', 'm', 'f')
      and has_table_privilege(r.rolname, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
  ),
  0,
  'anon et authenticated n''ont aucun privilège sur les tables du schéma public'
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
select is(
  (
    select count(*)::int
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    cross join (values ('anon'), ('authenticated')) as r (rolname)
    where n.nspname in ('public', 'private') and has_function_privilege(r.rolname, p.oid, 'EXECUTE')
  ),
  0,
  'anon et authenticated ne peuvent exécuter aucune fonction des schémas public et private'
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

-- Preuve par l'usage : sous le rôle anon ou authenticated, la lecture est refusée (privilège absent).
set local role anon;
select throws_ok(
  'select * from public.countries', '42501', null, 'anon ne peut pas lire countries (permission refusée)'
);
select throws_ok(
  'select * from public.profiles', '42501', null, 'anon ne peut pas lire profiles (permission refusée)'
);
set local role authenticated;
select throws_ok(
  'select * from public.profiles', '42501', null, 'authenticated ne peut pas lire profiles (permission refusée)'
);
select throws_ok(
  'insert into public.user_roles (user_id, role) values (gen_random_uuid(), ''superadmin'')',
  '42501', null, 'authenticated ne peut pas s''attribuer un rôle (permission refusée)'
);
reset role;

select * from finish();

rollback;
