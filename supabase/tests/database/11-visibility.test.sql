-- Visibilité publique : is_publicly_visible = restaurant actif ET abonnement actif, recalculée à chaque changement
-- de statut du restaurant ou de l'abonnement, et jamais modifiable directement. Transitions testées : activation,
-- expiration, renouvellement, suspension (abonnement et restaurant), annulation, échec de paiement.
begin;

select plan(43);

-- Départ « sans géographie » (état d'avant le prompt 13) : les graines chargent désormais les subdivisions et les niveaux
-- du pays pilote (Sénégal), dont trois niveaux obligatoires. Ce test crée ses propres restaurants (et, selon le cas, ses propres
-- niveaux) dans ce pays : il repart d'une base sans géographie, comme avant. Le retrait reste local à la transaction (annulée à la
-- fin) ; les gâchettes ordinaires sont suspendues le temps du retrait (clés étrangères entre subdivisions).
set local session_replication_role = replica;
delete from public.administrative_regions where country_id = (select id from public.countries where iso2 = 'SN');
delete from public.country_admin_levels where country_id = (select id from public.countries where iso2 = 'SN');
set local session_replication_role = origin;

-- Fixtures : ce test crée lui-même profils et rôles. La gâchette d'inscription (testée dans 24-signup-trigger) est
-- donc contournée le temps de créer les comptes Auth (replica = les gâchettes ordinaires ne s'exécutent pas).
set local session_replication_role = replica;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000f1', 'visible@exemple.test');
set local session_replication_role = origin;
insert into public.profiles (id, full_name, email) values ('00000000-0000-0000-0000-0000000000f1', 'Visible', 'visible@exemple.test');
insert into public.restaurants (id, owner_id, slug, name, country_id, neighborhood, phone_country_code, phone_number, latitude, longitude)
select v.id::uuid, '00000000-0000-0000-0000-0000000000f1', v.slug, v.name, c.id, 'Plateau', '221', '771234567', 14.69, -17.44
from public.countries c,
  (values ('40000000-0000-0000-0000-0000000000f1', 'vis-un', 'Vis Un'), ('40000000-0000-0000-0000-0000000000f2', 'vis-deux', 'Vis Deux')) as v (id, slug, name)
where c.iso2 = 'SN';

-- Raccourcis de lecture : visibilité du restaurant 1.
create function pg_temp.visible(p_id uuid default '40000000-0000-0000-0000-0000000000f1') returns boolean
language sql as $$ select is_publicly_visible from public.restaurants where id = p_id $$;

-- ---------------------------------------------------------------------------------------------------------
-- Définition
-- ---------------------------------------------------------------------------------------------------------
select is(pg_temp.visible(), false, 'un restaurant en brouillon avec un abonnement en attente n''est pas visible');
select is(
  (select status::text from public.subscriptions where restaurant_id = '40000000-0000-0000-0000-0000000000f1'),
  'pending',
  'son abonnement a été créé en attente'
);

-- Restaurant actif mais abonnement en attente : pas visible.
select lives_ok(
  $$ update public.restaurants set status = 'active' where id = '40000000-0000-0000-0000-0000000000f1' $$,
  'le restaurant passe à « active »'
);
select is(pg_temp.visible(), false, 'restaurant actif + abonnement en attente : NON visible');

-- Abonnement actif : visible.
select lives_ok(
  $$ update public.subscriptions set status = 'active', amount_minor = 3000, currency_code = 'XOF',
       started_at = now(), expires_at = now() + interval '30 days' where restaurant_id = '40000000-0000-0000-0000-0000000000f1' $$,
  'l''abonnement passe à « active »'
);
select is(pg_temp.visible(), true, 'restaurant actif + abonnement actif : VISIBLE (recalcul déclenché par l''abonnement)');

-- Expiration : l'abonnement échoit.
select lives_ok(
  $$ update public.subscriptions set status = 'expired' where restaurant_id = '40000000-0000-0000-0000-0000000000f1' $$,
  'l''abonnement expire'
);
select is(pg_temp.visible(), false, 'EXPIRATION : le restaurant n''est plus visible');

-- Renouvellement.
select lives_ok(
  $$ update public.subscriptions set status = 'active', expires_at = now() + interval '30 days', last_payment_at = now()
     where restaurant_id = '40000000-0000-0000-0000-0000000000f1' $$,
  'l''abonnement est renouvelé'
);
select is(pg_temp.visible(), true, 'RENOUVELLEMENT : le restaurant redevient visible');

-- Suspension de l'abonnement, puis levée.
select lives_ok(
  $$ update public.subscriptions set status = 'suspended' where restaurant_id = '40000000-0000-0000-0000-0000000000f1' $$,
  'l''abonnement est suspendu'
);
select is(pg_temp.visible(), false, 'SUSPENSION de l''abonnement : plus visible');
select lives_ok(
  $$ update public.subscriptions set status = 'active' where restaurant_id = '40000000-0000-0000-0000-0000000000f1' $$,
  'la suspension de l''abonnement est levée'
);
select is(pg_temp.visible(), true, 'levée de la suspension : visible de nouveau');

-- Suspension du restaurant (par un administrateur), puis levée.
select lives_ok(
  $$ update public.restaurants set status = 'suspended' where id = '40000000-0000-0000-0000-0000000000f1' $$,
  'le restaurant est suspendu'
);
select is(pg_temp.visible(), false, 'SUSPENSION du restaurant (abonnement toujours actif) : plus visible');
select lives_ok(
  $$ update public.restaurants set status = 'inactive' where id = '40000000-0000-0000-0000-0000000000f1' $$,
  'la suspension est levée : le restaurant devient inactif'
);
select is(pg_temp.visible(), false, 'inactif : pas visible');
select lives_ok(
  $$ update public.restaurants set status = 'active' where id = '40000000-0000-0000-0000-0000000000f1' $$,
  'le restaurant est réactivé'
);
select is(pg_temp.visible(), true, 'réactivation avec abonnement actif : visible');

-- Autres statuts d'abonnement.
select lives_ok(
  $$ update public.subscriptions set status = 'payment_failed' where restaurant_id = '40000000-0000-0000-0000-0000000000f1' $$,
  'un paiement échoue'
);
select is(pg_temp.visible(), false, 'ÉCHEC DE PAIEMENT : plus visible');
select lives_ok(
  $$ update public.subscriptions set status = 'active' where restaurant_id = '40000000-0000-0000-0000-0000000000f1' $$,
  'le paiement est rétabli'
);
select is(pg_temp.visible(), true, 'abonnement rétabli : visible');
select lives_ok(
  $$ update public.subscriptions set status = 'canceled' where restaurant_id = '40000000-0000-0000-0000-0000000000f1' $$,
  'l''abonnement est annulé'
);
select is(pg_temp.visible(), false, 'ANNULATION de l''abonnement : plus visible');
select lives_ok(
  $$ update public.subscriptions set status = 'active' where restaurant_id = '40000000-0000-0000-0000-0000000000f1' $$,
  'l''abonnement est réactivé'
);
select is(pg_temp.visible(), true, 'visible de nouveau');

-- Archivage et abandon d'abonnement.
select lives_ok(
  $$ update public.restaurants set status = 'archived' where id = '40000000-0000-0000-0000-0000000000f1' $$,
  'le restaurant est archivé'
);
select is(pg_temp.visible(), false, 'un restaurant archivé n''est jamais visible');
select lives_ok(
  $$ update public.restaurants set status = 'active' where id = '40000000-0000-0000-0000-0000000000f1' $$,
  'il est restauré et activé'
);
select is(pg_temp.visible(), true, 'visible à nouveau');
select lives_ok(
  $$ delete from public.subscriptions where restaurant_id = '40000000-0000-0000-0000-0000000000f1' $$,
  'l''abonnement est supprimé (opération de maintenance du serveur)'
);
select is(pg_temp.visible(), false, 'sans abonnement, le restaurant n''est pas visible');

-- ---------------------------------------------------------------------------------------------------------
-- Aucune modification directe de is_publicly_visible, quel que soit le rôle
-- ---------------------------------------------------------------------------------------------------------
select lives_ok(
  $$ update public.restaurants set is_publicly_visible = true where id = '40000000-0000-0000-0000-0000000000f2' $$,
  'écrire la visibilité d''un brouillon n''échoue pas (la valeur est simplement remplacée)'
);
select is(pg_temp.visible('40000000-0000-0000-0000-0000000000f2'), false, 'la valeur écrite est REMPLACÉE par la valeur calculée : toujours non visible');
select lives_ok(
  $$ insert into public.restaurants (id, owner_id, slug, name, country_id, neighborhood, phone_country_code, phone_number, latitude, longitude, status, is_publicly_visible)
     select '40000000-0000-0000-0000-0000000000f3', '00000000-0000-0000-0000-0000000000f1', 'vis-trois', 'Vis Trois', c.id, 'Plateau', '221', '771234567', 14.69, -17.44, 'active', true
     from public.countries c where c.iso2 = 'SN' $$,
  'créer un restaurant actif avec is_publicly_visible = true est accepté...'
);
select is(pg_temp.visible('40000000-0000-0000-0000-0000000000f3'), false, '... mais il n''est pas visible : son abonnement n''est pas actif');

-- Un client (authenticated) est refusé net : colonne réservée au serveur.
grant select, update on public.restaurants to authenticated;
create policy zz_ouvert on public.restaurants for all to authenticated using (true) with check (true);
set local role authenticated;
select throws_ok(
  $$ update public.restaurants set is_publicly_visible = true where id = '40000000-0000-0000-0000-0000000000f2' $$,
  '42501', null, 'un client ne peut pas écrire is_publicly_visible'
);
reset role;
-- Le restaurant 2 devient réellement visible (opération du serveur), puis un client tente de le masquer.
update public.restaurants set status = 'active' where id = '40000000-0000-0000-0000-0000000000f2';
update public.subscriptions set status = 'active', amount_minor = 3000, currency_code = 'XOF',
  started_at = now(), expires_at = now() + interval '30 days' where restaurant_id = '40000000-0000-0000-0000-0000000000f2';
set local role authenticated;
select throws_ok(
  $$ update public.restaurants set is_publicly_visible = false where id = '40000000-0000-0000-0000-0000000000f2' $$,
  '42501', null, 'un client ne peut pas non plus la « remettre à faux » sur un restaurant visible'
);
reset role;
select is(pg_temp.visible('40000000-0000-0000-0000-0000000000f2'), true, 'le restaurant 2 est resté visible : la tentative du client n''a rien changé');

select is(
  (select count(*)::int from public.restaurants where is_publicly_visible and status <> 'active'), 0,
  'invariant : aucun restaurant visible hors du statut actif'
);
select is(
  (select count(*)::int
   from public.restaurants r
   where r.is_publicly_visible
     and not exists (select 1 from public.subscriptions s where s.restaurant_id = r.id and s.status = 'active')),
  0,
  'invariant : aucun restaurant visible sans abonnement actif'
);

select * from finish();

rollback;
