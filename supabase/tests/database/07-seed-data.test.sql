-- Données de départ (supabase/seed/) : 24 pays du cahier, 12 devises, indicatifs, fuseaux et zones.
-- Ces tests supposent la base reconstruite par « supabase db reset », qui charge les migrations puis les données.
-- Sources : docs/geography-strategy.md, section 4.3.
begin;

select plan(28);

select is((select count(*)::int from public.countries), 24, 'les 24 pays du cahier sont chargés');
select is((select count(*)::int from public.currencies), 12, 'les 12 devises de ces pays sont chargées');
select is((select count(*)::int from public.countries where economic_zone = 'uemoa'), 8, 'huit pays de la zone UEMOA');
select is((select count(*)::int from public.countries where economic_zone = 'cemac'), 6, 'six pays de la zone CEMAC');
select is((select count(*)::int from public.countries where economic_zone = 'other'), 10, 'dix autres marchés d''Afrique subsaharienne');

select is(
  (select string_agg(iso2, ',' order by iso2) from public.countries where economic_zone = 'uemoa'),
  'BF,BJ,CI,GW,ML,NE,SN,TG',
  'zone UEMOA : Bénin, Burkina Faso, Côte d''Ivoire, Guinée-Bissau, Mali, Niger, Sénégal, Togo'
);
select is(
  (select string_agg(iso2, ',' order by iso2) from public.countries where economic_zone = 'cemac'),
  'CF,CG,CM,GA,GQ,TD',
  'zone CEMAC : Cameroun, Centrafrique, Congo, Gabon, Guinée équatoriale, Tchad'
);

-- Devises : franc CFA sans décimale ; les autres selon ISO 4217.
select is(
  (select string_agg(code || ':' || decimals, ',' order by code) from public.currencies),
  'CDF:2,GHS:2,GNF:0,KES:2,MWK:2,NGN:2,RWF:0,TZS:2,UGX:0,XAF:0,XOF:0,ZMW:2',
  'décimales des devises (ISO 4217) : XOF, XAF, GNF, RWF et UGX sans décimale'
);
select is(
  (select count(*)::int from public.countries where economic_zone = 'uemoa' and currency_code <> 'XOF'),
  0,
  'tous les pays de la zone UEMOA utilisent le franc CFA BCEAO (XOF)'
);
select is(
  (select count(*)::int from public.countries where economic_zone = 'cemac' and currency_code <> 'XAF'),
  0,
  'tous les pays de la zone CEMAC utilisent le franc CFA BEAC (XAF)'
);

-- Quelques valeurs de référence, recoupées sur plusieurs sources officielles.
select results_eq(
  $$ select iso3::text, dial_code, currency_code::text, default_timezone, default_locale
     from public.countries where iso2 = 'SN' $$,
  $$ values ('SEN', '221', 'XOF', 'Africa/Dakar', 'fr') $$,
  'Sénégal : SEN, +221, XOF, Africa/Dakar, fr'
);
select results_eq(
  $$ select iso3::text, dial_code, currency_code::text, default_timezone, default_locale
     from public.countries where iso2 = 'CD' $$,
  $$ values ('COD', '243', 'CDF', 'Africa/Kinshasa', 'fr') $$,
  'RDC : COD, +243, CDF, Africa/Kinshasa (fuseau de la capitale), fr'
);
select results_eq(
  $$ select iso3::text, dial_code, currency_code::text, default_timezone, default_locale
     from public.countries where iso2 = 'GW' $$,
  $$ values ('GNB', '245', 'XOF', 'Africa/Bissau', 'pt') $$,
  'Guinée-Bissau : GNB, +245, XOF, Africa/Bissau, pt'
);
select is(
  (select names ->> 'ar' from public.countries where iso2 = 'SN'),
  'السنغال',
  'le nom arabe du Sénégal est chargé'
);

