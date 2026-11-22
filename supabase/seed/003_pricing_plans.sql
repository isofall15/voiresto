-- Tarif de base de l'abonnement d'un restaurant : 3 000 francs CFA par mois (cahier, parties 2.3 et 6.1), le MÊME dans tous les
-- pays : 3 000 FCFA, ou son équivalent en monnaie locale, arrondi AU-DESSUS (décision du propriétaire, 22/11/2026).
--
-- Une version de prix par devise (12 devises, 24 pays) :
--
-- 1. Franc CFA : deux monnaies distinctes et non interchangeables (docs/pricing-currency-policy.md, section 2) :
--    - XOF (franc CFA BCEAO) : huit pays de la zone UEMOA ;
--    - XAF (franc CFA BEAC)  : six pays de la zone CEMAC.
--    Le franc CFA n'a pas de décimale (ISO 4217) : 3 000 FCFA sont stockés 3000. Version en vigueur depuis le 19/11/2026.
--
-- 2. Dix autres devises : 3 000 FCFA convertis au taux de la source ci-dessous, puis arrondis AU-DESSUS à deux chiffres
--    significatifs (règle du propriétaire : « valeur ronde au-dessus »). Version en vigueur depuis le 22/11/2026.
--    Source des taux : ExchangeRate-API, point d'accès public gratuit (https://www.exchangerate-api.com), base XOF (1 XOF = x devise),
--    mise à jour de la source du 22/11/2026 à 00:02 UTC. Ce sont des taux de marché NON officiels : le propriétaire a retenu cette
--    source et validé le tableau final le 22/11/2026. Aucun taux n'est lu par l'application : les prix ci-dessous sont des données.
--
--      devise  pays        taux (par XOF)  3 000 FCFA, exact   prix retenu   écart
--      NGN     Nigeria     2,233024          6 699,07 NGN        6 700 NGN    +0,0 %
--      GHS     Ghana       0,019798             59,39 GHS           60 GHS    +1,0 %
--      GNF     Guinée      14,83286         44 498,58 GNF       45 000 GNF    +1,1 %
--      RWF     Rwanda      2,486136          7 458,41 RWF        7 500 RWF    +0,6 %
--      TZS     Tanzanie    4,413001         13 239,00 TZS       14 000 TZS    +5,7 %
--      KES     Kenya       0,217843            653,53 KES          660 KES    +1,0 %
--      UGX     Ouganda     6,783464         20 350,39 UGX       21 000 UGX    +3,2 %
--      ZMW     Zambie      0,034585            103,75 ZMW          110 ZMW    +6,0 %
--      MWK     Malawi      2,925293          8 775,88 MWK        8 800 MWK    +0,3 %
--      CDF     RDC         3,882945         11 648,83 CDF       12 000 CDF    +3,0 %
--
--    Le montant est un entier dans l'unité minimale de la devise (ISO 4217, décimales de 001_currencies.sql) : 2 décimales pour NGN,
--    GHS, TZS, KES, ZMW, MWK et CDF (6 700 NGN = 670000), aucune pour GNF, RWF et UGX.
--
-- Ces prix suivent des monnaies parfois volatiles (naira, kwacha, franc congolais) : ils sont à RÉVISER régulièrement. Une version
-- n'est jamais modifiée : on clôt l'ancienne (effective_to) et on en crée une nouvelle (docs/pricing-currency-policy.md, section 4).
--
-- Script idempotent : une version de prix n'est jamais réécrite (clé : produit, devise, période, début de validité).
-- À appliquer aussi en préproduction et en production : les environnements déjà créés ne rejouent pas les données de départ
-- (docs/runbooks/geography-rollout.md, section 6, et docs/runbooks/environments.md, section 5, étape 4).

insert into public.pricing_plans (plan_code, currency_code, amount_minor, period_months, effective_from, is_active)
values
  ('restaurant_base', 'XOF', 3000, 1, '2026-11-19 00:00:00+00', true),
  ('restaurant_base', 'XAF', 3000, 1, '2026-11-19 00:00:00+00', true),
  ('restaurant_base', 'NGN', 670000, 1, '2026-11-22 00:00:00+00', true),
  ('restaurant_base', 'GHS', 6000, 1, '2026-11-22 00:00:00+00', true),
  ('restaurant_base', 'GNF', 45000, 1, '2026-11-22 00:00:00+00', true),
  ('restaurant_base', 'RWF', 7500, 1, '2026-11-22 00:00:00+00', true),
  ('restaurant_base', 'TZS', 1400000, 1, '2026-11-22 00:00:00+00', true),
  ('restaurant_base', 'KES', 66000, 1, '2026-11-22 00:00:00+00', true),
  ('restaurant_base', 'UGX', 21000, 1, '2026-11-22 00:00:00+00', true),
  ('restaurant_base', 'ZMW', 11000, 1, '2026-11-22 00:00:00+00', true),
  ('restaurant_base', 'MWK', 880000, 1, '2026-11-22 00:00:00+00', true),
  ('restaurant_base', 'CDF', 1200000, 1, '2026-11-22 00:00:00+00', true)
on conflict (plan_code, currency_code, period_months, effective_from) do nothing;
