-- Facturation : tarifs (seed 3 000 XOF et 3 000 XAF, exclusion de chevauchement), abonnements (création automatique,
-- contraintes), paiements (références uniques, tentative en attente unique, montants immuables), journal des
-- transactions (immuable), notifications du prestataire (idempotence) et remboursements (plafonnés).
begin;

select plan(79);

-- Fixtures : ce test crée lui-même profils et rôles. La gâchette d'inscription (testée dans 24-signup-trigger) est
-- donc contournée le temps de créer les comptes Auth (replica = les gâchettes ordinaires ne s'exécutent pas).
set local session_replication_role = replica;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000e1', 'payeur@exemple.test');
set local session_replication_role = origin;
insert into public.profiles (id, full_name, email) values ('00000000-0000-0000-0000-0000000000e1', 'Payeur', 'payeur@exemple.test');
insert into public.restaurants (id, owner_id, slug, name, country_id, neighborhood, phone_country_code, phone_number, latitude, longitude)
select v.id::uuid, '00000000-0000-0000-0000-0000000000e1', v.slug, v.name, c.id, 'Plateau', '221', '771234567', 14.69, -17.44
from public.countries c,
  (values ('40000000-0000-0000-0000-0000000000e1', 'paie-un', 'Paie Un'), ('40000000-0000-0000-0000-0000000000e2', 'paie-deux', 'Paie Deux')) as v (id, slug, name)
where c.iso2 = 'SN';

-- ---------------------------------------------------------------------------------------------------------
-- Tarifs (pricing_plans) : données de départ et règles
-- ---------------------------------------------------------------------------------------------------------
select columns_are(
  'public', 'pricing_plans',
  array['id', 'plan_code', 'currency_code', 'amount_minor', 'period_months', 'effective_from', 'effective_to', 'is_active', 'created_at', 'updated_at'],
  'pricing_plans : colonnes exactes'
);
select col_type_is('public', 'pricing_plans', 'amount_minor', 'bigint', 'le montant est un entier (bigint), jamais un flottant');
select is(
  (select string_agg(currency_code || ':' || amount_minor || ':' || period_months || ':' || is_active, ',' order by currency_code) from public.pricing_plans),
  'CDF:1200000:1:true,GHS:6000:1:true,GNF:45000:1:true,KES:66000:1:true,MWK:880000:1:true,NGN:670000:1:true,RWF:7500:1:true,TZS:1400000:1:true,UGX:21000:1:true,XAF:3000:1:true,XOF:3000:1:true,ZMW:11000:1:true',
  'tarif de base : 3 000 XOF et XAF, et l''équivalent arrondi au-dessus dans les dix autres devises (unité minimale), par mois, actifs'
);
select is(
  (select count(*)::int from public.currencies as c
   where (select count(*) from public.pricing_plans as p where p.currency_code = c.code and p.is_active) <> 1),
  0,
  'chaque devise a exactement un prix actif : aucun paiement refusé faute de tarif, aucun prix en double'
);
select throws_ok(
  $$ insert into public.pricing_plans (currency_code, amount_minor, effective_from, is_active)
     values ('XOF', 3500, '2026-12-01 00:00:00+00', true) $$,
  '23P01', null, 'une version active qui chevauche la version en vigueur est refusée (exclusion)'
);
select lives_ok(
  $$ insert into public.pricing_plans (currency_code, amount_minor, effective_from, is_active)
     values ('XOF', 3500, '2026-12-01 00:00:00+00', false) $$,
  'une version INACTIVE (brouillon) peut chevaucher'
);
select lives_ok(
  $$ update public.pricing_plans set effective_to = '2026-12-01 00:00:00+00' where currency_code = 'XOF' and amount_minor = 3000 $$,
  'on clôt la version en vigueur (effective_to)'
);
select lives_ok(
  $$ update public.pricing_plans set is_active = true where currency_code = 'XOF' and amount_minor = 3500 $$,
  'la nouvelle version, qui commence à la fin de l''ancienne, peut être activée'
);
select throws_ok(
  $$ update public.pricing_plans set amount_minor = 1 where currency_code = 'XOF' and amount_minor = 3500 $$,
  '23001', null, 'le montant d''une version de prix ne change jamais'
);
select throws_ok(
  $$ update public.pricing_plans set effective_from = '2026-01-01 00:00:00+00' where currency_code = 'XOF' and amount_minor = 3500 $$,
  '23001', null, 'le début de validité d''une version de prix ne change jamais'
);
select throws_ok(
  $$ delete from public.pricing_plans where currency_code = 'XOF' and amount_minor = 3500 $$,
  '23001', null, 'une version de prix n''est jamais supprimée'
);
select throws_ok(
  $$ insert into public.pricing_plans (currency_code, amount_minor, effective_from) values ('XOF', 0, '2027-01-01 00:00:00+00') $$,
  '23514', null, 'un montant nul est refusé'
);
select throws_ok(
  $$ insert into public.pricing_plans (currency_code, amount_minor, effective_from) values ('XOF', -5, '2027-01-01 00:00:00+00') $$,
  '23514', null, 'un montant négatif est refusé'
);
select throws_ok(
  $$ insert into public.pricing_plans (currency_code, amount_minor, effective_from, effective_to) values ('XOF', 100, '2027-01-01 00:00:00+00', '2026-12-01 00:00:00+00') $$,
  '23514', null, 'une fin de validité avant le début est refusée'
);
select throws_ok(
  $$ insert into public.pricing_plans (currency_code, amount_minor, effective_from) values ('ZZZ', 100, '2027-01-01 00:00:00+00') $$,
  '23503', null, 'une devise inconnue est refusée'
);
select throws_ok(
  $$ insert into public.pricing_plans (currency_code, amount_minor, period_months, effective_from) values ('XAF', 100, 13, '2027-01-01 00:00:00+00') $$,
  '23514', null, 'une période de plus de 12 mois est refusée'
);
select lives_ok(
  $$ insert into public.pricing_plans (currency_code, amount_minor, period_months, effective_from, is_active) values ('XOF', 8000, 3, '2026-11-19 00:00:00+00', true) $$,
  'une autre période (3 mois) ne chevauche pas la période mensuelle'
);

-- ---------------------------------------------------------------------------------------------------------
-- Abonnements
-- ---------------------------------------------------------------------------------------------------------
select columns_are(
  'public', 'subscriptions',
  array[
    'id', 'restaurant_id', 'pricing_plan_id', 'amount_minor', 'currency_code', 'started_at', 'expires_at', 'last_payment_at',
    'payment_status', 'status', 'transaction_reference', 'created_at', 'updated_at'
  ],
  'subscriptions : colonnes exactes'
);
select enum_has_labels(
  'public', 'subscription_status', array['pending', 'active', 'expired', 'suspended', 'canceled', 'payment_failed'],
  'subscription_status : les six statuts du cahier'
);
select is(
  (select status::text from public.subscriptions where restaurant_id = '40000000-0000-0000-0000-0000000000e1'),
  'pending',
  'un abonnement « pending » est créé automatiquement avec le restaurant'
);
select is(
  (select count(*)::int from public.subscriptions where restaurant_id in ('40000000-0000-0000-0000-0000000000e1', '40000000-0000-0000-0000-0000000000e2')),
  2,
  'un abonnement par restaurant'
);
select throws_ok(
  $$ insert into public.subscriptions (restaurant_id) values ('40000000-0000-0000-0000-0000000000e1') $$,
  '23505', null, 'un seul abonnement par restaurant (restaurant_id unique)'
);
select throws_ok(
  $$ update public.subscriptions set status = 'active' where restaurant_id = '40000000-0000-0000-0000-0000000000e1' $$,
  '23514', null, 'un abonnement actif exige montant, début et expiration'
);
select throws_ok(
  $$ update public.subscriptions set amount_minor = 3000 where restaurant_id = '40000000-0000-0000-0000-0000000000e1' $$,
  '23514', null, 'un montant sans devise est refusé'
);
select throws_ok(
  $$ update public.subscriptions set amount_minor = -1, currency_code = 'XOF' where restaurant_id = '40000000-0000-0000-0000-0000000000e1' $$,
  '23514', null, 'un montant négatif est refusé'
);
select throws_ok(
  $$ update public.subscriptions set started_at = '2026-12-01', expires_at = '2026-11-01' where restaurant_id = '40000000-0000-0000-0000-0000000000e1' $$,
  '23514', null, 'une expiration avant le début est refusée'
);
select lives_ok(
  $$ update public.subscriptions set status = 'active', amount_minor = 3000, currency_code = 'XOF',
       started_at = '2026-11-19 10:00:00+00', expires_at = '2026-12-19 10:00:00+00', last_payment_at = '2026-11-19 10:00:00+00',
       payment_status = 'succeeded', transaction_reference = 'TX-0001'
     where restaurant_id = '40000000-0000-0000-0000-0000000000e1' $$,
  'un abonnement actif complet est accepté'
);
select throws_ok(
  $$ update public.subscriptions set transaction_reference = '' where restaurant_id = '40000000-0000-0000-0000-0000000000e1' $$,
  '23514', null, 'une référence de transaction vide est refusée'
);
select has_index('public', 'subscriptions', 'subscriptions_active_expires_at_idx', 'expires_at', 'index des expirations (abonnements actifs)');

-- ---------------------------------------------------------------------------------------------------------
-- Paiements
-- ---------------------------------------------------------------------------------------------------------
select columns_are(
  'public', 'payments',
  array[
    'id', 'restaurant_id', 'subscription_id', 'purpose', 'pricing_plan_id', 'amount_minor', 'currency_code', 'provider_code', 'method',
    'internal_reference', 'provider_reference', 'status', 'covers_from', 'covers_to', 'failure_code', 'initiated_at', 'confirmed_at',
    'failed_at', 'created_at', 'updated_at'
  ],
  'payments : colonnes exactes'
);
create temporary table zz_sub on commit drop as
select id, restaurant_id from public.subscriptions where restaurant_id in ('40000000-0000-0000-0000-0000000000e1', '40000000-0000-0000-0000-0000000000e2');

select lives_ok(
  $$ insert into public.payments (id, restaurant_id, subscription_id, amount_minor, currency_code, provider_code, method, provider_reference)
     select '50000000-0000-0000-0000-0000000000e1', restaurant_id, id, 3000, 'XOF', 'wave', 'wave', 'WAVE-REF-1'
     from zz_sub where restaurant_id = '40000000-0000-0000-0000-0000000000e1' $$,
  'une tentative de paiement est créée'
);
select alike(
  (select internal_reference from public.payments where id = '50000000-0000-0000-0000-0000000000e1'),
  'PAY-%',
  'la référence interne est générée par la base'
);
select is(
  (select status::text from public.payments where id = '50000000-0000-0000-0000-0000000000e1'),
  'pending',
  'un paiement est créé en attente'
);
select throws_ok(
  $$ insert into public.payments (restaurant_id, subscription_id, amount_minor, currency_code, provider_code, provider_reference)
     select restaurant_id, id, 3000, 'XOF', 'wave', 'WAVE-REF-1' from zz_sub where restaurant_id = '40000000-0000-0000-0000-0000000000e1' $$,
  '23505', null, 'la référence du prestataire est unique par prestataire (doublon refusé)'
);
select throws_ok(
  $$ insert into public.payments (restaurant_id, subscription_id, amount_minor, currency_code, provider_code, internal_reference)
     select s.restaurant_id, s.id, 3000, 'XOF', 'wave', p.internal_reference
     from zz_sub s, public.payments p
     where p.id = '50000000-0000-0000-0000-0000000000e1' and s.restaurant_id = '40000000-0000-0000-0000-0000000000e1' $$,
  '23505', null, 'la référence interne est unique'
);
select lives_ok(
  $$ insert into public.payments (restaurant_id, subscription_id, amount_minor, currency_code, provider_code, provider_reference, status, failed_at)
     select restaurant_id, id, 3000, 'XOF', 'orange_money', 'WAVE-REF-1', 'failed', now() from zz_sub where restaurant_id = '40000000-0000-0000-0000-0000000000e1' $$,
  'la même référence chez un AUTRE prestataire est acceptée'
);
select throws_ok(
  $$ insert into public.payments (restaurant_id, subscription_id, amount_minor, currency_code, provider_code)
     select restaurant_id, id, 3000, 'XOF', 'wave' from zz_sub where restaurant_id = '40000000-0000-0000-0000-0000000000e1' $$,
  '23505', null, 'une seule tentative en attente par abonnement (pas de double paiement)'
);
select lives_ok(
  $$ insert into public.payments (restaurant_id, subscription_id, amount_minor, currency_code, provider_code)
     select restaurant_id, id, 3000, 'XOF', 'wave' from zz_sub where restaurant_id = '40000000-0000-0000-0000-0000000000e2' $$,
  'un autre abonnement a sa propre tentative en attente'
);
select throws_ok(
  $$ insert into public.payments (restaurant_id, subscription_id, amount_minor, currency_code, provider_code, status, failed_at)
     select '40000000-0000-0000-0000-0000000000e1', id, 3000, 'XOF', 'wave', 'failed', now() from zz_sub where restaurant_id = '40000000-0000-0000-0000-0000000000e2' $$,
  '23503', null, 'un abonnement d''un autre restaurant est refusé (clé composite)'
);
select throws_ok(
  $$ insert into public.payments (restaurant_id, amount_minor, currency_code, provider_code, purpose)
     values ('40000000-0000-0000-0000-0000000000e1', 1000, 'XOF', 'wave', 'subscription') $$,
  '23514', null, 'un paiement d''abonnement exige un abonnement'
);
select throws_ok(
  $$ insert into public.payments (restaurant_id, subscription_id, amount_minor, currency_code, provider_code, purpose)
     select restaurant_id, id, 1000, 'XOF', 'wave', 'sponsorship' from zz_sub where restaurant_id = '40000000-0000-0000-0000-0000000000e1' $$,
  '23514', null, 'un paiement de sponsorisation n''est pas rattaché à un abonnement'
);
select lives_ok(
  $$ insert into public.payments (restaurant_id, amount_minor, currency_code, provider_code, purpose)
     values ('40000000-0000-0000-0000-0000000000e1', 1000, 'XOF', 'wave', 'sponsorship') $$,
  'un paiement de sponsorisation sans abonnement est accepté'
);
select throws_ok(
  $$ insert into public.payments (restaurant_id, amount_minor, currency_code, provider_code, purpose, status)
     values ('40000000-0000-0000-0000-0000000000e1', 1000, 'XOF', 'wave', 'sponsorship', 'succeeded') $$,
  '23514', null, 'un paiement confirmé exige une date de confirmation'
);
select throws_ok(
  $$ insert into public.payments (restaurant_id, amount_minor, currency_code, provider_code, purpose)
     values ('40000000-0000-0000-0000-0000000000e1', 0, 'XOF', 'wave', 'sponsorship') $$,
  '23514', null, 'un montant nul est refusé'
);
select throws_ok(
  $$ insert into public.payments (restaurant_id, amount_minor, currency_code, provider_code, purpose)
     values ('40000000-0000-0000-0000-0000000000e1', 1000, 'XXX', 'wave', 'sponsorship') $$,
  '23503', null, 'une devise inconnue est refusée'
);
select throws_ok(
  $$ insert into public.payments (restaurant_id, amount_minor, currency_code, provider_code, purpose)
     values ('40000000-0000-0000-0000-0000000000e1', 1000, 'XOF', 'Wave Pay', 'sponsorship') $$,
  '23514', null, 'un code de prestataire mal formé est refusé'
);
select throws_ok(
  $$ insert into public.payments (restaurant_id, amount_minor, currency_code, provider_code, purpose, covers_from, covers_to)
     values ('40000000-0000-0000-0000-0000000000e1', 1000, 'XOF', 'wave', 'sponsorship', '2026-12-01', '2026-11-01') $$,
  '23514', null, 'une période couverte inversée est refusée'
);
select throws_ok(
  $$ update public.payments set amount_minor = 1 where id = '50000000-0000-0000-0000-0000000000e1' $$,
  '23001', null, 'le montant d''un paiement ne change jamais'
);
select throws_ok(
  $$ update public.payments set currency_code = 'XAF' where id = '50000000-0000-0000-0000-0000000000e1' $$,
  '23001', null, 'la devise d''un paiement ne change jamais'
);
select throws_ok(
  $$ update public.payments set internal_reference = 'PAY-AUTRE0000' where id = '50000000-0000-0000-0000-0000000000e1' $$,
  '23001', null, 'la référence interne d''un paiement ne change jamais'
);
select lives_ok(
  $$ update public.payments set status = 'succeeded', confirmed_at = now(), covers_from = '2026-11-19 10:00:00+00', covers_to = '2026-12-19 10:00:00+00'
     where id = '50000000-0000-0000-0000-0000000000e1' $$,
  'la confirmation d''un paiement est acceptée (statut, dates)'
);
select lives_ok(
  $$ insert into public.payments (restaurant_id, subscription_id, amount_minor, currency_code, provider_code)
     select restaurant_id, id, 3000, 'XOF', 'wave' from zz_sub where restaurant_id = '40000000-0000-0000-0000-0000000000e1' $$,
  'après la confirmation, une nouvelle tentative en attente est possible (renouvellement)'
);

-- ---------------------------------------------------------------------------------------------------------
-- Notifications du prestataire : idempotence et signature
-- ---------------------------------------------------------------------------------------------------------
select columns_are(
  'public', 'webhook_events',
  array['id', 'provider_code', 'provider_event_id', 'signature_verified', 'processing_status', 'attempts', 'payload', 'last_error', 'received_at', 'processed_at', 'created_at', 'updated_at'],
  'webhook_events : colonnes exactes'
);
select lives_ok(
  $$ insert into public.webhook_events (id, provider_code, provider_event_id, signature_verified, payload)
     values ('60000000-0000-0000-0000-0000000000e1', 'wave', 'evt_001', true, '{"type": "payment.succeeded"}') $$,
  'une notification reçue est enregistrée'
);
select throws_ok(
  $$ insert into public.webhook_events (provider_code, provider_event_id, signature_verified) values ('wave', 'evt_001', true) $$,
  '23505', null, 'un événement rejoué est refusé : identifiant unique par prestataire (idempotence)'
);
select lives_ok(
  $$ insert into public.webhook_events (provider_code, provider_event_id) values ('orange_money', 'evt_001') $$,
  'le même identifiant chez un autre prestataire est accepté'
);
select throws_ok(
  $$ insert into public.webhook_events (provider_code, provider_event_id, processing_status) values ('wave', 'evt_002', 'processed') $$,
  '23514', null, 'un événement dont la signature n''est pas vérifiée n''est jamais traité'
);
select throws_ok(
  $$ insert into public.webhook_events (provider_code, provider_event_id, signature_verified, processing_status)
     values ('wave', 'evt_003', true, 'processed') $$,
  '23514', null, 'un événement traité a une date de traitement'
);
select lives_ok(
  $$ update public.webhook_events set processing_status = 'processed', processed_at = now(), attempts = 1 where id = '60000000-0000-0000-0000-0000000000e1' $$,
  'un événement vérifié est marqué traité'
);
select throws_ok(
  $$ update public.webhook_events set attempts = 101 where id = '60000000-0000-0000-0000-0000000000e1' $$,
  '23514', null, 'le nombre de tentatives est borné'
);
select throws_ok(
  $$ insert into public.webhook_events (provider_code, provider_event_id, payload) values ('wave', 'evt_004', '["pas un objet"]') $$,
  '23514', null, 'la charge utile est un objet JSON'
);

-- ---------------------------------------------------------------------------------------------------------
-- Journal des transactions : immuable
-- ---------------------------------------------------------------------------------------------------------
select lives_ok(
  $$ insert into public.payment_transactions (id, payment_id, type, status, amount_minor, currency_code, provider_code, provider_transaction_ref, webhook_event_id, payload)
     values ('70000000-0000-0000-0000-0000000000e1', '50000000-0000-0000-0000-0000000000e1', 'charge', 'succeeded', 3000, 'XOF', 'wave', 'TX-WAVE-1',
             '60000000-0000-0000-0000-0000000000e1', '{"statut": "ok"}') $$,
  'une transaction est ajoutée au journal'
);
select throws_ok(
  $$ update public.payment_transactions set amount_minor = 1 where id = '70000000-0000-0000-0000-0000000000e1' $$,
  '23001', null, 'le journal des transactions refuse UPDATE (même pour le serveur)'
);
select throws_ok(
  $$ delete from public.payment_transactions where id = '70000000-0000-0000-0000-0000000000e1' $$,
  '23001', null, 'le journal des transactions refuse DELETE'
);
select throws_ok(
  $$ truncate public.payment_transactions $$,
  '23001', null, 'le journal des transactions refuse TRUNCATE'
);
select throws_ok(
  $$ insert into public.payment_transactions (payment_id, type, status, amount_minor, currency_code, provider_code, provider_transaction_ref)
     values ('50000000-0000-0000-0000-0000000000e1', 'charge', 'succeeded', 3000, 'XOF', 'wave', 'TX-WAVE-1') $$,
  '23505', null, 'la référence de transaction est unique par prestataire'
);
select throws_ok(
  $$ insert into public.payment_transactions (payment_id, type, status, amount_minor, currency_code, provider_code)
     values ('50000000-0000-0000-0000-0000000000ff', 'charge', 'succeeded', 3000, 'XOF', 'wave') $$,
  '23503', null, 'une transaction sans paiement est refusée'
);
select throws_ok(
  $$ delete from public.payments where id = '50000000-0000-0000-0000-0000000000e1' $$,
  '23503', null, 'un paiement qui a des transactions ne peut pas être supprimé'
);
select throws_ok(
  $$ delete from public.webhook_events where id = '60000000-0000-0000-0000-0000000000e1' $$,
  '23503', null, 'une notification liée à une transaction ne peut pas être supprimée'
);

-- ---------------------------------------------------------------------------------------------------------
-- Remboursements : paiement confirmé, même devise, plafonnés
-- ---------------------------------------------------------------------------------------------------------
select throws_ok(
  $$ insert into public.refunds (payment_id, amount_minor, currency_code)
     select p.id, 1000, 'XOF' from public.payments p where p.restaurant_id = '40000000-0000-0000-0000-0000000000e1' and p.status = 'pending' limit 1 $$,
  '23514', null, 'un paiement non confirmé ne peut pas être remboursé'
);
select lives_ok(
  $$ insert into public.refunds (id, payment_id, amount_minor, currency_code, reason)
     values ('80000000-0000-0000-0000-0000000000e1', '50000000-0000-0000-0000-0000000000e1', 1000, 'XOF', 'Geste commercial') $$,
  'un remboursement partiel d''un paiement confirmé est accepté'
);
select throws_ok(
  $$ insert into public.refunds (payment_id, amount_minor, currency_code) values ('50000000-0000-0000-0000-0000000000e1', 2500, 'XOF') $$,
  '23514', null, 'le total des remboursements (1 000 + 2 500) ne peut pas dépasser le montant payé (3 000)'
);
select throws_ok(
  $$ insert into public.refunds (payment_id, amount_minor, currency_code) values ('50000000-0000-0000-0000-0000000000e1', 1000, 'XAF') $$,
  '23514', null, 'un remboursement dans une autre devise que le paiement est refusé'
);
select lives_ok(
  $$ insert into public.refunds (payment_id, amount_minor, currency_code) values ('50000000-0000-0000-0000-0000000000e1', 2000, 'XOF') $$,
  'le solde exact (2 000) peut être remboursé'
);
select throws_ok(
  $$ insert into public.refunds (payment_id, amount_minor, currency_code) values ('50000000-0000-0000-0000-0000000000e1', 1, 'XOF') $$,
  '23514', null, 'plus rien ne peut être remboursé une fois le montant atteint'
);
select lives_ok(
  $$ update public.refunds set status = 'failed' where id = '80000000-0000-0000-0000-0000000000e1' $$,
  'un remboursement échoué libère son montant'
);
select lives_ok(
  $$ insert into public.refunds (payment_id, amount_minor, currency_code) values ('50000000-0000-0000-0000-0000000000e1', 1000, 'XOF') $$,
  'le montant d''un remboursement échoué peut être remboursé à nouveau'
);
select throws_ok(
  $$ insert into public.refunds (payment_id, amount_minor, currency_code, reason) values ('50000000-0000-0000-0000-0000000000e1', 1, 'XOF', '<b>x</b>') $$,
  '23514', null, 'un motif avec du HTML est refusé'
);
select throws_ok(
  $$ insert into public.refunds (payment_id, amount_minor, currency_code) values ('50000000-0000-0000-0000-0000000000e1', 0, 'XOF') $$,
  '23514', null, 'un remboursement nul est refusé'
);

select * from finish();

rollback;
