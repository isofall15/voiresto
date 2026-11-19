-- Règle permanente (CLAUDE.md, section 5) : « Toute table exposée a la RLS activée dès sa création. Sans
-- politique, l'accès est refusé. » Ce test garde la règle pour TOUTES les tables du schéma public, présentes
-- et futures : une migration qui crée une table sans activer la RLS fait échouer la suite.
begin;

select plan(2);

select is(
  (
    select coalesce(string_agg(c.relname, ', ' order by c.relname), '')
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind in ('r', 'p')
      and not c.relrowsecurity
  ),
  '',
  'toute table du schéma public a la RLS activée (liste des tables fautives : vide)'
);

-- Les tables de stockage des fichiers (storage.objects) sont protégées par la RLS : les accès passent par
-- des politiques, jamais par un accès libre.
select is(
  (select relrowsecurity from pg_class where oid = 'storage.objects'::regclass),
  true,
  'storage.objects a la RLS activée'
);

select * from finish();

rollback;
