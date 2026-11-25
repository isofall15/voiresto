-- Journal d'audit (ajout seul), publicité, restaurants sponsorisés, notifications, paramètres de la plateforme, et refus
-- des écritures d'un client sur les tables réservées au serveur.
begin;

select plan(59);

-- Fixtures : ce test crée lui-même profils et rôles. La gâchette d'inscription (testée dans 24-signup-trigger) est
-- donc contournée le temps de créer les comptes Auth (replica = les gâchettes ordinaires ne s'exécutent pas).
set local session_replication_role = replica;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'admin-audit@exemple.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'notifie@exemple.test');
set local session_replication_role = origin;
insert into public.profiles (id, full_name, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'Admin Audit', 'admin-audit@exemple.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'Notifié', 'notifie@exemple.test');
insert into public.restaurants (id, owner_id, slug, name, country_id, neighborhood, phone_country_code, phone_number, latitude, longitude)
select '40000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2', 'audit-resto', 'Audit Resto', c.id, 'Plateau', '221', '771234567', 14.69, -17.44
from public.countries c where c.iso2 = 'SN';

-- ---------------------------------------------------------------------------------------------------------
-- audit_logs : en ajout seul
-- ---------------------------------------------------------------------------------------------------------
select columns_are(
  'public', 'audit_logs',
  array['id', 'occurred_at', 'actor_id', 'actor_role', 'action', 'resource_type', 'resource_id', 'outcome', 'request_id', 'ip_hash', 'before_state', 'after_state'],
  'audit_logs : colonnes (acteur, action, ressource, avant, après, adresse IP hachée, horodatage)'
);
select lives_ok(
  $$ insert into public.audit_logs (id, actor_id, actor_role, action, resource_type, resource_id, request_id, ip_hash, before_state, after_state)
     values ('90000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', 'admin', 'restaurant.suspend', 'restaurant',
             '40000000-0000-0000-0000-0000000000a1', 'req-123', repeat('ab', 32), '{"status": "active"}', '{"status": "suspended"}') $$,
  'une entrée d''audit est ajoutée'
);
select is(
  (select outcome::text from public.audit_logs where id = '90000000-0000-0000-0000-0000000000a1'),
  'success',
  'le résultat vaut « success » par défaut'
);
select throws_ok(
  $$ update public.audit_logs set action = 'restaurant.activate' where id = '90000000-0000-0000-0000-0000000000a1' $$,
  '23001', null, 'audit_logs REFUSE UPDATE (même pour le serveur)'
);
select throws_ok(
  $$ update public.audit_logs set after_state = '{}' $$,
  '23001', null, 'audit_logs refuse UPDATE de masse'
);
select throws_ok(
  $$ delete from public.audit_logs where id = '90000000-0000-0000-0000-0000000000a1' $$,
  '23001', null, 'audit_logs REFUSE DELETE (même pour le serveur)'
);
select throws_ok(
  $$ delete from public.audit_logs $$,
  '23001', null, 'audit_logs refuse DELETE de masse'
);
select throws_ok(
  $$ truncate public.audit_logs $$,
  '23001', null, 'audit_logs refuse TRUNCATE'
);
select is(
  (select count(*)::int from public.audit_logs where id = '90000000-0000-0000-0000-0000000000a1'), 1,
  'l''entrée est toujours là après les tentatives de modification'
);
select throws_ok(
  $$ insert into public.audit_logs (action, resource_type) values ('Suspendre', 'restaurant') $$,
  '23514', null, 'une action doit avoir la forme « ressource.opération »'
);
select throws_ok(
  $$ insert into public.audit_logs (action, resource_type, ip_hash) values ('restaurant.view', 'restaurant', '203.0.113.7') $$,
  '23514', null, 'l''adresse IP en clair est refusée : seulement un condensé (64 caractères hexadécimaux)'
);
select throws_ok(
  $$ insert into public.audit_logs (action, resource_type, before_state) values ('restaurant.view', 'restaurant', '["liste"]') $$,
  '23514', null, 'l''état avant est un objet JSON'
);
select lives_ok(
  $$ insert into public.audit_logs (action, resource_type, outcome) values ('auth.login', 'session', 'denied') $$,
  'une action système (sans acteur) et un refus sont journalisables'
);
select throws_ok(
  $$ insert into public.audit_logs (action, resource_type, outcome) values ('auth.login', 'session', 'inconnu') $$,
  '22P02', null, 'un résultat hors énumération est refusé'
);
select has_index('public', 'audit_logs', 'audit_logs_occurred_at_idx', 'occurred_at', 'index sur occurred_at');
select has_index('public', 'audit_logs', 'audit_logs_resource_idx', array['resource_type', 'resource_id'], 'index sur (resource_type, resource_id)');
-- Le journal ne bloque ni n'est modifié par la suppression d'un compte (aucune clé étrangère vers profiles).
select is(
  (select count(*)::int from pg_constraint where conrelid = 'public.audit_logs'::regclass and contype = 'f'), 0,
  'audit_logs n''a aucune clé étrangère : la vie des comptes ne le touche jamais'
);
select lives_ok(
  $$ delete from auth.users where id = '00000000-0000-0000-0000-0000000000a1' $$,
  'supprimer le compte d''un acteur cité dans le journal est possible'
);
select is(
  (select actor_id::text from public.audit_logs where id = '90000000-0000-0000-0000-0000000000a1'),
  '00000000-0000-0000-0000-0000000000a1',
  'et l''entrée d''audit conserve l''identifiant de l''acteur, inchangée'
);

-- ---------------------------------------------------------------------------------------------------------
-- advertisements
-- ---------------------------------------------------------------------------------------------------------
select lives_ok(
  $$ insert into public.advertisements (advertiser_name, title, target_url, placement_code, starts_at, ends_at)
     values ('Marque Test', 'Campagne de rentrée', 'https://exemple.test/promo?x=1', 'home_banner', '2026-12-01', '2026-12-31') $$,
  'une publicité valide est enregistrée'
);
select is(
  (select status::text from public.advertisements where advertiser_name = 'Marque Test'), 'draft', 'une publicité est créée en brouillon'
);
select throws_ok(
  $$ insert into public.advertisements (advertiser_name, title, target_url, placement_code, starts_at, ends_at)
     values ('M', 'T', 'http://exemple.test', 'home_banner', '2026-12-01', '2026-12-31') $$,
  '23514', null, 'une adresse en HTTP (non sécurisée) est refusée'
);
select throws_ok(
  $$ insert into public.advertisements (advertiser_name, title, target_url, placement_code, starts_at, ends_at)
     values ('M', 'T', 'javascript:alert(1)', 'home_banner', '2026-12-01', '2026-12-31') $$,
  '23514', null, 'un schéma javascript: est refusé'
);
select throws_ok(
  $$ insert into public.advertisements (advertiser_name, title, target_url, placement_code, starts_at, ends_at)
     values ('M', 'T', 'https://exemple.test/a b', 'home_banner', '2026-12-01', '2026-12-31') $$,
  '23514', null, 'une adresse avec une espace est refusée'
);
select throws_ok(
  $$ insert into public.advertisements (advertiser_name, title, target_url, placement_code, starts_at, ends_at)
     values ('M', 'T', 'https://exemple.test', 'home_banner', '2026-12-31', '2026-12-01') $$,
  '23514', null, 'une fin avant le début est refusée'
);
select throws_ok(
  $$ insert into public.advertisements (advertiser_name, title, target_url, placement_code, starts_at, ends_at)
     values ('<b>M</b>', 'T', 'https://exemple.test', 'home_banner', '2026-12-01', '2026-12-31') $$,
  '23514', null, 'un nom d''annonceur avec du HTML est refusé'
);
select throws_ok(
  $$ insert into public.advertisements (advertiser_name, title, target_url, placement_code, locale, starts_at, ends_at)
     values ('M', 'T', 'https://exemple.test', 'home_banner', 'de', '2026-12-01', '2026-12-31') $$,
  '23514', null, 'une langue hors des cinq est refusée'
);
select throws_ok(
  $$ insert into public.advertisements (advertiser_name, title, target_url, placement_code, image_path, starts_at, ends_at)
     values ('M', 'T', 'https://exemple.test', 'home_banner', '../secret.png', '2026-12-01', '2026-12-31') $$,
  '23514', null, 'un chemin d''image avec remontée de dossier est refusé'
);

-- ---------------------------------------------------------------------------------------------------------
-- sponsored_restaurants
-- ---------------------------------------------------------------------------------------------------------
select lives_ok(
  $$ insert into public.sponsored_restaurants (id, restaurant_id, starts_at, ends_at, priority)
     values ('a1000000-0000-0000-0000-0000000000a1', '40000000-0000-0000-0000-0000000000a1', '2026-12-01', '2026-12-31', 10) $$,
  'une sponsorisation en attente est enregistrée'
);
select throws_ok(
  $$ insert into public.sponsored_restaurants (restaurant_id, starts_at, ends_at)
     values ('40000000-0000-0000-0000-0000000000a1', '2026-12-15', '2027-01-15') $$,
  '23P01', null, 'deux périodes en attente ou actives qui se chevauchent pour le même restaurant sont refusées'
);
select lives_ok(
  $$ insert into public.sponsored_restaurants (restaurant_id, starts_at, ends_at)
     values ('40000000-0000-0000-0000-0000000000a1', '2026-12-31', '2027-01-31') $$,
  'une période qui commence à la fin de la précédente est acceptée'
);
select lives_ok(
  $$ insert into public.sponsored_restaurants (restaurant_id, starts_at, ends_at, status)
     values ('40000000-0000-0000-0000-0000000000a1', '2026-12-10', '2026-12-20', 'canceled') $$,
  'une période annulée n''entre pas en conflit'
);
select throws_ok(
  $$ update public.sponsored_restaurants set status = 'active' where id = 'a1000000-0000-0000-0000-0000000000a1' $$,
  '23514', null, 'une sponsorisation active exige un paiement'
);
select throws_ok(
  $$ insert into public.sponsored_restaurants (restaurant_id, starts_at, ends_at, priority)
     values ('40000000-0000-0000-0000-0000000000a1', '2027-03-01', '2027-03-31', 101) $$,
  '23514', null, 'une priorité hors de 0 à 100 est refusée'
);
select throws_ok(
  $$ insert into public.sponsored_restaurants (restaurant_id, starts_at, ends_at)
     values ('40000000-0000-0000-0000-0000000000a1', '2027-03-31', '2027-03-01') $$,
  '23514', null, 'une période inversée est refusée'
);

-- ---------------------------------------------------------------------------------------------------------
-- notifications
-- ---------------------------------------------------------------------------------------------------------
select columns_are(
  'public', 'notifications',
  array[
    'id', 'user_id', 'restaurant_id', 'type', 'channel', 'payload', 'locale', 'dedupe_key', 'read_at', 'created_at',
    'sent_at', 'delivery_attempts', 'next_attempt_at', 'delivery_error'
  ],
  'notifications : colonnes exactes (utilisateur, type, charge utile, lu ou non, suivi de l''envoi par e-mail)'
);
select lives_ok(
  $$ insert into public.notifications (id, user_id, restaurant_id, type, payload, dedupe_key)
     values ('b1000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2', '40000000-0000-0000-0000-0000000000a1',
             'subscription_expiring', '{"jours_restants": 3}', 'expiring:40000000:2026-12-16') $$,
  'une notification est créée'
);
select is(
  (select channel::text || '/' || (read_at is null)::text from public.notifications where id = 'b1000000-0000-0000-0000-0000000000a1'),
  'in_app/true',
  'elle est « in_app » et non lue par défaut'
);
select throws_ok(
  $$ insert into public.notifications (user_id, type, dedupe_key)
     values ('00000000-0000-0000-0000-0000000000a2', 'subscription_expiring', 'expiring:40000000:2026-12-16') $$,
  '23505', null, 'une même notification n''est pas créée deux fois (clé de déduplication unique)'
);
select throws_ok(
  $$ insert into public.notifications (user_id, type, payload) values ('00000000-0000-0000-0000-0000000000a2', 'payment_failed', '"texte"') $$,
  '23514', null, 'la charge utile est un objet JSON'
);
select throws_ok(
  $$ insert into public.notifications (user_id, type) values ('00000000-0000-0000-0000-0000000000ff', 'payment_failed') $$,
  '23503', null, 'une notification pour un utilisateur inexistant est refusée'
);
select lives_ok(
  $$ update public.notifications set read_at = now() where id = 'b1000000-0000-0000-0000-0000000000a1' $$,
  'la notification est marquée comme lue'
);

-- ---------------------------------------------------------------------------------------------------------
-- platform_settings
-- ---------------------------------------------------------------------------------------------------------
select lives_ok(
  $$ insert into public.platform_settings (key, value, description, is_sensitive)
     values ('restaurants.max_photos', '12', 'Nombre maximal de photos par restaurant', false) $$,
  'un paramètre est enregistré'
);
select throws_ok(
  $$ insert into public.platform_settings (key, value) values ('Mauvaise Clé', '1') $$,
  '23514', null, 'une clé mal formée est refusée'
);
select throws_ok(
  $$ insert into public.platform_settings (key, value) values ('restaurants.max_photos', '13') $$,
  '23505', null, 'une clé est unique'
);
select lives_ok(
  $$ update public.platform_settings set value = '15' where key = 'restaurants.max_photos' $$,
  'un paramètre est modifié'
);
select cmp_ok(
  (select updated_at from public.platform_settings where key = 'restaurants.max_photos'), '>',
  (select created_at from public.platform_settings where key = 'restaurants.max_photos'),
  'updated_at avance à la modification'
);

-- ---------------------------------------------------------------------------------------------------------
-- Tables réservées au serveur : un client (rôle authenticated) n'y écrit jamais.
-- Privilèges et politiques ci-dessous : transaction annulée, simulent ce que le prompt 08 accordera.
-- ---------------------------------------------------------------------------------------------------------
grant insert, update, delete on
  public.subscriptions, public.payments, public.payment_transactions, public.webhook_events, public.refunds,
  public.sponsored_restaurants, public.audit_logs, public.notifications to authenticated;
grant select on
  public.subscriptions, public.payments, public.payment_transactions, public.webhook_events, public.refunds,
  public.sponsored_restaurants, public.audit_logs, public.notifications to authenticated;
do $$
declare t text;
begin
  foreach t in array array['subscriptions', 'payments', 'payment_transactions', 'webhook_events', 'refunds',
                           'sponsored_restaurants', 'audit_logs', 'notifications'] loop
    execute format('create policy zz_ouvert on public.%I for all to authenticated using (true) with check (true)', t);
  end loop;
end;
$$;
set local role authenticated;

select throws_ok(
  $$ insert into public.subscriptions (restaurant_id) values ('40000000-0000-0000-0000-0000000000a1') $$,
  '42501', null, 'un client ne crée pas d''abonnement'
);
select throws_ok(
  $$ update public.subscriptions set status = 'active' where restaurant_id = '40000000-0000-0000-0000-0000000000a1' $$,
  '42501', null, 'un client ne modifie pas un abonnement'
);
select throws_ok(
  $$ delete from public.subscriptions where restaurant_id = '40000000-0000-0000-0000-0000000000a1' $$,
  '42501', null, 'un client ne supprime pas un abonnement'
);
select throws_ok(
  $$ insert into public.payments (restaurant_id, amount_minor, currency_code, provider_code, purpose)
     values ('40000000-0000-0000-0000-0000000000a1', 1, 'XOF', 'wave', 'sponsorship') $$,
  '42501', null, 'un client ne crée pas de paiement (le montant est calculé par le serveur)'
);
select throws_ok(
  $$ insert into public.webhook_events (provider_code, provider_event_id, signature_verified) values ('wave', 'evt_client', true) $$,
  '42501', null, 'un client ne fabrique pas de notification de prestataire'
);
select throws_ok(
  $$ insert into public.refunds (payment_id, amount_minor, currency_code) values ('50000000-0000-0000-0000-0000000000ff', 1, 'XOF') $$,
  '42501', null, 'un client ne crée pas de remboursement'
);
select throws_ok(
  $$ insert into public.sponsored_restaurants (restaurant_id, starts_at, ends_at)
     values ('40000000-0000-0000-0000-0000000000a1', '2028-01-01', '2028-02-01') $$,
  '42501', null, 'un client ne crée pas de sponsorisation'
);
select throws_ok(
  $$ insert into public.audit_logs (action, resource_type) values ('restaurant.view', 'restaurant') $$,
  '42501', null, 'un client n''écrit pas dans le journal d''audit'
);
select throws_ok(
  $$ insert into public.notifications (user_id, type) values ('00000000-0000-0000-0000-0000000000a2', 'payment_failed') $$,
  '42501', null, 'un client ne crée pas de notification'
);
select throws_ok(
  $$ update public.notifications set type = 'payment_failed' where id = 'b1000000-0000-0000-0000-0000000000a1' $$,
  '42501', null, 'un client ne modifie pas le type d''une notification'
);
select throws_ok(
  $$ update public.notifications set payload = '{"x": 1}' where id = 'b1000000-0000-0000-0000-0000000000a1' $$,
  '42501', null, 'un client ne modifie pas la charge utile d''une notification'
);
select lives_ok(
  $$ update public.notifications set read_at = null where id = 'b1000000-0000-0000-0000-0000000000a1' $$,
  'un client peut marquer une notification comme non lue (seule colonne autorisée : read_at)'
);
reset role;

select * from finish();

rollback;
