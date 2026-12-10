-- Matrice d'accès : géographie, tarifs, publicités et paramètres (prompt 08, docs/roles-permissions.md 5.3, 5.4 et 5.5).
-- Un administrateur n'accède qu'à ce que ses permissions autorisent ; seul le superadministrateur gère les rôles et
-- les paramètres sensibles.
begin;

select plan(287);

-- Départ « sans géographie » (état d'avant le prompt 13) : les graines chargent désormais les subdivisions et les niveaux
-- du pays pilote (Sénégal), dont trois niveaux obligatoires. Ce test crée ses propres restaurants (et, selon le cas, ses propres
-- niveaux) dans ce pays : il repart d'une base sans géographie, comme avant. Le retrait reste local à la transaction (annulée à la
-- fin) ; les gâchettes ordinaires sont suspendues le temps du retrait (clés étrangères entre subdivisions).
set local session_replication_role = replica;
delete from public.administrative_regions where country_id = (select id from public.countries where iso2 = 'SN');
delete from public.country_admin_levels where country_id = (select id from public.countries where iso2 = 'SN');
set local session_replication_role = origin;

-- ---------------------------------------------------------------------------------------------------------
-- Identités : propriétaire A, autre restaurateur B, administrateur sans permission, administrateur avec une
-- permission individuelle (users:read) et superadministrateur. Des administrateurs « à permission unique » et
-- « toutes sauf une » sont créés pour CHAQUE permission non réservée du catalogue.
-- ---------------------------------------------------------------------------------------------------------
-- Fixtures : ce test crée lui-même profils et rôles. La gâchette d'inscription (testée dans 24-signup-trigger) est
-- donc contournée le temps de créer les comptes Auth (replica = les gâchettes ordinaires ne s'exécutent pas).
set local session_replication_role = replica;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'a@exemple.test'), ('00000000-0000-0000-0000-0000000000b1', 'b@exemple.test'), ('00000000-0000-0000-0000-0000000000c1', 'sans-permission@exemple.test'),
  ('00000000-0000-0000-0000-0000000000c2', 'users-read@exemple.test'), ('00000000-0000-0000-0000-0000000000d1', 'super@exemple.test');
set local session_replication_role = origin;
insert into public.profiles (id, full_name, email)
  select id, 'Essai ' || left(email, 3), email from auth.users where id in ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000d1');
insert into public.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'restaurateur'), ('00000000-0000-0000-0000-0000000000b1', 'restaurateur'), ('00000000-0000-0000-0000-0000000000c1', 'admin'), ('00000000-0000-0000-0000-0000000000c2', 'admin'), ('00000000-0000-0000-0000-0000000000d1', 'superadmin');
insert into public.user_permissions (user_id, permission_code) values ('00000000-0000-0000-0000-0000000000c2', 'users:read');

create temp table adm (perm text primary key, only_id uuid, others_id uuid);
do $$
declare
  p record;
  v_only uuid;
  v_others uuid;
