-- Socle de la base locale : pgTAP fonctionne et les schémas et rôles fournis par Supabase sont présents.
-- Les migrations métier (phases suivantes) ajouteront leurs propres tests dans ce dossier.
begin;

select plan(8);

select has_schema('public', 'le schéma public existe');
select has_schema('auth', 'le schéma auth (Supabase Auth) existe');
select has_schema('storage', 'le schéma storage (Supabase Storage) existe');

select has_role('anon', 'le rôle anon existe (clé publique, visiteur non connecté)');
select has_role('authenticated', 'le rôle authenticated existe (utilisateur connecté)');
select has_role('service_role', 'le rôle service_role existe (clé secrète, serveur uniquement)');

-- Le rôle anon ne contourne pas la RLS ; seul service_role le fait.
select is(
  (select rolbypassrls from pg_roles where rolname = 'anon'),
  false,
  'anon ne contourne pas la RLS'
);
select is(
  (select rolbypassrls from pg_roles where rolname = 'authenticated'),
  false,
  'authenticated ne contourne pas la RLS'
);

select * from finish();

rollback;
