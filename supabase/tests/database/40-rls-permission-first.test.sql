-- Performance des politiques de lecture (prompt 26, migration 20261205090000) : quand une politique réunit la propriété
-- (appelée une fois par ligne) et une permission (évaluée une fois par requête), la permission est écrite en premier.
begin;

select plan(3);

create temp view mixed_policies as
select tablename, policyname, qual
from pg_policies
where schemaname = 'public'
  and cmd = 'SELECT'
  and qual ~ 'is_(restaurant|payment)_owner\('
  and qual ~ 'has_(any_)?permission\(';

select is(
  (select count(*)::integer from mixed_policies),
  10,
  'dix politiques de lecture réunissent propriété et permission'
);

select is_empty(
  $$ select tablename, policyname from mixed_policies where strpos(qual, 'permission(') > strpos(qual, '_owner(') $$,
  'la permission est examinée avant la propriété : aucun appel par ligne pour l''administration'
);

select is_empty(
  $$ select tablename, policyname from mixed_policies where qual !~* '\( SELECT private\.has_' $$,
  'la permission reste évaluée une seule fois par requête (sous-requête)'
);

select * from finish();

rollback;
