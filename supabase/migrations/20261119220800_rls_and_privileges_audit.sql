-- Contrôle de cohérence final du schéma métier : RLS et privilèges.
--
-- But : après la création de toutes les tables métier, FAIRE ÉCHOUER la migration si une table du schéma public n'a
-- pas la RLS activée et forcée, si « anon » ou « authenticated » détient un privilège sur un objet du schéma public,
-- ou si une fonction SECURITY DEFINER n'a pas de chemin de recherche vide. C'est le même contrôle que la migration
-- 20261119211800, rejoué sur l'ensemble des tables : le garde-fou ne dépend d'aucune liste de tables écrite à la main.
--
-- Ce qui est accordé à « anon » et « authenticated » à ce stade : rien. Les politiques RLS et les privilèges de
-- colonnes seront ajoutés au prompt 08, table par table, avec leurs tests.

grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

do $$
declare
  v_tables text;
  v_privileges text;
  v_functions text;
begin
  select string_agg(c.relname, ', ' order by c.relname)
    into v_tables
  from pg_catalog.pg_class as c
  join pg_catalog.pg_namespace as n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relkind in ('r', 'p')
    and not (c.relrowsecurity and c.relforcerowsecurity);

  if v_tables is not null then
    raise exception 'Tables du schéma public sans RLS activée et forcée : %', v_tables;
  end if;

  select string_agg(format('%s sur %s', r.rolname, c.relname), ', ' order by r.rolname, c.relname)
    into v_privileges
  from pg_catalog.pg_class as c
  join pg_catalog.pg_namespace as n on n.oid = c.relnamespace
  cross join (values ('anon'), ('authenticated')) as r (rolname)
  where n.nspname = 'public'
    and (
      (c.relkind in ('r', 'p', 'v', 'm', 'f')
        and pg_catalog.has_table_privilege(r.rolname, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))
      or (c.relkind = 'S'
        and pg_catalog.has_sequence_privilege(r.rolname, c.oid, 'USAGE,SELECT,UPDATE'))
    );

  if v_privileges is not null then
    raise exception 'Privilèges inattendus sur le schéma public : %', v_privileges;
  end if;

  select string_agg(format('%s.%s', n.nspname, p.proname), ', ' order by n.nspname, p.proname)
    into v_functions
  from pg_catalog.pg_proc as p
  join pg_catalog.pg_namespace as n on n.oid = p.pronamespace
  where n.nspname in ('public', 'private')
    and p.prosecdef
    and not coalesce(p.proconfig, array[]::text[]) @> array['search_path=""'];

  if v_functions is not null then
    raise exception 'Fonctions SECURITY DEFINER sans search_path vide : %', v_functions;
  end if;
end;
$$;