begin
  -- « ALL » : toutes les permissions non réservées (aucune permission réservée n'est attribuable à un administrateur).
  v_only := gen_random_uuid();
  set local session_replication_role = replica;
  insert into auth.users (id, email) values (v_only, 'all-' || v_only || '@exemple.test');
  set local session_replication_role = origin;
  insert into public.profiles (id, full_name, email) values (v_only, 'Essai ALL', 'all-' || v_only || '@exemple.test');
  insert into public.user_roles (user_id, role) values (v_only, 'admin');
  insert into public.user_permissions (user_id, permission_code) select v_only, code from public.permissions where not is_reserved;
  insert into adm values ('ALL', v_only, v_only);
  for p in select code from public.permissions where not is_reserved loop
    v_only := gen_random_uuid();
    v_others := gen_random_uuid();
    set local session_replication_role = replica;
    insert into auth.users (id, email) values (v_only, 'only-' || v_only || '@exemple.test'), (v_others, 'oth-' || v_others || '@exemple.test');
    set local session_replication_role = origin;
    insert into public.profiles (id, full_name, email) values
      (v_only, 'Essai only', 'only-' || v_only || '@exemple.test'), (v_others, 'Essai oth', 'oth-' || v_others || '@exemple.test');
    insert into public.user_roles (user_id, role) values (v_only, 'admin'), (v_others, 'admin');
    insert into public.user_permissions (user_id, permission_code) values (v_only, p.code);
    insert into public.user_permissions (user_id, permission_code)
      select v_others, q.code from public.permissions as q where not q.is_reserved and q.code <> p.code;
    insert into adm values (p.code, v_only, v_others);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------
-- Données : cinq restaurants (R1 actif et visible, R2 brouillon de B, R3 suspendu, R4 actif mais abonnement échu
-- dans le temps, R5 inactif), leurs contenus, paiements, notifications, journal, paramètres, publicités,
-- référentiels.
-- ---------------------------------------------------------------------------------------------------------
insert into public.restaurants (id, owner_id, slug, name, country_id, neighborhood, phone_country_code, phone_number, latitude, longitude)
select v.id::uuid, v.owner::uuid, v.slug, v.name, c.id, 'Plateau', '221', '771234567', 14.69, -17.44
from public.countries as c,
  (values
    ('40000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000a1', 'mat-un', 'Mat Un'), ('40000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000b1', 'mat-deux', 'Mat Deux'),
    ('40000000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-0000000000a1', 'mat-trois', 'Mat Trois'), ('40000000-0000-0000-0000-0000000000e4', '00000000-0000-0000-0000-0000000000b1', 'mat-quatre', 'Mat Quatre'),
    ('40000000-0000-0000-0000-0000000000e5', '00000000-0000-0000-0000-0000000000a1', 'mat-cinq', 'Mat Cinq')
  ) as v (id, owner, slug, name)
where c.iso2 = 'SN';

update public.restaurants set status = 'active' where id in ('40000000-0000-0000-0000-0000000000e1', '40000000-0000-0000-0000-0000000000e3', '40000000-0000-0000-0000-0000000000e4', '40000000-0000-0000-0000-0000000000e5');
update public.subscriptions
  set status = 'active', amount_minor = 3000, currency_code = 'XOF', started_at = now() - interval '5 days',
      expires_at = now() + interval '30 days'
  where restaurant_id in ('40000000-0000-0000-0000-0000000000e1', '40000000-0000-0000-0000-0000000000e3', '40000000-0000-0000-0000-0000000000e5');
update public.subscriptions
  set status = 'active', amount_minor = 3000, currency_code = 'XOF', started_at = now() - interval '60 days',
      expires_at = now() - interval '1 day'
  where restaurant_id = '40000000-0000-0000-0000-0000000000e4';
update public.restaurants set status = 'suspended' where id = '40000000-0000-0000-0000-0000000000e3';
update public.restaurants set status = 'inactive' where id = '40000000-0000-0000-0000-0000000000e5';

insert into public.restaurant_photos (id, restaurant_id, storage_path, position, is_primary, alt_text, content_type, width, height, byte_size) values
  ('50000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-0000000000e1', '40000000-0000-0000-0000-0000000000e1/60000000-0000-0000-0000-000000000001.webp', 0, true, 'Salle', 'image/webp', 800, 600, 100000),
  ('50000000-0000-0000-0000-000000000003', '40000000-0000-0000-0000-0000000000e3', '40000000-0000-0000-0000-0000000000e3/60000000-0000-0000-0000-000000000001.webp', 0, true, 'Salle', 'image/webp', 800, 600, 100000);

update public.menu_categories set start_time = '11:00', end_time = '15:00', is_active = true
  where kind = 'lunch' and restaurant_id in ('40000000-0000-0000-0000-0000000000e1', '40000000-0000-0000-0000-0000000000e3');
insert into public.restaurant_menus (id, restaurant_id, category_id, name, is_active)
  select v.id::uuid, c.restaurant_id, c.id, v.name, v.active
  from (values ('70000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-0000000000e1', 'Thieb', true), ('70000000-0000-0000-0000-000000000002', '40000000-0000-0000-0000-0000000000e1', 'Menu caché', false), ('70000000-0000-0000-0000-000000000003', '40000000-0000-0000-0000-0000000000e3', 'Menu suspendu', true))
    as v (id, rid, name, active)
  join public.menu_categories as c on c.restaurant_id = v.rid::uuid and c.kind = 'lunch';

insert into public.payments (id, restaurant_id, subscription_id, purpose, amount_minor, currency_code, provider_code, method, status, confirmed_at, covers_from, covers_to, provider_reference)
  select '80000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-0000000000e1', s.id, 'subscription', 3000, 'XOF', 'wave', 'wave', 'succeeded', now(), now() - interval '1 day', now() + interval '29 days', 'ref-1'
  from public.subscriptions as s where s.restaurant_id = '40000000-0000-0000-0000-0000000000e1';
insert into public.payments (id, restaurant_id, subscription_id, purpose, amount_minor, currency_code, provider_code, method, status, provider_reference)
  select '80000000-0000-0000-0000-000000000002', '40000000-0000-0000-0000-0000000000e2', s.id, 'subscription', 3000, 'XOF', 'wave', 'wave', 'failed', 'ref-2'
  from public.subscriptions as s where s.restaurant_id = '40000000-0000-0000-0000-0000000000e2';
insert into public.webhook_events (id, provider_code, provider_event_id, signature_verified, processing_status, processed_at)
  values ('82000000-0000-0000-0000-000000000001', 'wave', 'evt-1', true, 'processed', now());
insert into public.payment_transactions (id, payment_id, type, status, amount_minor, currency_code, provider_code, provider_transaction_ref, webhook_event_id)
  values ('81000000-0000-0000-0000-000000000001', '80000000-0000-0000-0000-000000000001', 'charge', 'succeeded', 3000, 'XOF', 'wave', 'tx-1', '82000000-0000-0000-0000-000000000001');
insert into public.refunds (id, payment_id, amount_minor, currency_code, status) values ('83000000-0000-0000-0000-000000000001', '80000000-0000-0000-0000-000000000001', 1000, 'XOF', 'pending');
insert into public.sponsored_restaurants (id, restaurant_id, starts_at, ends_at, status)
  values ('84000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-0000000000e1', now(), now() + interval '30 days', 'pending');

insert into public.notifications (id, user_id, type, channel) values
  ('85000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'payment_succeeded', 'in_app'), ('85000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000b1', 'payment_succeeded', 'in_app');
insert into public.audit_logs (id, action, resource_type, outcome) values ('86000000-0000-0000-0000-000000000001', 'restaurant.suspend', 'restaurant', 'success');
insert into public.platform_settings (key, value, description, is_sensitive) values
  ('site.name', '"Nearesto"', 'Nom du site', false), ('payments.keys', '{}', 'Réglage de paiement', true);
insert into public.advertisements (id, advertiser_name, title, target_url, placement_code, starts_at, ends_at, status) values
  ('87000000-0000-0000-0000-000000000001', 'Annonceur', 'Pub active', 'https://exemple.test/pub', 'home_top', now() - interval '1 day', now() + interval '10 days', 'active'),
  ('87000000-0000-0000-0000-000000000002', 'Annonceur', 'Pub brouillon', 'https://exemple.test/brouillon', 'home_top', now() - interval '1 day', now() + interval '10 days', 'draft');
insert into public.pricing_plans (id, plan_code, currency_code, amount_minor, period_months, effective_from, is_active)
  values ('88000000-0000-0000-0000-000000000001', 'restaurant_base', 'XOF', 3500, 6, '2027-01-01 00:00:00+00', false);

insert into public.country_admin_levels (id, country_id, depth, code, labels, hierarchy_level, is_required)
  select v.id::uuid, c.id, v.depth, v.code, '{"fr": "Niveau"}'::jsonb, v.lvl::public.hierarchy_level, false
  from public.countries as c,
    (values ('30000000-0000-0000-0000-0000000000f1', 1, 'region', 'region'), ('30000000-0000-0000-0000-0000000000f2', 2, 'department', 'department')) as v (id, depth, code, lvl)
  where c.iso2 = 'SN';
insert into public.administrative_regions (id, country_id, level_id, code, name, source, data_version)
  select v.id::uuid, c.id, '30000000-0000-0000-0000-0000000000f1', v.code, v.name, 'essai', 'v0'
  from public.countries as c, (values ('31000000-0000-0000-0000-000000000001', 'R1', 'Région Un'), ('31000000-0000-0000-0000-000000000002', 'R2', 'Région Deux')) as v (id, code, name)
  where c.iso2 = 'SN';
insert into public.country_payment_methods (country_id, method, is_active)
  select id, 'wave', true from public.countries where iso2 = 'SN';

-- Fichiers de stockage de départ (insérés par le propriétaire de la base : hors RLS).
-- Préparation : ces fichiers sont posés APRÈS l'enregistrement de leur photo (une gâchette refuse un nom déjà enregistré).
set local session_replication_role = replica;
insert into storage.objects (bucket_id, name) values
  ('restaurant-photos', '40000000-0000-0000-0000-0000000000e1/60000000-0000-0000-0000-000000000001.webp'), ('restaurant-photos', '40000000-0000-0000-0000-0000000000e2/60000000-0000-0000-0000-000000000001.webp'),
  ('restaurant-photos', '40000000-0000-0000-0000-0000000000e3/60000000-0000-0000-0000-000000000001.webp'), ('restaurant-photos', '40000000-0000-0000-0000-0000000000e4/60000000-0000-0000-0000-000000000001.webp'),
  ('menu-photos', '40000000-0000-0000-0000-0000000000e1/60000000-0000-0000-0000-000000000001.webp'), ('menu-photos', '40000000-0000-0000-0000-0000000000e2/60000000-0000-0000-0000-000000000001.webp');
set local session_replication_role = origin;

-- Identifiants tirés de la base, substitués dans les requêtes d'essai ({cat_lunch_r1}...) : le rôle d'essai ne
-- lit pas cette table.
create temp table fx (k text primary key, v text);
insert into fx
  select 'cat_' || c.kind || '_r' || right(c.restaurant_id::text, 1), c.id::text from public.menu_categories as c;
insert into fx
  select 'sub_r' || right(s.restaurant_id::text, 1), s.id::text from public.subscriptions as s;

-- Tentative d'une opération sous une identité : retourne « ok:n » (n lignes lues ou modifiées) ou « err:SQLSTATE ».
-- Les effets sont annulés (sous-transaction) : les données de départ ne bougent jamais.
create function pg_temp.attempt(p_role text, p_uid uuid, p_sql text)
returns text
language plpgsql
as $fn$
declare
  v_sql text := replace(p_sql, '{uid}', coalesce(p_uid::text, '00000000-0000-0000-0000-000000000000'));
  v_fx record;
  v_rows bigint;
  v_out text;
begin
  for v_fx in select k, v from fx loop
    v_sql := replace(v_sql, '{' || v_fx.k || '}', v_fx.v);
  end loop;
  -- L'API Storage supprime avec le rôle de l'appelant (les politiques s'appliquent) ; la protection de Supabase contre
  -- les suppressions SQL directes est levée pour l'essai : ce sont les POLITIQUES de suppression qu'on vérifie.
  perform set_config('storage.allow_delete_query', 'true', true);
  perform set_config('request.jwt.claims',
    case when p_uid is null then '' else json_build_object('sub', p_uid, 'role', p_role)::text end, true);
  execute format('set local role %I', p_role);
  begin
    execute v_sql;
    get diagnostics v_rows = row_count;
    v_out := 'ok:' || v_rows;
    raise exception 'annulation' using errcode = 'P0001';
  exception when others then
    if sqlerrm <> 'annulation' then
      v_out := 'err:' || sqlstate;
    end if;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return v_out;
end;
$fn$;

create function pg_temp.expected(p_token text)
returns text
language sql
as $fn$
  select case p_token when 'E' then 'err:42501' when 'N' then 'ok:0' when '1' then 'ok:1' else p_token end;
$fn$;


select is(
  pg_temp.attempt(i.role, i.uid, m.sql),
  pg_temp.expected(i.token),
  m.tbl || ' ' || m.op || ' [' || m.label || '] : ' || i.who
)
from (values
  ('countries', 'select', 'un pays', 'geography:manage'::text, $q$select 1 from public.countries where iso2 = 'SN'$q$, '1', '1', '1', '1', '1', '1', '1'),
  ('countries', 'insert', 'créer un pays', 'geography:manage'::text, $q$insert into public.countries (iso2, iso3, names, dial_code, currency_code, default_timezone, default_locale, phone_policy, economic_zone) values ('ZZ', 'ZZZ', '{"fr":"Z","en":"Z","es":"Z","pt":"Z","ar":"Z"}', '999', 'XOF', 'Africa/Dakar', 'fr', 'optional', 'other')$q$, 'E', 'E', 'E', 'E', '1', 'E', '1'),
  ('countries', 'update', 'modifier un pays', 'geography:manage'::text, $q$update public.countries set is_active = false where iso2 = 'SN'$q$, 'E', 'N', 'N', 'N', '1', 'N', '1'),
  ('countries', 'delete', 'supprimer un pays', 'geography:manage'::text, $q$delete from public.countries where iso2 = 'SN'$q$, 'E', 'E', 'E', 'E', 'E', 'E', 'E'),
  ('currencies', 'select', 'une devise', 'geography:manage'::text, $q$select 1 from public.currencies where code = 'XOF'$q$, '1', '1', '1', '1', '1', '1', '1'),
  ('currencies', 'insert', 'créer une devise', 'geography:manage'::text, $q$insert into public.currencies (code, name, decimals) values ('ZZZ', 'Essai', 2)$q$, 'E', 'E', 'E', 'E', '1', 'E', '1'),
  ('currencies', 'update', 'modifier une devise', 'geography:manage'::text, $q$update public.currencies set name = name where code = 'XOF'$q$, 'E', 'N', 'N', 'N', '1', 'N', '1'),
  ('currencies', 'delete', 'supprimer une devise', 'geography:manage'::text, $q$delete from public.currencies where code = 'XOF'$q$, 'E', 'E', 'E', 'E', 'E', 'E', 'E'),
  ('country_admin_levels', 'select', 'un niveau', 'geography:manage'::text, $q$select 1 from public.country_admin_levels where id = '30000000-0000-0000-0000-0000000000f2'$q$, '1', '1', '1', '1', '1', '1', '1'),
  ('country_admin_levels', 'insert', 'créer un niveau', 'geography:manage'::text, $q$insert into public.country_admin_levels (country_id, depth, code, labels, hierarchy_level, is_required) select id, 3, 'commune', '{"fr":"Commune"}', 'commune', false from public.countries where iso2 = 'SN'$q$, 'E', 'E', 'E', 'E', '1', 'E', '1'),
  ('country_admin_levels', 'update', 'modifier un niveau', 'geography:manage'::text, $q$update public.country_admin_levels set is_required = false where id = '30000000-0000-0000-0000-0000000000f2'$q$, 'E', 'N', 'N', 'N', '1', 'N', '1'),
  ('country_admin_levels', 'delete', 'supprimer un niveau', 'geography:manage'::text, $q$delete from public.country_admin_levels where id = '30000000-0000-0000-0000-0000000000f2'$q$, 'E', 'N', 'N', 'N', '1', 'N', '1'),
  ('country_payment_methods', 'select', 'un moyen de paiement', 'geography:manage'::text, $q$select 1 from public.country_payment_methods limit 1$q$, '1', '1', '1', '1', '1', '1', '1'),
  -- Phase 22 : les moyens de paiement par pays relèvent de la permission dédiée « pricing:manage » (réservée au
  -- superadministrateur) et non plus de « geography:manage ».
  ('country_payment_methods', 'insert', 'ajouter', 'pricing:manage'::text, $q$insert into public.country_payment_methods (country_id, method, is_active) select id, 'orange_money', true from public.countries where iso2 = 'SN'$q$, 'E', 'E', 'E', 'E', 'E', 'E', '1'),
  ('country_payment_methods', 'update', 'modifier', 'pricing:manage'::text, $q$update public.country_payment_methods set is_active = false where method = 'wave'$q$, 'E', 'N', 'N', 'N', 'N', 'N', '1'),
  ('country_payment_methods', 'delete', 'supprimer', 'pricing:manage'::text, $q$delete from public.country_payment_methods where method = 'wave'$q$, 'E', 'N', 'N', 'N', 'N', 'N', '1'),
  ('administrative_regions', 'select', 'une subdivision', 'geography:manage'::text, $q$select 1 from public.administrative_regions where id = '31000000-0000-0000-0000-000000000001'$q$, '1', '1', '1', '1', '1', '1', '1'),
  ('administrative_regions', 'insert', 'créer une subdivision', 'geography:manage'::text, $q$insert into public.administrative_regions (country_id, level_id, code, name, source, data_version) select id, '30000000-0000-0000-0000-0000000000f1', 'R9', 'Région Neuf', 'essai', 'v0' from public.countries where iso2 = 'SN'$q$, 'E', 'E', 'E', 'E', '1', 'E', '1'),
  ('administrative_regions', 'update', 'modifier une subdivision', 'geography:manage'::text, $q$update public.administrative_regions set name = 'Région' where id = '31000000-0000-0000-0000-000000000002'$q$, 'E', 'N', 'N', 'N', '1', 'N', '1'),
  ('administrative_regions', 'delete', 'supprimer une subdivision', 'geography:manage'::text, $q$delete from public.administrative_regions where id = '31000000-0000-0000-0000-000000000002'$q$, 'E', 'N', 'N', 'N', '1', 'N', '1'),
  ('pricing_plans', 'select', 'un tarif actif', 'pricing:manage'::text, $q$select 1 from public.pricing_plans where currency_code = 'XOF' and is_active$q$, '1', '1', '1', '1', '1', '1', '1'),
  ('pricing_plans', 'select', 'une version inactive', 'pricing:manage'::text, $q$select 1 from public.pricing_plans where id = '88000000-0000-0000-0000-000000000001'$q$, 'N', 'N', 'N', 'N', 'N', 'N', '1'),
  ('pricing_plans', 'insert', 'créer une version', 'pricing:manage'::text, $q$insert into public.pricing_plans (plan_code, currency_code, amount_minor, period_months, effective_from, is_active) values ('restaurant_base', 'XOF', 8000, 3, '2027-02-01 00:00:00+00', true)$q$, 'E', 'E', 'E', 'E', 'E', 'E', '1'),
  ('pricing_plans', 'update', 'changer l''état', 'pricing:manage'::text, $q$update public.pricing_plans set is_active = true where id = '88000000-0000-0000-0000-000000000001'$q$, 'E', 'N', 'N', 'N', 'N', 'N', '1'),
  ('pricing_plans', 'update', 'changer le montant', 'pricing:manage'::text, $q$update public.pricing_plans set amount_minor = 1 where id = '88000000-0000-0000-0000-000000000001'$q$, 'E', 'E', 'E', 'E', 'E', 'E', 'E'),
  ('pricing_plans', 'delete', 'supprimer', 'pricing:manage'::text, $q$delete from public.pricing_plans where id = '88000000-0000-0000-0000-000000000001'$q$, 'E', 'E', 'E', 'E', 'E', 'E', 'E'),
  ('advertisements', 'select', 'une publicité active', 'ads:manage'::text, $q$select 1 from public.advertisements where id = '87000000-0000-0000-0000-000000000001'$q$, '1', '1', '1', '1', '1', '1', '1'),
  ('advertisements', 'select', 'une publicité en brouillon', 'ads:manage'::text, $q$select 1 from public.advertisements where id = '87000000-0000-0000-0000-000000000002'$q$, 'N', 'N', 'N', 'N', '1', 'N', '1'),
  ('advertisements', 'select', 'auteur interne', 'ads:manage'::text, $q$select created_by from public.advertisements where id = '87000000-0000-0000-0000-000000000001'$q$, 'E', '1', '1', '1', '1', '1', '1'),
  ('advertisements', 'insert', 'créer', 'ads:manage'::text, $q$insert into public.advertisements (advertiser_name, title, target_url, placement_code, starts_at, ends_at) values ('A', 'T', 'https://exemple.test/x', 'home_top', now(), now() + interval '1 day')$q$, 'E', 'E', 'E', 'E', '1', 'E', '1'),
  ('advertisements', 'update', 'modifier', 'ads:manage'::text, $q$update public.advertisements set title = 'Autre' where id = '87000000-0000-0000-0000-000000000001'$q$, 'E', 'N', 'N', 'N', '1', 'N', '1'),
  ('advertisements', 'delete', 'supprimer', 'ads:manage'::text, $q$delete from public.advertisements where id = '87000000-0000-0000-0000-000000000002'$q$, 'E', 'N', 'N', 'N', '1', 'N', '1'),
  ('platform_settings', 'select', 'paramètre ordinaire', 'settings:manage'::text, $q$select 1 from public.platform_settings where key = 'site.name'$q$, 'E', 'N', 'N', 'N', '1', 'N', '1'),
  ('platform_settings', 'select', 'paramètre sensible', 'settings:manage'::text, $q$select 1 from public.platform_settings where key = 'payments.keys'$q$, 'E', 'N', 'N', 'N', 'N', 'N', '1'),
  ('platform_settings', 'insert', 'créer un paramètre ordinaire', 'settings:manage'::text, $q$insert into public.platform_settings (key, value, is_sensitive) values ('site.essai', '1', false)$q$, 'E', 'E', 'E', 'E', '1', 'E', '1'),
  ('platform_settings', 'insert', 'créer un paramètre sensible', 'settings:manage'::text, $q$insert into public.platform_settings (key, value, is_sensitive) values ('site.secret', '1', true)$q$, 'E', 'E', 'E', 'E', 'E', 'E', '1'),
  ('platform_settings', 'update', 'modifier un paramètre ordinaire', 'settings:manage'::text, $q$update public.platform_settings set value = '2' where key = 'site.name'$q$, 'E', 'N', 'N', 'N', '1', 'N', '1'),
  ('platform_settings', 'update', 'modifier un paramètre sensible', 'settings:manage'::text, $q$update public.platform_settings set value = '2' where key = 'payments.keys'$q$, 'E', 'N', 'N', 'N', 'N', 'N', '1'),
  ('platform_settings', 'update', 'rendre un paramètre sensible', 'settings:manage'::text, $q$update public.platform_settings set is_sensitive = true where key = 'site.name'$q$, 'E', 'N', 'N', 'N', 'E', 'N', '1'),
  ('platform_settings', 'delete', 'supprimer un paramètre ordinaire', 'settings:manage'::text, $q$delete from public.platform_settings where key = 'site.name'$q$, 'E', 'N', 'N', 'N', '1', 'N', '1'),
  ('platform_settings', 'delete', 'supprimer un paramètre sensible', 'settings:manage'::text, $q$delete from public.platform_settings where key = 'payments.keys'$q$, 'E', 'N', 'N', 'N', 'N', 'N', '1')

) as m (tbl, op, label, perm, sql, ex_anon, ex_owner, ex_other, ex_none, ex_perm, ex_others, ex_super)
cross join lateral (values
  ('anon', null::uuid, m.ex_anon, 'visiteur'),
  ('authenticated', '00000000-0000-0000-0000-0000000000a1'::uuid, m.ex_owner, 'propriétaire'),
  ('authenticated', '00000000-0000-0000-0000-0000000000b1'::uuid, m.ex_other, 'autre restaurateur'),
  ('authenticated', '00000000-0000-0000-0000-0000000000c1'::uuid, m.ex_none, 'administrateur sans permission'),
  ('authenticated', coalesce((select only_id from adm where perm = m.perm), (select only_id from adm where perm = 'ALL')), m.ex_perm, 'administrateur avec la permission'),
  ('authenticated', coalesce((select others_id from adm where perm = m.perm), (select only_id from adm where perm = 'ALL')), m.ex_others, 'administrateur avec toutes les autres'),
  ('authenticated', '00000000-0000-0000-0000-0000000000d1'::uuid, m.ex_super, 'superadministrateur')
) as i (role, uid, token, who);

select * from finish();

rollback;
