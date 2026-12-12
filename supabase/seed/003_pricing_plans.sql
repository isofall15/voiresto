-- Tarif de base de l'abonnement d'un restaurant : 2 000 francs CFA par mois (décision du propriétaire du 12/12/2026, à la place
-- des 3 000 FCFA du cahier, parties 2.3 et 6.1), le MÊME dans tous les pays : 2 000 FCFA, ou son équivalent en monnaie locale,
-- arrondi AU-DESSUS (règle du propriétaire, 22/11/2026). Les frais du prestataire de paiement s'AJOUTENT à ce prix : le payeur
-- les règle en plus (même décision du 12/12/2026).
--
-- Une version de prix par devise (12 devises, 24 pays) :
--
-- 1. Franc CFA : deux monnaies distinctes et non interchangeables (docs/pricing-currency-policy.md, section 2) :
--    - XOF (franc CFA BCEAO) : huit pays de la zone UEMOA ;
--    - XAF (franc CFA BEAC)  : six pays de la zone CEMAC.
--    Le franc CFA n'a pas de décimale (ISO 4217) : 2 000 FCFA sont stockés 2000. Version en vigueur depuis le 12/12/2026.
--
-- 2. Dix autres devises : 2 000 FCFA convertis au taux de la source ci-dessous, puis arrondis AU-DESSUS à deux chiffres
--    significatifs (règle du propriétaire : « valeur ronde au-dessus »). Version en vigueur depuis le 12/12/2026.
--    Source des taux : ExchangeRate-API, point d'accès public gratuit (https://www.exchangerate-api.com), base XOF (1 XOF = x devise),
--    mise à jour de la source du 22/11/2026 à 00:02 UTC. Ce sont des taux de marché NON officiels : le propriétaire a retenu cette
--    source et validé le tableau final le 22/11/2026. Aucun taux n'est lu par l'application : les prix ci-dessous sont des données.
--
--      devise  pays        taux (par XOF)  2 000 FCFA, exact   prix retenu   écart
--      NGN     Nigeria     2,233024          4 466,05 NGN        4 500 NGN    +0,8 %
--      GHS     Ghana       0,019798             39,60 GHS           40 GHS    +1,0 %
--      GNF     Guinée      14,83286         29 665,72 GNF       30 000 GNF    +1,1 %
--      RWF     Rwanda      2,486136          4 972,27 RWF        5 000 RWF    +0,6 %
--      TZS     Tanzanie    4,413001          8 826,00 TZS        8 900 TZS    +0,8 %
--      KES     Kenya       0,217843            435,69 KES          440 KES    +1,0 %
--      UGX     Ouganda     6,783464         13 566,93 UGX       14 000 UGX    +3,2 %
--      ZMW     Zambie      0,034585             69,17 ZMW           70 ZMW    +1,2 %
--      MWK     Malawi      2,925293          5 850,59 MWK        5 900 MWK    +0,8 %
--      CDF     RDC         3,882945          7 765,89 CDF        7 800 CDF    +0,4 %
--
--    Le montant est un entier dans l'unité minimale de la devise (ISO 4217, décimales de 001_currencies.sql) : 2 décimales pour NGN,
--    GHS, TZS, KES, ZMW, MWK et CDF (4 500 NGN = 450000), aucune pour GNF, RWF et UGX.
--
-- Ces prix suivent des monnaies parfois volatiles (naira, kwacha, franc congolais) : ils sont à RÉVISER régulièrement. Une version
-- n'est jamais modifiée : on clôt l'ancienne (effective_to) et on en crée une nouvelle (docs/pricing-currency-policy.md, section 4).
--
-- Script idempotent : une version de prix n'est jamais réécrite (clé : produit, devise, période, début de validité).
-- À appliquer aussi en préproduction et en production : les environnements déjà créés ne rejouent pas les données de départ
-- (docs/runbooks/geography-rollout.md, section 6, et docs/runbooks/environments.md, section 5, étape 4).

insert into public.pricing_plans (plan_code, currency_code, amount_minor, period_months, effective_from, is_active)
values
  ('restaurant_base', 'XOF', 2000, 1, '2026-12-12 00:00:00+00', true),
  ('restaurant_base', 'XAF', 2000, 1, '2026-12-12 00:00:00+00', true),
  ('restaurant_base', 'NGN', 450000, 1, '2026-12-12 00:00:00+00', true),
  ('restaurant_base', 'GHS', 4000, 1, '2026-12-12 00:00:00+00', true),
  ('restaurant_base', 'GNF', 30000, 1, '2026-12-12 00:00:00+00', true),
  ('restaurant_base', 'RWF', 5000, 1, '2026-12-12 00:00:00+00', true),
  ('restaurant_base', 'TZS', 890000, 1, '2026-12-12 00:00:00+00', true),
  ('restaurant_base', 'KES', 44000, 1, '2026-12-12 00:00:00+00', true),
  ('restaurant_base', 'UGX', 14000, 1, '2026-12-12 00:00:00+00', true),
  ('restaurant_base', 'ZMW', 7000, 1, '2026-12-12 00:00:00+00', true),
  ('restaurant_base', 'MWK', 590000, 1, '2026-12-12 00:00:00+00', true),
  ('restaurant_base', 'CDF', 780000, 1, '2026-12-12 00:00:00+00', true)
on conflict (plan_code, currency_code, period_months, effective_from) do nothing;
