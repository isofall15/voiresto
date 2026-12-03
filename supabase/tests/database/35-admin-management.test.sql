-- Gestion par l'administration (prompt 21, migration 20261204100000) :
--   - chaque action exige sa permission (restaurateur, administrateur sans permission, session à un facteur : refus) et un motif ;
--   - suspension, désactivation et réactivation recalculent la visibilité et laissent une trace avant/après ;
--   - une désactivation administrative n'est défaite ni par un renouvellement ni par un paiement ;
--   - un compte suspendu masque ses restaurants ;
--   - modération (descriptions, photos, localités saisies), menus désactivés, abonnements gérés à la main, remboursements,
--     exports tracés ;
--   - statistiques exactes sur un jeu de données connu.
-- Ce test suppose une base de départ SANS restaurant (état d'après « supabase db reset »).
begin;

select no_plan();

-- ---------------------------------------------------------------------------------------------------------
-- Identités : S superadministrateur, M administrateur avec toutes les permissions non réservées, V administrateur
-- avec la seule permission « restaurants:read_all », R et T restaurateurs.
-- ---------------------------------------------------------------------------------------------------------
set local session_replication_role = replica;
delete from public.administrative_regions;
delete from public.country_admin_levels;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000d1', 'super-35@exemple.test'),
  ('00000000-0000-0000-0000-0000000000c1', 'admin-tout-35@exemple.test'),
  ('00000000-0000-0000-0000-0000000000c2', 'admin-lecture-35@exemple.test'),
  ('00000000-0000-0000-0000-0000000000a1', 'resto-35@exemple.test'),
  ('00000000-0000-0000-0000-0000000000b1', 'autre-35@exemple.test');
set local session_replication_role = origin;
insert into public.profiles (id, full_name, email)
  select id, 'Essai ' || left(email, 6), email from auth.users where email like '%-35@exemple.test';
insert into public.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000d1', 'superadmin'),
  ('00000000-0000-0000-0000-0000000000c1', 'admin'),
  ('00000000-0000-0000-0000-0000000000c2', 'admin'),
  ('00000000-0000-0000-0000-0000000000a1', 'restaurateur'),
  ('00000000-0000-0000-0000-0000000000b1', 'restaurateur');
insert into public.user_permissions (user_id, permission_code)
  select '00000000-0000-0000-0000-0000000000c1', code from public.permissions where not is_reserved;
insert into public.user_permissions (user_id, permission_code) values ('00000000-0000-0000-0000-0000000000c2', 'restaurants:read_all');

-- Hiérarchie d'essai : Sénégal (région > département > commune obligatoire > localité) et une région au Ghana.
insert into public.country_admin_levels (id, country_id, depth, code, labels, hierarchy_level, is_required)
select v.id::uuid, c.id, v.depth, v.code, '{"fr": "Niveau"}'::jsonb, v.level::public.hierarchy_level, v.required
from (values
  ('35000000-0000-0000-0000-000000000011', 'SN', 1, 'region', 'region', false),
  ('35000000-0000-0000-0000-000000000012', 'SN', 2, 'departement', 'department', false),
  ('35000000-0000-0000-0000-000000000013', 'SN', 3, 'commune', 'commune', true),
  ('35000000-0000-0000-0000-000000000014', 'SN', 4, 'localite', 'locality', false),
  ('35000000-0000-0000-0000-000000000021', 'GH', 1, 'region', 'region', false)
) as v (id, iso2, depth, code, level, required)
join public.countries as c on c.iso2 = v.iso2;
insert into public.administrative_regions (id, country_id, parent_id, level_id, name, source, data_version)
select v.id::uuid, c.id, v.parent::uuid, v.level::uuid, v.name, 'essai', '1'
from (values
  ('35000000-0000-0000-0000-0000000000a1', 'SN', null, '35000000-0000-0000-0000-000000000011', 'Région'),
  ('35000000-0000-0000-0000-0000000000a2', 'SN', '35000000-0000-0000-0000-0000000000a1', '35000000-0000-0000-0000-000000000012', 'Département'),
  ('35000000-0000-0000-0000-0000000000a3', 'SN', '35000000-0000-0000-0000-0000000000a2', '35000000-0000-0000-0000-000000000013', 'Commune'),
  ('35000000-0000-0000-0000-0000000000a4', 'SN', '35000000-0000-0000-0000-0000000000a3', '35000000-0000-0000-0000-000000000014', 'Localité'),
  ('35000000-0000-0000-0000-0000000000b1', 'SN', null, '35000000-0000-0000-0000-000000000011', 'Autre région'),
  ('35000000-0000-0000-0000-0000000000c1', 'GH', null, '35000000-0000-0000-0000-000000000021', 'Ghana')
) as v (id, iso2, parent, level, name)
join public.countries as c on c.iso2 = v.iso2;

-- ---------------------------------------------------------------------------------------------------------
-- Outils
-- ---------------------------------------------------------------------------------------------------------
create function pg_temp.claims(p_user text, p_aal text default 'aal2')
returns text language sql as $fn$
  select json_build_object('sub', '00000000-0000-0000-0000-0000000000' || p_user, 'role', 'authenticated',
                           'aal', p_aal, 'iss', 'https://essai.supabase.co/auth/v1')::text;
$fn$;

-- Exécute une requête d'une valeur avec le rôle « authenticated » : le résultat en texte, ou « err:SQLSTATE ».
create function pg_temp.call(p_user text, p_sql text, p_aal text default 'aal2')
returns text language plpgsql as $fn$
declare
  v_out text;
begin
  perform set_config('request.jwt.claims', pg_temp.claims(p_user, p_aal), true);
  set local role authenticated;
  begin
    execute p_sql into v_out;
  exception when others then
    v_out := 'err:' || sqlstate;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return v_out;
end;
$fn$;

-- « ok » ou le code de refus d'une action ; « err:SQLSTATE » pour une erreur.
create function pg_temp.act(p_user text, p_call text)
returns text language plpgsql as $fn$
declare
  v_out text := pg_temp.call(p_user, 'select (' || p_call || ')::text');
begin
  if v_out like 'err:%' then
    return v_out;
  end if;
  return case when (v_out::jsonb ->> 'ok')::boolean then 'ok' else v_out::jsonb ->> 'code' end;
end;
$fn$;

create function pg_temp.rid(p_n integer) returns uuid language sql immutable as $fn$
  select ('35000000-0000-0000-0001-' || lpad(p_n::text, 12, '0'))::uuid;
$fn$;
-- Les privilèges par défaut de la base sont révoqués : les outils appelés sous le rôle « authenticated » sont accordés ici.
grant execute on function pg_temp.rid(integer) to authenticated;

-- Restaurant d'essai, avec région, département et commune ; « active » reçoit un abonnement actif de 20 jours.
create function pg_temp.mk(p_n integer, p_status text default 'active', p_owner text default 'a1')
returns uuid language plpgsql as $fn$
declare
  v_id uuid := pg_temp.rid(p_n);
begin
  insert into public.restaurants (id, owner_id, slug, name, description, country_id, region_id, department_id, commune_id,
                                  neighborhood, phone_country_code, phone_number, latitude, longitude)
  select v_id, ('00000000-0000-0000-0000-0000000000' || p_owner)::uuid, 'essai-35-' || p_n, 'Essai ' || p_n, 'Une cuisine d''essai.',
         c.id, '35000000-0000-0000-0000-0000000000a1', '35000000-0000-0000-0000-0000000000a2',
         '35000000-0000-0000-0000-0000000000a3', 'Plateau', '221', '77' || lpad(p_n::text, 7, '0'), 14.69, -17.44
  from public.countries as c where c.iso2 = 'SN';
  if p_status = 'active' then
    update public.restaurants set status = 'active' where id = v_id;
    update public.subscriptions
    set status = 'active', started_at = now() - interval '10 days', expires_at = now() + interval '20 days',
        amount_minor = 3000, currency_code = 'XOF'
    where restaurant_id = v_id;
  elsif p_status <> 'draft' then
    update public.restaurants set status = p_status::public.restaurant_status where id = v_id;
  end if;
  return v_id;
end;
$fn$;

create function pg_temp.state(p_n integer) returns text language sql as $fn$
  select status || '/' || is_publicly_visible || '/' || (deactivated_by_admin_at is not null)
  from public.restaurants where id = pg_temp.rid(p_n);
$fn$;

-- SECURITY DEFINER : l'identifiant est résolu quel que soit l'appelant, pour que les refus testés viennent de l'action.
create function pg_temp.sub(p_n integer) returns uuid language sql security definer as $fn$
  select id from public.subscriptions where restaurant_id = pg_temp.rid(p_n);
$fn$;
grant execute on function pg_temp.sub(integer) to authenticated;

create function pg_temp.sub_status(p_n integer) returns text language sql as $fn$
  select status::text from public.subscriptions where restaurant_id = pg_temp.rid(p_n);
$fn$;

-- Abonnement expiré avec son restaurant désactivé, comme après la tâche planifiée.
create function pg_temp.expire(p_n integer) returns void language sql as $fn$
  update public.subscriptions set status = 'expired', started_at = now() - interval '40 days', expires_at = now() - interval '1 day',
    amount_minor = 3000, currency_code = 'XOF' where restaurant_id = pg_temp.rid(p_n);
  update public.restaurants set status = 'inactive' where id = pg_temp.rid(p_n) and status = 'active';
$fn$;

create function pg_temp.renew(p_n integer) returns void language sql as $fn$
  update public.subscriptions set status = 'active', expires_at = now() + interval '30 days' where restaurant_id = pg_temp.rid(p_n);
$fn$;

create function pg_temp.payable(p_n integer) returns text language sql as $fn$
  select coalesce(j ->> 'code', 'ok') from (
    select public.begin_subscription_payment(pg_temp.rid(p_n), 'mock', 'wave',
      (select id from public.pricing_plans where plan_code = 'restaurant_base' and is_active and currency_code = 'XOF'), 30, null) as j
  ) as x;
$fn$;

create function pg_temp.public_count(p_n integer) returns integer language sql as $fn$
  select count(*)::int from public.public_restaurants where id = pg_temp.rid(p_n);
$fn$;

create function pg_temp.audit(p_action text, p_resource uuid) returns text language sql as $fn$
  select coalesce(string_agg(
    actor_id::text || '|' || coalesce(actor_role::text, '') || '|' || outcome::text || '|' || coalesce(before_state ->> 'status', '')
    || '>' || coalesce(after_state ->> 'status', '') || '|' || coalesce(after_state ->> 'reason', ''), ';' order by occurred_at), '')
  from public.audit_logs where action = p_action and resource_id = p_resource;
$fn$;

-- Statistiques AVANT le jeu de données (comparaison exacte des écarts).
create temp table stats_before as
  select pg_temp.call('d1', $$select public.admin_statistics('2001-01-01', '2001-12-31')::text$$)::jsonb as j;

select pg_temp.mk(1);
select pg_temp.mk(2);
select pg_temp.mk(3, 'pending_payment');
select pg_temp.mk(4, 'active', 'b1');

-- ---------------------------------------------------------------------------------------------------------
-- 1. Statistiques exactes (jeu connu : 4 restaurants au Sénégal, 3 actifs, 1 en attente ; revenus en 2001)
-- ---------------------------------------------------------------------------------------------------------
insert into public.payments (restaurant_id, subscription_id, amount_minor, currency_code, provider_code, provider_reference,
                             status, initiated_at, confirmed_at)
values
  (pg_temp.rid(1), pg_temp.sub(1), 3000, 'XOF', 'mock', 'st-1', 'succeeded', '2001-03-02', '2001-03-02 10:00+00'),
  (pg_temp.rid(2), pg_temp.sub(2), 3000, 'XOF', 'mock', 'st-2', 'succeeded', '2001-03-31', '2001-03-31 23:59+00'),
  (pg_temp.rid(4), pg_temp.sub(4), 5000, 'GHS', 'mock', 'st-3', 'succeeded', '2001-02-10', '2001-02-10 10:00+00'),
  (pg_temp.rid(1), pg_temp.sub(1), 9999, 'XOF', 'mock', 'st-4', 'failed', '2001-03-05', null);
insert into public.refunds (payment_id, amount_minor, currency_code, status, created_at, updated_at)
  select id, 1000, 'XOF', 'succeeded', '2001-03-20', '2001-03-20' from public.payments where provider_reference = 'st-1';

create temp table stats_after as
  select pg_temp.call('d1', $$select public.admin_statistics('2001-01-01', '2001-12-31')::text$$)::jsonb as j;

select is((select (a.j #>> '{restaurants,total}')::int - (b.j #>> '{restaurants,total}')::int from stats_after a, stats_before b), 4,
  'statistiques : quatre restaurants de plus');
select is((select (a.j #>> '{restaurants,by_status,active}')::int - coalesce((b.j #>> '{restaurants,by_status,active}')::int, 0) from stats_after a, stats_before b), 3,
  'statistiques : trois actifs de plus');
select is((select (a.j #>> '{restaurants,by_status,pending_payment}')::int - coalesce((b.j #>> '{restaurants,by_status,pending_payment}')::int, 0) from stats_after a, stats_before b), 1,
  'statistiques : un en attente de paiement de plus');
select is((select (a.j ->> 'visible_restaurants')::int - (b.j ->> 'visible_restaurants')::int from stats_after a, stats_before b), 3,
  'statistiques : trois restaurants visibles de plus');
select is((select (a.j #>> '{users,total}')::int from stats_after a), (select count(*)::int from public.profiles),
  'statistiques : nombre d''utilisateurs');
select is((select (a.j #>> '{subscriptions,active}')::int - coalesce((b.j #>> '{subscriptions,active}')::int, 0) from stats_after a, stats_before b), 3,
  'statistiques : trois abonnements actifs de plus');
select is((select c ->> 'total' from stats_after, jsonb_array_elements(j -> 'by_country') as c where c ->> 'iso2' = 'SN'), '4',
  'statistiques : répartition par pays');
select is(
  (select string_agg((r ->> 'month') || ' ' || (r ->> 'currency_code') || ' ' || (r ->> 'payments') || ' ' || (r ->> 'gross_minor') || ' ' || (r ->> 'refunded_minor'), ' ; ')
   from stats_after, jsonb_array_elements(j -> 'revenue') as r),
  '2001-03 XOF 2 6000 1000 ; 2001-02 GHS 1 5000 0',
  'statistiques : revenus par mois et par devise, remboursements déduits, échecs ignorés'
);
select is(pg_temp.call('d1', $$select jsonb_array_length(public.admin_statistics('2001-04-01', '2001-12-31') -> 'revenue')::text$$), '0',
  'statistiques : la période demandée est respectée');
select is(pg_temp.call('d1', $$select public.admin_statistics('2001-12-31', '2001-01-01')::text$$), 'err:22023', 'statistiques : période inversée refusée');

-- ---------------------------------------------------------------------------------------------------------
-- 2. Droits : une permission par action
-- ---------------------------------------------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.admin_set_restaurant_status(uuid, text, text)', 'EXECUTE'),
  'un visiteur n''exécute aucune action d''administration');
select ok(
  (select bool_and(not has_function_privilege('anon', p.oid, 'EXECUTE'))
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'private') and p.proname like 'admin\_%'),
  'aucune fonction d''administration n''est exécutable par un visiteur');
select ok(exists (select 1 from public.role_permissions where role = 'superadmin' and permission_code = 'exports:create'),
  'le superadministrateur détient la nouvelle permission d''export');

select is(pg_temp.act('a1', $$public.admin_set_restaurant_status(pg_temp.rid(1), 'suspend', 'Motif d''essai')$$), 'err:42501',
  'un restaurateur ne suspend rien, même son restaurant');
select is(pg_temp.act('c2', $$public.admin_set_restaurant_status(pg_temp.rid(1), 'suspend', 'Motif d''essai')$$), 'err:42501',
  'un administrateur sans la permission est refusé');
select is(pg_temp.call('c1', $$select public.admin_set_restaurant_status(pg_temp.rid(1), 'suspend', 'Motif d''essai')::text$$, 'aal1'), 'err:42501',
  'hébergé, un seul facteur : refus');
select is(pg_temp.call('d1', $$update public.restaurants set status = 'suspended' where id = pg_temp.rid(1) returning id::text$$), 'err:42501',
  'même le superadministrateur ne change plus un statut par écriture directe (sans motif)');
select is(pg_temp.act('a1', $$public.admin_review_item('description', pg_temp.rid(1), 'approve')$$), 'err:42501', 'modération : refusée au restaurateur');
select is(pg_temp.act('c2', $$public.admin_set_content_block('menu', gen_random_uuid(), true, 'Motif d''essai')$$), 'err:42501', 'menus : refusés sans menus:moderate');
select is(pg_temp.act('c2', $$public.admin_manage_subscription(pg_temp.sub(1), 'suspend', 'Motif d''essai')$$), 'err:42501', 'abonnement : refusé sans subscriptions:manage');
select is(pg_temp.act('c1', $$public.admin_begin_refund(gen_random_uuid(), 'Motif d''essai')$$), 'err:42501', 'remboursement : permission réservée');
select is(pg_temp.call('c2', $$select public.admin_statistics('2001-01-01', '2001-12-31')::text$$), 'err:42501', 'statistiques : refusées sans stats:read');
select is(pg_temp.call('a1', $$select public.admin_owner_restaurant_slugs('00000000-0000-0000-0000-0000000000b1')::text$$), 'err:42501',
  'les identifiants des restaurants d''un compte ne sont pas offerts à un restaurateur');

-- ---------------------------------------------------------------------------------------------------------
-- 3. Motif obligatoire
-- ---------------------------------------------------------------------------------------------------------
select is(pg_temp.act('c1', $$public.admin_set_restaurant_status(pg_temp.rid(1), 'suspend', '  ab  ')$$), 'err:22023', 'motif trop court refusé');
select is(pg_temp.act('c1', $$public.admin_set_restaurant_status(pg_temp.rid(1), 'suspend', null)$$), 'err:22023', 'motif absent refusé');
select is(pg_temp.act('c1', $$public.admin_set_restaurant_status(pg_temp.rid(1), 'suspend', 'avec <balise>')$$), 'err:22023', 'motif avec balise refusé');
select is(pg_temp.act('c1', $$public.admin_set_restaurant_status(pg_temp.rid(1), 'effacer', 'Motif d''essai')$$), 'err:22023', 'action inconnue refusée');
select is(pg_temp.state(1), 'active/true/false', 'aucun refus ne modifie le restaurant');

-- ---------------------------------------------------------------------------------------------------------
-- 4. Suspension et réactivation : visibilité recalculée, trace avec motif
-- ---------------------------------------------------------------------------------------------------------
select is((select count(*)::int from private.searchable_restaurants where id = pg_temp.rid(1)), 1, 'avant : trouvé par la recherche');
select is(pg_temp.act('c1', $$public.admin_set_restaurant_status(pg_temp.rid(1), 'suspend', 'Photos trompeuses')$$), 'ok', 'suspension acceptée');
select is(pg_temp.state(1), 'suspended/false/false', 'suspendu et invisible');
select is(pg_temp.public_count(1), 0, 'retiré de la surface publique aussitôt');
select is((select count(*)::int from private.searchable_restaurants where id = pg_temp.rid(1)), 0, 'retiré de la recherche aussitôt');
select is(pg_temp.audit('restaurant.suspend', pg_temp.rid(1)),
  '00000000-0000-0000-0000-0000000000c1|admin|success|active>suspended|Photos trompeuses', 'trace : auteur, avant, après et motif');
select is(pg_temp.act('c1', $$public.admin_set_restaurant_status(pg_temp.rid(1), 'suspend', 'Encore une fois')$$), 'invalid_status', 'déjà suspendu');
select is(pg_temp.payable(1), 'restaurant_not_payable', 'un restaurant suspendu ne se paie pas');
select is(pg_temp.act('c1', $$public.admin_set_restaurant_status(pg_temp.rid(1), 'activate', 'Photos corrigées')$$), 'ok', 'réactivation acceptée');
select is(pg_temp.state(1), 'active/true/false', 'actif et de nouveau visible');
select is(pg_temp.audit('restaurant.reactivate', pg_temp.rid(1)),
  '00000000-0000-0000-0000-0000000000c1|admin|success|suspended>active|Photos corrigées', 'trace de la réactivation');
select is(pg_temp.act('c1', $$public.admin_set_restaurant_status(pg_temp.rid(3), 'suspend', 'Fiche suspecte')$$), 'ok', 'suspension avant tout paiement');
select is(pg_temp.act('c1', $$public.admin_set_restaurant_status(pg_temp.rid(3), 'activate', 'Fiche vérifiée')$$), 'ok', 'levée');
select is(pg_temp.state(3), 'pending_payment/false/false', 'jamais publié : il retourne en attente de paiement');
select is(pg_temp.act('c1', $$public.admin_set_restaurant_status(gen_random_uuid(), 'suspend', 'Motif d''essai')$$), 'not_found', 'restaurant inconnu');

-- ---------------------------------------------------------------------------------------------------------
-- 5. Désactivation administrative : ni renouvellement ni paiement ne la défont
-- ---------------------------------------------------------------------------------------------------------
select is(pg_temp.act('c1', $$public.admin_set_restaurant_status(pg_temp.rid(2), 'deactivate', 'Établissement fermé')$$), 'ok', 'désactivation acceptée');
select is(pg_temp.state(2), 'inactive/false/true', 'inactif, invisible, verrouillé par l''administration');
select pg_temp.expire(2);
select is(pg_temp.payable(2), 'restaurant_not_payable', 'le paiement est refusé tant que l''administration n''a pas levé la désactivation');
select pg_temp.renew(2);
select is(pg_temp.state(2), 'inactive/false/true', 'un abonnement redevenu actif ne le réactive pas');
select is(pg_temp.act('c1', $$public.admin_set_restaurant_status(pg_temp.rid(2), 'activate', 'Réouverture confirmée')$$), 'ok', 'levée par l''administration');
select is(pg_temp.state(2), 'active/true/false', 'de nouveau actif et visible');

-- Désactivé puis expiré : la levée le laisse inactif mais payable.
select is(pg_temp.act('c1', $$public.admin_set_restaurant_status(pg_temp.rid(2), 'deactivate', 'Contrôle en cours')$$), 'ok', 'nouvelle désactivation');
select pg_temp.expire(2);
select is(pg_temp.act('c1', $$public.admin_set_restaurant_status(pg_temp.rid(2), 'activate', 'Contrôle terminé')$$), 'ok', 'levée après expiration');
select is(pg_temp.state(2), 'inactive/false/false', 'inactif car expiré, verrou levé');
select is(pg_temp.payable(2), 'ok', 'il peut de nouveau se payer');
select is(pg_temp.act('c1', $$public.admin_set_restaurant_status(pg_temp.rid(2), 'activate', 'Sans paiement')$$), 'subscription_expired',
  'un restaurant seulement expiré se paie : la réactivation ne remplace pas le paiement');

-- ---------------------------------------------------------------------------------------------------------
-- 6. Compte suspendu : ses restaurants disparaissent, puis reviennent
-- ---------------------------------------------------------------------------------------------------------
select is(pg_temp.public_count(4), 1, 'avant : visible');
select is(pg_temp.call('c1', $$update public.profiles set is_active = false where id = '00000000-0000-0000-0000-0000000000b1' returning 'ok'$$), 'ok',
  'l''administrateur suspend le compte');
select is(pg_temp.state(4), 'active/false/false', 'compte suspendu : le restaurant n''est plus visible');
select is(pg_temp.public_count(4), 0, 'ni public ni cherchable');
select is(pg_temp.call('d1', $$select string_agg(s, ',') from public.admin_owner_restaurant_slugs('00000000-0000-0000-0000-0000000000b1') as s$$), 'essai-35-4',
  'les pages à régénérer sont désignées');
select is(pg_temp.call('c1', $$update public.profiles set is_active = true where id = '00000000-0000-0000-0000-0000000000b1' returning 'ok'$$), 'ok',
  'réactivation du compte');
select is(pg_temp.state(4), 'active/true/false', 'le restaurant redevient visible');

-- ---------------------------------------------------------------------------------------------------------
-- 7. Modération : descriptions, photos, fiches
-- ---------------------------------------------------------------------------------------------------------
select is(pg_temp.act('c1', $$public.admin_review_item('description', pg_temp.rid(4), 'reject')$$), 'err:22023', 'un rejet exige un motif');
select is(pg_temp.act('c1', $$public.admin_review_item('description', pg_temp.rid(4), 'reject', 'Propos déplacés')$$), 'ok', 'description rejetée');
select is((select description from public.public_restaurants where id = pg_temp.rid(4)), null, 'la description rejetée n''est plus publique');
select is((select description from public.restaurants where id = pg_temp.rid(4)), 'Une cuisine d''essai.', 'elle reste enregistrée');
select is((select after_state ->> 'reason' from public.audit_logs where action = 'description.reject' and resource_id = pg_temp.rid(4)),
  'Propos déplacés', 'trace avec le motif');
select is(pg_temp.call('b1', $$update public.restaurants set description = 'Texte corrigé.' where id = pg_temp.rid(4) returning 'ok'$$), 'ok',
  'le restaurateur corrige sa description');
select is((select (description_reviewed_at is null) and (description_hidden_at is null) from public.restaurants where id = pg_temp.rid(4)), true,
  'la nouvelle description repasse en vérification, visible tout de suite');
select is(pg_temp.act('c1', $$public.admin_review_item('description', pg_temp.rid(4), 'approve')$$), 'ok', 'description approuvée');
select is((select description from public.public_restaurants where id = pg_temp.rid(4)), 'Texte corrigé.', 'publique');
select is(pg_temp.call('b1', $$update public.restaurants set description_hidden_at = null where id = pg_temp.rid(4) returning 'ok'$$), 'err:42501',
  'le restaurateur ne lève pas un masquage');

insert into public.restaurant_photos (id, restaurant_id, storage_path, position, is_primary, alt_text, content_type, width, height, byte_size)
values ('35000000-0000-0000-0002-000000000001', pg_temp.rid(4),
        pg_temp.rid(4) || '/35000000-0000-0000-0003-000000000001.webp', 0, true, 'Salle', 'image/webp', 800, 600, 90000);
select is((select count(*)::int from public.public_restaurant_photos where restaurant_id = pg_temp.rid(4)), 1, 'photo publique dès l''envoi');
select is(pg_temp.act('c1', $$public.admin_review_item('photo', '35000000-0000-0000-0002-000000000001', 'reject', 'Image sans rapport')$$), 'ok', 'photo rejetée');
select is((select count(*)::int from public.public_restaurant_photos where restaurant_id = pg_temp.rid(4)), 0, 'photo retirée du public');
select is((select count(*)::int from private.searchable_primary_photos where restaurant_id = pg_temp.rid(4)), 0, 'et des résultats de recherche');
select is(private.is_masked_file(pg_temp.rid(4) || '/35000000-0000-0000-0003-000000000001.webp'), true, 'son fichier n''est plus lisible par le public');
select is(pg_temp.act('c1', $$public.admin_review_item('photo', '35000000-0000-0000-0002-000000000001', 'approve')$$), 'ok', 'rejet annulé');
select is((select count(*)::int from public.public_restaurant_photos where restaurant_id = pg_temp.rid(4)), 1, 'photo de nouveau publique');

select is(pg_temp.act('c1', $$public.admin_review_item('restaurant', pg_temp.rid(4), 'approve')$$), 'ok', 'fiche approuvée');
select is((select reviewed_at is not null from public.restaurants where id = pg_temp.rid(4)), true, 'elle sort de la file');
select pg_temp.mk(5);
select is(pg_temp.act('c1', $$public.admin_review_item('restaurant', pg_temp.rid(5), 'reject', 'Établissement fictif')$$), 'ok', 'fiche rejetée');
select is(pg_temp.state(5), 'suspended/false/false', 'rejeter une fiche la suspend');
select is((select count(*)::int from public.audit_logs where resource_id = pg_temp.rid(5) and action in ('restaurant.suspend', 'restaurant.reject')
           and after_state ->> 'reason' = 'Établissement fictif'), 2, 'suspension et rejet tracés avec le motif');

-- ---------------------------------------------------------------------------------------------------------
-- 8. Localités saisies à la main
-- ---------------------------------------------------------------------------------------------------------
select pg_temp.mk(6);
select pg_temp.mk(7);
select pg_temp.mk(8);
select pg_temp.mk(9);
update public.restaurants set manual_locality = 'Village ' || right(slug, 1) where id in (pg_temp.rid(6), pg_temp.rid(7), pg_temp.rid(8), pg_temp.rid(9));

select is(pg_temp.act('c1', $$public.admin_review_item('manual_locality', pg_temp.rid(6), 'approve')$$), 'ok', 'localité approuvée');
select is((select manual_locality || '/' || (manual_locality_reviewed_at is not null) from public.restaurants where id = pg_temp.rid(6)), 'Village 6/true', 'conservée et vérifiée');
select is(pg_temp.act('c1', $$public.admin_review_item('manual_locality', pg_temp.rid(7), 'reject', 'Nom injurieux')$$), 'ok', 'localité rejetée');
select is((select manual_locality from public.restaurants where id = pg_temp.rid(7)), null, 'effacée');
select is((select before_state ->> 'manual_locality' from public.audit_logs where action = 'locality.reject' and resource_id = pg_temp.rid(7)), 'Village 7',
  'le texte effacé reste dans le journal');
select is(pg_temp.act('c1', $$public.admin_attach_locality(pg_temp.rid(8), '35000000-0000-0000-0000-0000000000c1', 'Rattachement')$$), 'invalid_unit',
  'une unité d''un autre pays est refusée');
select is(pg_temp.act('c1', $$public.admin_attach_locality(pg_temp.rid(8), '35000000-0000-0000-0000-0000000000b1', 'Rattachement')$$), 'incomplete_chain',
  'un niveau obligatoire ne peut pas disparaître');
select is(pg_temp.act('c1', $$public.admin_attach_locality(pg_temp.rid(8), '35000000-0000-0000-0000-0000000000a4', 'Village retrouvé')$$), 'ok',
  'rattachement à une localité officielle');
select is((select locality_id::text || '/' || coalesce(manual_locality, '-') || '/' || commune_id::text from public.restaurants where id = pg_temp.rid(8)),
  '35000000-0000-0000-0000-0000000000a4/-/35000000-0000-0000-0000-0000000000a3', 'chaîne complète, texte saisi remplacé');
select is(pg_temp.act('c1', $$public.admin_attach_locality(pg_temp.rid(9), '35000000-0000-0000-0000-0000000000a3', 'Commune confirmée')$$), 'ok',
  'rattachement à la commune');
select is((select manual_locality || '/' || (manual_locality_reviewed_at is not null) || '/' || coalesce(locality_id::text, '-') from public.restaurants where id = pg_temp.rid(9)),
  'Village 9/true/-', 'plus haut que la localité : le texte saisi est conservé');

-- ---------------------------------------------------------------------------------------------------------
-- 9. Menus désactivés par l'administration
-- ---------------------------------------------------------------------------------------------------------
update public.menu_categories set start_time = '12:00', end_time = '15:00', is_active = true where restaurant_id = pg_temp.rid(4) and kind = 'lunch';
insert into public.restaurant_menus (id, restaurant_id, category_id, name)
  select '35000000-0000-0000-0004-000000000001', pg_temp.rid(4), id, 'Plat du jour'
  from public.menu_categories where restaurant_id = pg_temp.rid(4) and kind = 'lunch';
create function pg_temp.menus() returns integer language sql as $fn$
  select count(*)::int from public.public_restaurant_menus where restaurant_id = pg_temp.rid(4);
$fn$;
select is(pg_temp.menus(), 1, 'menu public');
select is(pg_temp.act('c1', $$public.admin_set_content_block('menu', '35000000-0000-0000-0004-000000000001', true, 'Contenu interdit')$$), 'ok', 'menu désactivé');
select is(pg_temp.menus(), 0, 'retiré du public');
select is(pg_temp.act('c1', $$public.admin_set_content_block('menu', '35000000-0000-0000-0004-000000000001', true, 'Contenu interdit')$$), 'invalid_status', 'déjà désactivé');
select is(pg_temp.call('b1', $$update public.restaurant_menus set is_active = true where id = '35000000-0000-0000-0004-000000000001' returning 'ok'$$), 'ok',
  'le restaurateur peut toujours activer son menu…');
select is(pg_temp.menus(), 0, '… mais la désactivation administrative demeure');
select is(pg_temp.call('b1', $$update public.restaurant_menus set blocked_at = null where id = '35000000-0000-0000-0004-000000000001' returning 'ok'$$), 'err:42501',
  'il ne peut pas la lever');
select is(pg_temp.act('c1', $$public.admin_set_content_block('menu', '35000000-0000-0000-0004-000000000001', false, 'Corrigé')$$), 'ok', 'menu rétabli');
select is(pg_temp.menus(), 1, 'de nouveau public');
select is(pg_temp.act('c1', format($q$public.admin_set_content_block('category', %L, true, 'Contenu interdit')$q$,
  (select id from public.menu_categories where restaurant_id = pg_temp.rid(4) and kind = 'lunch'))), 'ok', 'catégorie désactivée');
select is(pg_temp.menus(), 0, 'les menus de la catégorie disparaissent');
select is((select count(*)::int from public.audit_logs where action in ('menu.block', 'menu.unblock', 'menu_category.block') and after_state ->> 'reason' is not null), 3,
  'chaque action sur les menus est tracée avec son motif');

-- ---------------------------------------------------------------------------------------------------------
-- 10. Abonnements gérés à la main
-- ---------------------------------------------------------------------------------------------------------
select pg_temp.mk(10);
select pg_temp.expire(10);
select is(pg_temp.state(10), 'inactive/false/false', 'expiré et désactivé');
select is(pg_temp.act('c1', $$public.admin_manage_subscription(pg_temp.sub(10), 'extend', 'Geste commercial', 0)$$), 'err:22023', 'zéro jour refusé');
select is(pg_temp.act('c1', $$public.admin_manage_subscription(pg_temp.sub(10), 'extend', 'Geste commercial', 366)$$), 'err:22023', 'plus d''un an refusé');
select is(pg_temp.act('c1', $$public.admin_manage_subscription(pg_temp.sub(10), 'extend', 'Geste commercial', 10)$$), 'ok', 'prolongation exceptionnelle');
select is(pg_temp.sub_status(10) || ' ' || pg_temp.state(10), 'active active/true/false', 'abonnement actif, restaurant réactivé et visible');
select ok((select expires_at between now() + interval '9 days 23 hours' and now() + interval '10 days 1 hour' from public.subscriptions where restaurant_id = pg_temp.rid(10)),
  'dix jours à compter d''aujourd''hui');
select is(pg_temp.act('c1', $$public.admin_manage_subscription(pg_temp.sub(10), 'extend', 'Encore cinq', 5)$$), 'ok', 'prolongation d''un abonnement actif');
select ok((select expires_at between now() + interval '14 days 23 hours' and now() + interval '15 days 1 hour' from public.subscriptions where restaurant_id = pg_temp.rid(10)),
  'ajoutés à l''échéance en cours');
select is(pg_temp.act('c1', $$public.admin_manage_subscription(pg_temp.sub(10), 'suspend', 'Litige en cours')$$), 'ok', 'suspension');
select is(pg_temp.sub_status(10) || ' ' || pg_temp.state(10), 'suspended active/false/false', 'invisible');
select is(pg_temp.payable(10), 'subscription_not_payable', 'un abonnement suspendu ne se paie pas');
select is(pg_temp.act('c1', $$public.admin_manage_subscription(pg_temp.sub(10), 'reinstate', 'Litige réglé')$$), 'ok', 'rétablissement');
select is(pg_temp.sub_status(10) || ' ' || pg_temp.state(10), 'active active/true/false', 'de nouveau visible');
select is(pg_temp.act('c1', $$public.admin_manage_subscription(pg_temp.sub(10), 'suspend', 'Litige en cours')$$), 'ok', 'nouvelle suspension');
update public.subscriptions set started_at = now() - interval '40 days', expires_at = now() - interval '1 day' where restaurant_id = pg_temp.rid(10);
select is(pg_temp.act('c1', $$public.admin_manage_subscription(pg_temp.sub(10), 'reinstate', 'Litige réglé')$$), 'ok', 'rétablissement après l''échéance');
select is(pg_temp.sub_status(10) || ' ' || pg_temp.state(10), 'expired inactive/false/false', 'expiré, restaurant désactivé comme à l''expiration');
select is(pg_temp.act('c1', $$public.admin_manage_subscription(pg_temp.sub(10), 'cancel', 'Fin demandée')$$), 'invalid_status', 'un abonnement expiré ne s''annule pas');
select is(pg_temp.act('c1', $$public.admin_manage_subscription(pg_temp.sub(1), 'cancel', 'Fin demandée')$$), 'ok', 'annulation d''un abonnement actif');
select is(pg_temp.sub_status(1) || ' ' || pg_temp.state(1), 'canceled active/false/false', 'annulé : invisible');
select is(pg_temp.act('c1', $$public.admin_manage_subscription(pg_temp.sub(1), 'extend', 'Trop tard', 5)$$), 'invalid_status', 'un abonnement annulé ne se prolonge pas');
select is(pg_temp.act('c1', $$public.admin_manage_subscription(pg_temp.sub(3), 'extend', 'Jamais payé', 5)$$), 'invalid_status', 'jamais payé : rien à prolonger');
select is(pg_temp.audit('subscription.admin_cancel', pg_temp.sub(1)),
  '00000000-0000-0000-0000-0000000000c1|admin|success|active>canceled|Fin demandée', 'trace avec l''état avant, après et le motif');
select is((select count(*)::int from public.audit_logs where resource_id = pg_temp.sub(10) and action like 'subscription.admin\_%'), 6,
  'les six actions réussies sur cet abonnement sont tracées');

-- ---------------------------------------------------------------------------------------------------------
-- 11. Remboursement
-- ---------------------------------------------------------------------------------------------------------
select pg_temp.mk(11, 'pending_payment');
select is(pg_temp.payable(11), 'ok', 'paiement d''essai créé');
select public.process_payment_webhook(
  p_provider_code => 'mock', p_event_id => 'evt-35-ok', p_event_type => 'payment.succeeded',
  p_internal_reference => (select internal_reference from public.payments where restaurant_id = pg_temp.rid(11)),
  p_payload => '{}'::jsonb, p_provider_reference => 'prov-35', p_amount_minor => 3000, p_currency_code => 'XOF');
create function pg_temp.pay() returns uuid language sql security definer as $fn$
  select id from public.payments where restaurant_id = pg_temp.rid(11);
$fn$;
grant execute on function pg_temp.pay() to authenticated;
select is((select status::text from public.payments where id = pg_temp.pay()), 'succeeded', 'paiement confirmé');
select is(pg_temp.act('d1', $$public.admin_begin_refund(pg_temp.pay(), 'ab')$$), 'err:22023', 'remboursement sans motif refusé');
create temp table refund_request as
  select pg_temp.call('d1', $$select public.admin_begin_refund(pg_temp.pay(), 'Double paiement')::text$$)::jsonb as j;
select is((select (j ->> 'ok') || '/' || (j ->> 'amount_minor') || '/' || (j ->> 'provider_reference') from refund_request), 'true/3000/prov-35',
  'demande enregistrée : tout le montant');
select is(pg_temp.act('d1', $$public.admin_begin_refund(pg_temp.pay(), 'Double paiement')$$), 'refund_in_progress', 'jamais deux demandes à la fois');
select is(pg_temp.act('d1', format($q$public.admin_record_refund_reference(%L, 'rf-35')$q$, (select j ->> 'refund_id' from refund_request))), 'ok',
  'référence du prestataire enregistrée');
select is(public.process_payment_webhook(
  p_provider_code => 'mock', p_event_id => 'evt-35-rf', p_event_type => 'refund.succeeded',
  p_internal_reference => (select internal_reference from public.payments where id = pg_temp.pay()),
  p_payload => '{}'::jsonb, p_provider_reference => 'rf-35', p_amount_minor => 3000, p_currency_code => 'XOF') ->> 'outcome',
  'refunded', 'le webhook confirme le remboursement');
select is((select status::text from public.payments where id = pg_temp.pay()), 'refunded', 'paiement remboursé');
select is(pg_temp.act('d1', $$public.admin_begin_refund(pg_temp.pay(), 'Double paiement')$$), 'not_refundable', 'rien à rembourser deux fois');
select is((select after_state ->> 'reason' from public.audit_logs where action = 'refund.request' and resource_id = pg_temp.pay()), 'Double paiement',
  'remboursement tracé avec son motif');

-- ---------------------------------------------------------------------------------------------------------
-- 12. Exports tracés
-- ---------------------------------------------------------------------------------------------------------
select is(pg_temp.call('c2', $$select public.admin_log_export('restaurants', 3, '{}')::text$$), 'err:42501', 'sans exports:create : refusé');
select is(pg_temp.call('a1', $$select public.admin_log_export('restaurants', 3, '{}')::text$$), 'err:42501', 'restaurateur : refusé');
select is(pg_temp.call('c1', $$select public.admin_log_export('restaurants', 5001, '{}')::text$$), 'err:22023', 'plafond de lignes');
select is(pg_temp.call('c1', $$select public.admin_log_export('users', 3, '{}')::text$$), 'err:22023', 'liste non exportable');
select is(pg_temp.call('c1', $$select 'ok' from public.admin_log_export('payments', 3, '{"status": "succeeded"}')$$), 'ok', 'export tracé');
select is((select after_state ->> 'rows' from public.audit_logs where action = 'list.export' and resource_type = 'payments'), '3',
  'le journal garde le nombre de lignes');

select * from finish();
rollback;
