-- Devises des pays pris en charge (ISO 4217).
--
-- Source : liste officielle ISO 4217 « list one », publiée par l'agence de maintenance SIX Group,
-- édition du 2026-09-17 (https://www.six-group.com/dam/download/financial-information/data-center/iso-currrency/lists/list-one.xml).
-- Le nom est celui de la liste ISO (anglais) ; « decimals » est l'exposant ISO 4217 (CcyMnrUnts).
-- Recoupement : la correspondance pays/devise de CLDR 49 donne les mêmes devises pour les 24 pays.
-- Script idempotent : rejouable sans doublon. Détail et date de vérification : docs/geography-strategy.md, section 4.3.

insert into public.currencies (code, name, decimals) values
  ('CDF', 'Congolese Franc', 2),
  ('GHS', 'Ghana Cedi', 2),
  ('GNF', 'Guinean Franc', 0),
  ('KES', 'Kenyan Shilling', 2),
  ('MWK', 'Malawi Kwacha', 2),
  ('NGN', 'Naira', 2),
  ('RWF', 'Rwanda Franc', 0),
  ('TZS', 'Tanzanian Shilling', 2),
  ('UGX', 'Uganda Shilling', 0),
  ('XAF', 'CFA Franc BEAC', 0),
  ('XOF', 'CFA Franc BCEAO', 0),
  ('ZMW', 'Zambian Kwacha', 2)
on conflict (code) do update
  set name = excluded.name,
      decimals = excluded.decimals;
