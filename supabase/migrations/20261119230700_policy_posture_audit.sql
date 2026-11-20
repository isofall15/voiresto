-- Contrôle de la posture de sécurité après les politiques (prompt 08) : cette migration ÉCHOUE si une règle
-- permanente est rompue (CLAUDE.md, section 5). Elle ne modifie rien ; les tests pgTAP vérifient les mêmes règles
-- à chaque exécution de la suite.
--
-- Règles :
--   1. toute table du schéma public a la RLS activée ET forcée ;
--   2. aucune politique ne vise le pseudo-rôle PUBLIC : chaque politique nomme ses rôles ;
--   3. aucune politique d'écriture (INSERT, UPDATE, DELETE, ALL) n'est « toujours vraie » ;
--   4. le visiteur (anon) ne peut écrire dans aucune table du schéma public ni du stockage hors politiques de
--      lecture : aucun privilège d'écriture, même sur une colonne ;
--   5. le compte connecté (authenticated) n'a ni TRUNCATE, ni REFERENCES, ni TRIGGER sur le schéma public ;
--   6. toute vue du schéma public est en « security_invoker » ;
--   7. aucune fonction du schéma public n'est exécutable par anon ou authenticated (aucune RPC pour l'instant) ;
--   8. dans le schéma private, seules les fonctions d'aide à l'autorisation et d'analyse de chemin sont
--      exécutables par anon ou authenticated (liste fermée) ;
--   9. toute fonction SECURITY DEFINER a un search_path vide.
do $$
declare
  v_list text;
begin
  -- 1. RLS activée et forcée.
  select string_agg(c.relname, ', ' order by c.relname) into v_list
  from pg_class as c join pg_namespace as n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p')
    and not (c.relrowsecurity and c.relforcerowsecurity);
  if v_list is not null then
    raise exception 'Tables sans RLS activée et forcée : %', v_list;
  end if;

  -- 2. Politiques visant PUBLIC.
  select string_agg(p.schemaname || '.' || p.tablename || ' : ' || p.policyname, ', ') into v_list
  from pg_policies as p
  where p.schemaname in ('public', 'storage') and 'public' = any (p.roles);
  if v_list is not null then
    raise exception 'Politiques sans rôle nommé (PUBLIC) : %', v_list;
  end if;

  -- 3. Politiques d'écriture toujours vraies.
  select string_agg(p.schemaname || '.' || p.tablename || ' : ' || p.policyname, ', ') into v_list
  from pg_policies as p
  where p.schemaname in ('public', 'storage')
    and p.cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL')
    and (p.qual = 'true' or p.with_check = 'true');
  if v_list is not null then
    raise exception 'Politiques d''écriture « toujours vraies » : %', v_list;
  end if;

  -- 4. Aucun privilège d'écriture pour anon sur le schéma public (table ou colonne).
  select string_agg(c.relname, ', ' order by c.relname) into v_list
  from pg_class as c join pg_namespace as n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f')
    and (
      has_any_column_privilege('anon', c.oid, 'INSERT')
      or has_any_column_privilege('anon', c.oid, 'UPDATE')
      or has_table_privilege('anon', c.oid, 'DELETE,TRUNCATE,REFERENCES,TRIGGER')
    );
  if v_list is not null then
    raise exception 'Le visiteur (anon) détient un privilège d''écriture sur : %', v_list;
  end if;

  -- 5. Privilèges inutiles pour authenticated.
  select string_agg(c.relname, ', ' order by c.relname) into v_list
  from pg_class as c join pg_namespace as n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f')
    and has_table_privilege('authenticated', c.oid, 'TRUNCATE,REFERENCES,TRIGGER');
  if v_list is not null then
    raise exception 'authenticated détient TRUNCATE, REFERENCES ou TRIGGER sur : %', v_list;
  end if;

  -- 6. Vues exposées en security_invoker.
  select string_agg(c.relname, ', ' order by c.relname) into v_list
  from pg_class as c join pg_namespace as n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'v'
    and not coalesce(c.reloptions @> array['security_invoker=true'], false);
  if v_list is not null then
    raise exception 'Vues exposées qui ne sont pas en security_invoker : %', v_list;
  end if;

  -- 7. Aucune fonction exécutable de l'extérieur dans le schéma public.
  select string_agg(p.proname, ', ' order by p.proname) into v_list
  from pg_proc as p join pg_namespace as n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))
    -- Les fonctions des extensions (PostGIS, pg_trgm...) sont créées dans le schéma extensions : aucune ici.
    and not exists (select 1 from pg_depend as d where d.objid = p.oid and d.deptype = 'e');
  if v_list is not null then
    raise exception 'Fonctions du schéma public exécutables par anon ou authenticated : %', v_list;
  end if;

  -- 8. Liste fermée des fonctions de private exécutables par les rôles de l'API.
  select string_agg(p.proname, ', ' order by p.proname) into v_list
  from pg_proc as p join pg_namespace as n on n.oid = p.pronamespace
  where n.nspname = 'private'
    and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))
    and p.proname not in (
      'is_active_account', 'has_role', 'has_permission', 'has_any_permission', 'is_admin',
      'is_restaurant_owner', 'can_edit_restaurant', 'is_payment_owner', 'is_restaurant_eligible',
      'storage_restaurant_id', 'user_has_role'
    );
  if v_list is not null then
    raise exception 'Fonctions de private exécutables hors de la liste fermée : %', v_list;
  end if;

  -- 9. SECURITY DEFINER sans search_path fixé.
  select string_agg(n.nspname || '.' || p.proname, ', ' order by n.nspname, p.proname) into v_list
  from pg_proc as p join pg_namespace as n on n.oid = p.pronamespace
  where n.nspname in ('public', 'private') and p.prosecdef
    and not coalesce(p.proconfig, array[]::text[]) @> array['search_path=""'];
  if v_list is not null then
    raise exception 'Fonctions SECURITY DEFINER sans search_path vide : %', v_list;
  end if;
end;
$$;
