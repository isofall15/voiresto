-- Tarif de base de l'abonnement d'un restaurant : 3 000 francs CFA par mois (cahier, parties 2.3 et 6.1).
--
-- Deux versions de prix, une par devise, car le « franc CFA » regroupe deux monnaies distinctes et non interchangeables
-- (docs/pricing-currency-policy.md, section 2) :
--   - XOF (franc CFA BCEAO) : huit pays de la zone UEMOA ;
--   - XAF (franc CFA BEAC)  : six pays de la zone CEMAC.
-- Le montant est un entier dans l'unité minimale de la devise : le franc CFA n'a pas de décimale (ISO 4217), donc
-- 3 000 FCFA sont stockés 3000.
--
-- Les prix des AUTRES devises (NGN, GHS, GNF, RWF, TZS, KES, UGX, ZMW, MWK, CDF) ne sont volontairement pas définis :
-- ils sont ajoutés par le propriétaire du produit après validation. Tant qu'une devise n'a pas de prix actif, aucun
-- paiement n'y est possible (refus par défaut : aucun montant n'est inventé ni converti).
--
-- La date de début de validité est celle de la saisie du tarif de base dans le système (19/11/2026).
-- Script idempotent : une version de prix n'est jamais réécrite (clé : produit, devise, période, début de validité).
-- À appliquer aussi en préproduction et en production (supabase db push --remote --include-seed, ou insertion validée).

insert into public.pricing_plans (plan_code, currency_code, amount_minor, period_months, effective_from, is_active)
values
  ('restaurant_base', 'XOF', 3000, 1, '2026-11-19 00:00:00+00', true),
  ('restaurant_base', 'XAF', 3000, 1, '2026-11-19 00:00:00+00', true)
on conflict (plan_code, currency_code, period_months, effective_from) do nothing;