-- Intégrité de l'ensemble.
select is(
  (select count(*)::int from public.countries where names ?& array['fr', 'en', 'es', 'pt', 'ar'] is not true),
  0,
  'chaque pays a un nom dans les cinq langues'
);
select is(
  (select count(distinct dial_code)::int from public.countries), 24,
  'chaque pays a son propre indicatif téléphonique'
);
select is(
  (select count(*)::int from public.countries c
   where not exists (select 1 from pg_timezone_names z where z.name = c.default_timezone)),
  0,
  'chaque fuseau par défaut existe dans la base IANA du serveur'
);
select is(
  (select coalesce(string_agg(iso2, ',' order by iso2), '') from public.countries where is_active),
  'BF,BJ,CD,CF,CG,CI,CM,GA,GH,GN,GQ,GW,KE,ML,MW,NE,NG,RW,SN,TD,TG,TZ,UG,ZM',
  'les 24 pays sont actifs : leurs subdivisions sont importées (le Sénégal et les 23 autres sont activés sur décision du propriétaire, 22/11/2026)'
);
select is(
  (select count(*)::int from public.countries where phone_policy <> 'optional'),
  0,
  'téléphone facultatif partout tant que la politique n''est pas arrêtée (question ouverte 1)'
);
select is(
  (select count(distinct country_id)::int from public.administrative_regions), 24,
  'les 24 pays ont des subdivisions chargées (importées au prompt 13) ; les effectifs exacts sont contrôlés dans 26 (Sénégal) et 27 (tous les pays)'
);
select is(
  (select count(distinct country_id)::int from public.country_admin_levels), 24,
  'les 24 pays ont leurs niveaux administratifs déclarés ; le détail est contrôlé dans 27-geography-imported-countries.test.sql'
);
select is(
  (select count(*)::int from public.profiles), 0, 'aucun profil dans les données de départ'
);
select is(
  (select count(*)::int from public.user_roles), 0,
  'aucun rôle attribué dans les données de départ (le premier superadministrateur est créé par procédure d''amorçage)'
);

-- Tarifs de départ (003_pricing_plans.sql) : 2 000 FCFA (décision du 12/12/2026), ou son équivalent en monnaie locale arrondi au-dessus (décision du
-- propriétaire, 22/11/2026), soit une version de prix par devise (docs/pricing-currency-policy.md). Montants en unité minimale.
select results_eq(
  $$ select currency_code::text, amount_minor, period_months::int, is_active
     from public.pricing_plans where plan_code = 'restaurant_base' order by currency_code $$,
  $$ values ('CDF'::text, 780000::bigint, 1, true), ('GHS', 4000, 1, true), ('GNF', 30000, 1, true), ('KES', 44000, 1, true),
            ('MWK', 590000, 1, true), ('NGN', 450000, 1, true), ('RWF', 5000, 1, true), ('TZS', 890000, 1, true),
            ('UGX', 14000, 1, true), ('XAF', 2000, 1, true), ('XOF', 2000, 1, true), ('ZMW', 7000, 1, true) $$,
  'le tarif de base : 2 000 en XOF et XAF et l''équivalent arrondi dans les dix autres devises, pour un mois, actif'
);
select is(
  (select count(*)::int from public.pricing_plans), 12,
  'douze tarifs sont chargés : un par devise'
);
select is(
  (select count(*)::int from public.countries as c
   where not exists (select 1 from public.pricing_plans as p
                     where p.currency_code = c.currency_code and p.plan_code = 'restaurant_base' and p.is_active)),
  0,
  'chaque pays a un tarif actif dans sa devise : un restaurateur peut payer partout'
);
select lives_ok(
  $$ insert into public.pricing_plans (plan_code, currency_code, amount_minor, period_months, effective_from, is_active)
     values ('restaurant_base', 'XOF', 2000, 1, '2026-12-12 00:00:00+00', true)
     on conflict (plan_code, currency_code, period_months, effective_from) do nothing $$,
  'rejouer le chargement des tarifs ne produit ni erreur ni doublon (idempotent)'
);
select is(
  (select count(*)::int from public.pricing_plans), 12,
  'après un nouveau chargement, toujours douze tarifs (un par devise)'
);

select * from finish();

rollback;
