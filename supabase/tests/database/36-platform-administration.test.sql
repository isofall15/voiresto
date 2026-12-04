-- Administration de la plateforme (prompt 22, migration 20261204120000) :
--   - chaque écriture d'un compte connecté sur les référentiels, tarifs, publicités et paramètres est journalisée ; ni les
--     données de départ ni le serveur ne le sont ;
--   - les paramètres lus par l'application ont un type, des bornes et une sensibilité imposés par la base ;
--   - seuls les langues désactivées et le nombre de photos sont publics ; la limite de photos et les rappels les suivent ;
--   - une nouvelle version de tarif n'est jamais rétroactive : abonnements et paiements gardent leur montant ;
--   - les images de publicités sont dans un seau privé : seul « ads:manage » écrit, seul l'affichage en cours est lisible.
-- Ce test suppose une base de départ SANS restaurant (état d'après « supabase db reset »).
begin;

select no_plan();

-- ---------------------------------------------------------------------------------------------------------
-- Identités : S superadministrateur, M administrateur avec toutes les permissions non réservées (dont « ads:manage »,
-- « geography:manage » et « settings:manage »), V administrateur sans permission, R restaurateur.
-- ---------------------------------------------------------------------------------------------------------
set local session_replication_role = replica;
delete from public.administrative_regions;
delete from public.country_admin_levels;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000d1', 'super-36@exemple.test'),
  ('00000000-0000-0000-0000-0000000000c1', 'admin-tout-36@exemple.test'),
  ('00000000-0000-0000-0000-0000000000c2', 'admin-vide-36@exemple.test'),
  ('00000000-0000-0000-0000-0000000000a1', 'resto-36@exemple.test');
set local session_replication_role = origin;
insert into public.profiles (id, full_name, email)
  select id, 'Essai 36', email from auth.users where email like '%-36@exemple.test';
insert into public.user_roles (user_id, role) values
  ('00000000-0000-0000-0000-0000000000d1', 'superadmin'),
  ('00000000-0000-0000-0000-0000000000c1', 'admin'),
  ('00000000-0000-0000-0000-0000000000c2', 'admin'),
  ('00000000-0000-0000-0000-0000000000a1', 'restaurateur');
insert into public.user_permissions (user_id, permission_code)
  select '00000000-0000-0000-0000-0000000000c1', code from public.permissions where not is_reserved;

-- ---------------------------------------------------------------------------------------------------------
-- Outils
-- ---------------------------------------------------------------------------------------------------------
create function pg_temp.claims(p_user text)
returns text language sql as $fn$
  select json_build_object('sub', '00000000-0000-0000-0000-0000000000' || p_user, 'role', 'authenticated',
                           'aal', 'aal2', 'iss', 'https://essai.supabase.co/auth/v1')::text;
$fn$;

-- Exécute une requête d'une valeur avec le rôle voulu (« anon » si p_user est nul) : le résultat en texte, ou « err:SQLSTATE ».
create function pg_temp.call(p_user text, p_sql text)
returns text language plpgsql as $fn$
declare
  v_out text;
begin
  if p_user is null then
    set local role anon;
  else
    perform set_config('request.jwt.claims', pg_temp.claims(p_user), true);
    set local role authenticated;
  end if;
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

-- Nombre de lignes écrites par une instruction (« ok:N »), ou « err:SQLSTATE ».
create function pg_temp.run(p_user text, p_sql text)
returns text language plpgsql as $fn$
declare
  v_rows bigint;
  v_out text;
begin
  if p_user is null then
    set local role anon;
  else
    perform set_config('request.jwt.claims', pg_temp.claims(p_user), true);
    set local role authenticated;
  end if;
  begin
    execute p_sql;
    get diagnostics v_rows = row_count;
    v_out := 'ok:' || v_rows;
  exception when others then
    v_out := 'err:' || sqlstate;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return v_out;
end;
$fn$;

create function pg_temp.logged(p_action text) returns integer language sql as $fn$
  select count(*)::int from public.audit_logs where action = p_action;
$fn$;

create function pg_temp.setting(p_user text, p_key text, p_value text, p_sensitive boolean) returns text language sql as $fn$
  select pg_temp.run(p_user, format(
    'insert into public.platform_settings (key, value, is_sensitive) values (%L, %L::jsonb, %L)', p_key, p_value, p_sensitive));
$fn$;

-- ---------------------------------------------------------------------------------------------------------
-- 1. Journal des modifications d'un compte connecté
-- ---------------------------------------------------------------------------------------------------------
select is(
  (select count(*)::int from public.audit_logs where resource_type in ('country', 'currency', 'pricing_plan', 'payment_method')),
  0, 'les données de départ ne sont pas journalisées');

update public.countries set default_locale = default_locale, names = names || '{"en": "Serveur"}'::jsonb where iso2 = 'GH';
select is(pg_temp.logged('country.update'), 0, 'une écriture sans compte connecté (serveur, import) n''est pas journalisée');

select is(pg_temp.run('c1', $$update public.countries set names = names || '{"fr": "Sénégal (essai)"}'::jsonb where iso2 = 'SN'$$),
  'ok:1', 'geography:manage : corriger le nom d''un pays');
select is(
  (select actor_id::text || '|' || actor_role::text || '|' || resource_type || '|' || (before_state -> 'names' ->> 'fr') || '|' || (after_state -> 'names' ->> 'fr')
   from public.audit_logs where action = 'country.update'),
  '00000000-0000-0000-0000-0000000000c1|admin|country|Sénégal|Sénégal (essai)',
  'la correction est journalisée avec son auteur, avant et après');
select is(
  (select resource_id from public.audit_logs where action = 'country.update'),
  (select id from public.countries where iso2 = 'SN'),
  'la ressource journalisée est le pays modifié');

select is(pg_temp.run('c1', $$update public.countries set is_active = is_active where iso2 = 'SN'$$), 'ok:1',
  'écriture sans changement');
select is(pg_temp.logged('country.update'), 1, 'une écriture sans changement n''ajoute aucune ligne');

select is(pg_temp.run('c2', $$update public.countries set is_active = false where iso2 = 'SN'$$), 'ok:0',
  'sans permission : aucune ligne modifiée');
select is(pg_temp.logged('country.update'), 1, 'et rien n''est journalisé');

-- ---------------------------------------------------------------------------------------------------------
-- 2. Moyens de paiement par pays : « pricing:manage » seulement
-- ---------------------------------------------------------------------------------------------------------
select is(pg_temp.run('c1', $$insert into public.country_payment_methods (country_id, method, is_active)
    select id, 'orange_money', true from public.countries where iso2 = 'SN'$$), 'err:42501',
  'geography:manage ne gère plus les moyens de paiement');
select is(pg_temp.run('d1', $$insert into public.country_payment_methods (country_id, method, is_active)
    select id, 'orange_money', true from public.countries where iso2 = 'SN' on conflict do nothing$$) like 'ok:%', true,
  'le superadministrateur les gère');
select is(pg_temp.run('d1', $$update public.country_payment_methods set is_active = false
    where method = 'orange_money' and country_id = (select id from public.countries where iso2 = 'SN')$$), 'ok:1',
  'désactivation d''un moyen de paiement');
select is(
  (select resource_id from public.audit_logs where action = 'payment_method.update'),
  (select id from public.countries where iso2 = 'SN'),
  'le journal désigne le pays du moyen de paiement');

-- ---------------------------------------------------------------------------------------------------------
-- 3. Paramètres : types, bornes et sensibilité
-- ---------------------------------------------------------------------------------------------------------
select is(pg_temp.setting('d1', 'sponsored.radius_km', '0', true), 'err:23514', 'rayon 0 refusé');
select is(pg_temp.setting('d1', 'sponsored.radius_km', '101', true), 'err:23514', 'rayon 101 refusé');
select is(pg_temp.setting('d1', 'sponsored.radius_km', '"5"', true), 'err:23514', 'rayon en texte refusé');
select is(pg_temp.setting('d1', 'sponsored.radius_km', '2.5', true), 'err:23514', 'rayon non entier refusé');
select is(pg_temp.setting('d1', 'sponsored.radius_km', '5', false), 'err:23514', 'le rayon est un paramètre sensible');
select is(pg_temp.setting('d1', 'photos.max_per_restaurant', '9', true), 'err:23514', 'jamais plus de huit photos');
select is(pg_temp.setting('d1', 'photos.max_per_restaurant', '0', true), 'err:23514', 'au moins une photo');
select is(pg_temp.setting('d1', 'reminders.days_before', '[]', true), 'err:23514', 'au moins un rappel');
select is(pg_temp.setting('d1', 'reminders.days_before', '[1, 1]', true), 'err:23514', 'rappels distincts');
select is(pg_temp.setting('d1', 'reminders.days_before', '[31]', true), 'err:23514', 'rappel à 30 jours au plus');
select is(pg_temp.setting('d1', 'reminders.days_before', '[1, 2, 3, 4]', true), 'err:23514', 'trois rappels au plus');
select is(pg_temp.setting('d1', 'reminders.days_before', '["1"]', true), 'err:23514', 'rappels en nombres');
select is(pg_temp.setting('d1', 'reminders.days_before', '7', true), 'err:23514', 'rappels en liste');
select is(pg_temp.setting('d1', 'languages.disabled', '["fr"]', false), 'err:23514', 'le français ne se désactive jamais');
select is(pg_temp.setting('d1', 'languages.disabled', '["de"]', false), 'err:23514', 'langue inconnue refusée');
select is(pg_temp.setting('d1', 'languages.disabled', '["pt"]', true), 'err:23514', 'la liste des langues n''est pas sensible');

select is(pg_temp.setting('c1', 'sponsored.radius_km', '10', true), 'err:42501',
  'un paramètre sensible est réservé à « settings:manage_sensitive »');
select is(pg_temp.setting('c2', 'languages.disabled', '["pt"]', false), 'err:42501', 'sans permission : refus');

select is(pg_temp.call(null, 'select public.platform_public_settings()::text')::jsonb,
  '{"disabled_locales": [], "max_photos": 8}'::jsonb, 'sans paramètre, les valeurs par défaut sont publiques');
select is(pg_temp.call(null, 'select count(*)::text from public.platform_settings'), 'err:42501',
  'un visiteur ne lit pas la table des paramètres');

select is(pg_temp.setting('c1', 'languages.disabled', '["pt"]', false), 'ok:1', '« settings:manage » désactive une langue');
select is(pg_temp.setting('d1', 'photos.max_per_restaurant', '2', true), 'ok:1', 'le superadministrateur limite les photos');
select is(pg_temp.setting('d1', 'reminders.days_before', '[2, 10]', true), 'ok:1', 'le superadministrateur choisit les rappels');
select is(pg_temp.call(null, 'select public.platform_public_settings()::text')::jsonb,
  '{"disabled_locales": ["pt"], "max_photos": 2}'::jsonb, 'les valeurs publiques suivent les paramètres');
select is(pg_temp.logged('platform_setting.create'), 3, 'chaque paramètre créé est journalisé');
select is(pg_temp.run('d1', $$update public.platform_settings set value = '3'::jsonb where key = 'photos.max_per_restaurant'$$),
  'ok:1', 'modification d''un paramètre');
select is(
  (select (before_state ->> 'value') || '>' || (after_state ->> 'value') from public.audit_logs where action = 'platform_setting.update'),
  '2>3', 'l''historique garde l''ancienne et la nouvelle valeur');
select is(pg_temp.run('d1', $$update public.platform_settings set value = '20'::jsonb where key = 'photos.max_per_restaurant'$$),
  'err:23514', 'une modification est contrôlée comme une création');

-- ---------------------------------------------------------------------------------------------------------
-- 4. La limite de photos et les rappels suivent les paramètres
-- ---------------------------------------------------------------------------------------------------------
create function pg_temp.mk(p_n integer, p_expires interval) returns uuid language plpgsql as $fn$
declare
  v_id uuid := ('36000000-0000-0000-0000-' || lpad(p_n::text, 12, '0'))::uuid;
begin
  insert into public.restaurants (id, owner_id, slug, name, country_id, neighborhood, phone_country_code, phone_number, latitude, longitude)
  select v_id, '00000000-0000-0000-0000-0000000000a1', 'essai-36-' || p_n, 'Essai ' || p_n, c.id, 'Plateau', '221',
         '77' || lpad(p_n::text, 7, '0'), 14.69, -17.44
  from public.countries as c where c.iso2 = 'SN';
  update public.restaurants set status = 'active' where id = v_id;
  update public.subscriptions
  set status = 'active', started_at = now() - interval '10 days', expires_at = now() + p_expires, amount_minor = 3000, currency_code = 'XOF',
      pricing_plan_id = (select id from public.pricing_plans where plan_code = 'restaurant_base' and currency_code = 'XOF' and is_active)
  where restaurant_id = v_id;
  return v_id;
end;
$fn$;

select pg_temp.mk(1, interval '36 hours');
select pg_temp.mk(2, interval '9 days');
select pg_temp.mk(3, interval '20 days');

create function pg_temp.photo(p_n integer) returns text language plpgsql as $fn$
begin
  insert into public.restaurant_photos (restaurant_id, storage_path, position, is_primary, alt_text, content_type, width, height, byte_size)
  values ('36000000-0000-0000-0000-000000000001',
          '36000000-0000-0000-0000-000000000001/36000000-0000-0000-0000-0000000000f' || p_n || '.webp',
          p_n, p_n = 0, 'Essai', 'image/webp', 1200, 900, 100000);
  return 'ok';
exception when others then
  return 'err:' || sqlstate;
end;
$fn$;
select is(pg_temp.photo(0) || ',' || pg_temp.photo(1) || ',' || pg_temp.photo(2), 'ok,ok,ok', 'trois photos acceptées');
select is(pg_temp.photo(3), 'err:23514', 'la quatrième est refusée : la limite suit le paramètre');

select public.enqueue_expiry_reminders();
select is(
  (select string_agg(right(restaurant_id::text, 1) || ':' || (payload ->> 'days'), ',' order by restaurant_id)
   from public.notifications where type = 'subscription_expiring' and channel = 'in_app'),
  '1:2,2:10', 'les rappels suivent les jours du paramètre');

-- ---------------------------------------------------------------------------------------------------------
-- 5. Tarifs versionnés, jamais rétroactifs
-- ---------------------------------------------------------------------------------------------------------
create temp table before_price as
  select s.amount_minor, s.pricing_plan_id, s.expires_at from public.subscriptions as s
  where s.restaurant_id = '36000000-0000-0000-0000-000000000001';
create temp table old_plan as
  select id from public.pricing_plans where plan_code = 'restaurant_base' and currency_code = 'XOF' and is_active;
select public.begin_subscription_payment('36000000-0000-0000-0000-000000000001', 'mock', 'wave', (select id from old_plan), 30, null);

select is(pg_temp.call(null, $$select public.admin_create_price_version('restaurant_base', 'XOF', 3500)::text$$), 'err:42501',
  'un visiteur ne crée pas de tarif');
select is(pg_temp.call('c1', $$select public.admin_create_price_version('restaurant_base', 'XOF', 3500)::text$$), 'err:42501',
  'sans « pricing:manage » : refus, et rien n''est clos');
select is((select count(*)::int from public.pricing_plans where currency_code = 'XOF' and plan_code = 'restaurant_base' and effective_to is not null), 0,
  'le tarif en vigueur est resté ouvert');
select is(pg_temp.call('d1', $$select public.admin_create_price_version('restaurant_base', 'XOF', 3500, now() - interval '1 day')::text$$),
  'err:22023', 'jamais de tarif rétroactif');
select is(pg_temp.call('d1', $$select public.admin_create_price_version('restaurant_base', 'XOF', 0)::text$$), 'err:22023', 'montant nul refusé');
select is(pg_temp.call('d1', $$select public.admin_create_price_version('autre', 'XOF', 3500)::text$$), 'err:22023', 'produit inconnu refusé');
select is(pg_temp.call('d1', $$select public.admin_create_price_version('restaurant_base', 'AAA', 3500)::text$$)::jsonb ->> 'code',
  'unknown_currency', 'devise inconnue refusée');
select is(pg_temp.call('d1', $$select public.admin_create_price_version('restaurant_base', 'XOF', 3500)::text$$)::jsonb ->> 'ok',
  'true', 'nouvelle version créée');
select is(
  (select count(*)::int from public.pricing_plans where id = (select id from old_plan) and effective_to is not null and amount_minor = 3000),
  1, 'l''ancienne version est close, son montant inchangé');
select results_eq(
  $$select s.amount_minor, s.pricing_plan_id, s.expires_at from public.subscriptions as s where s.restaurant_id = '36000000-0000-0000-0000-000000000001'$$,
  'select amount_minor, pricing_plan_id, expires_at from before_price',
  'l''abonnement existant garde son montant, son tarif et son échéance');
select is(
  (select amount_minor::int from public.payments where restaurant_id = '36000000-0000-0000-0000-000000000001'), 3000,
  'le paiement déjà ouvert garde son montant');
select is(pg_temp.logged('pricing_plan.create'), 1, 'la nouvelle version est journalisée');
select is(pg_temp.logged('pricing_plan.update'), 1, 'la clôture de l''ancienne aussi');
select is(pg_temp.call('d1', $$select public.admin_create_price_version('restaurant_sponsorship', 'XOF', 5000, now() + interval '10 days')::text$$)::jsonb ->> 'ok',
  'true', 'tarif de mise en avant programmé');
select is(pg_temp.call('d1', $$select public.admin_create_price_version('restaurant_sponsorship', 'XOF', 6000)::text$$)::jsonb ->> 'code',
  'later_version_exists', 'une version ne se glisse pas avant une version programmée');

-- ---------------------------------------------------------------------------------------------------------
-- 6. Publicités : adresse contrôlée, journal, images
-- ---------------------------------------------------------------------------------------------------------
create function pg_temp.ad(p_user text, p_url text, p_image text, p_status text) returns text language sql as $fn$
  select pg_temp.run(p_user, format(
    'insert into public.advertisements (advertiser_name, title, image_path, target_url, placement_code, starts_at, ends_at, status)
     values (%L, %L, %L, %L, %L, now() - interval ''1 day'', now() + interval ''1 day'', %L)',
    'Annonceur', 'Essai ' || p_status, p_image, p_url, 'home_bottom', p_status));
$fn$;

select is(pg_temp.ad('c1', 'javascript:alert(1)', null, 'draft'), 'err:23514', 'adresse « javascript: » refusée par la base');
select is(pg_temp.ad('c1', 'http://exemple.test', null, 'draft'), 'err:23514', 'adresse non chiffrée refusée');
select is(pg_temp.ad('c1', 'data:text/html,x', null, 'draft'), 'err:23514', 'adresse « data: » refusée');
select is(pg_temp.ad('c2', 'https://exemple.test', null, 'draft'), 'err:42501', 'sans « ads:manage » : refus');
select is(pg_temp.ad('c1', 'https://exemple.test/a', '36000000-0000-0000-0000-0000000000a1.webp', 'active'), 'ok:1', 'publicité active créée');
select is(pg_temp.ad('c1', 'https://exemple.test/b', '36000000-0000-0000-0000-0000000000a2.webp', 'draft'), 'ok:1', 'publicité en brouillon créée');
select is(pg_temp.logged('advertisement.create'), 2, 'les créations sont journalisées');

select is((select count(*)::int from storage.buckets where id = 'ad-images' and not public and file_size_limit = 524288
             and allowed_mime_types = array['image/jpeg', 'image/webp']), 1,
  'seau privé, 512 Kio, JPEG ou WebP seulement');

create function pg_temp.upload(p_user text, p_name text) returns text language sql as $fn$
  select pg_temp.run(p_user, format('insert into storage.objects (bucket_id, name) values (%L, %L)', 'ad-images', p_name));
$fn$;
select is(pg_temp.upload(null, '36000000-0000-0000-0000-0000000000a3.webp'), 'err:42501', 'un visiteur ne dépose aucune image');
select is(pg_temp.upload('a1', '36000000-0000-0000-0000-0000000000a3.webp'), 'err:42501', 'un restaurateur non plus');
select is(pg_temp.upload('c2', '36000000-0000-0000-0000-0000000000a3.webp'), 'err:42501', 'ni un administrateur sans permission');
select is(pg_temp.upload('c1', 'banniere.svg'), 'err:42501', 'nom libre et format SVG refusés');
select is(pg_temp.upload('c1', 'dossier/36000000-0000-0000-0000-0000000000a3.webp'), 'err:42501', 'sous-dossier refusé');
select is(pg_temp.upload('c1', '36000000-0000-0000-0000-0000000000a1.webp'), 'ok:1', '« ads:manage » dépose l''image');
select is(pg_temp.upload('c1', '36000000-0000-0000-0000-0000000000a2.webp'), 'ok:1', 'seconde image déposée');

select is(pg_temp.call(null, $$select string_agg(right(name, 7), ',' order by name) from storage.objects where bucket_id = 'ad-images'$$),
  'a1.webp', 'un visiteur ne voit que l''image de la publicité en cours');
select is(pg_temp.call('c2', $$select string_agg(right(name, 7), ',' order by name) from storage.objects where bucket_id = 'ad-images'$$),
  'a1.webp', 'sans permission, un administrateur n''en voit pas davantage');
select is(pg_temp.call('c1', $$select count(*)::text from storage.objects where bucket_id = 'ad-images'$$), '2',
  '« ads:manage » voit toutes les images');
select is(pg_temp.run(null, $$update public.advertisements set status = 'ended'$$), 'err:42501', 'un visiteur ne modifie aucune publicité');

select * from finish();
rollback;
