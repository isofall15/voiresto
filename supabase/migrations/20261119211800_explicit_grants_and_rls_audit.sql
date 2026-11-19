-- Droits explicites et contrôle de cohérence de la RLS et des privilèges.
--
-- But : (1) accorder explicitement au rôle serveur ce dont il a besoin ; (2) FAIRE ÉCHOUER la migration si une
-- table du schéma public n'a pas la RLS activée et forcée, ou si « anon » ou « authenticated » détient un
-- privilège sur un objet du schéma public. Ce contrôle protège aussi les migrations futures : il est rejoué
-- par les tests pgTAP (supabase/tests/database/) et vérifie l'état réel de la base.
--
-- Ce qui est « nécessaire » à anon et authenticated à ce stade : rien. Aucune politique RLS n'existe encore
-- (prompt 08) : un droit sur une table ne donnerait accès à aucune ligne. Les droits de lecture sur les
-- référentiels, et sur certaines colonnes de profiles, seront accordés explicitement avec leurs politiques.

-- Le rôle serveur (clé secrète, jamais exposée au navigateur) : accès complet aux objets existants.
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

do $$
declare
  v_tables text;
  v_privileges text;
begin
  -- 1. Toute table du schéma public a la RLS activée ET forcée.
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

  -- 2. anon et authenticated n'ont aucun privilège sur les tables, séquences et fonctions du schéma public.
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
end;
$$;
