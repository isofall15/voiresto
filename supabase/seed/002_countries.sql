-- Pays pris en charge (cahier, partie 2.1) : zone UEMOA, zone CEMAC et autres marchés d'Afrique subsaharienne.
--
-- Chaque valeur a été vérifiée à partir de sources officielles ou de référence, détaillées dans
-- docs/geography-strategy.md, section 4.3 (aucune valeur n'est saisie de mémoire) :
--   - codes ISO 3166-1 alpha-2 et alpha-3 : Unicode CLDR release-49 (supplementalData, codeMappings), recoupés
--     avec le tableau M49 de la Division de statistique de l'ONU (alpha-3 et code numérique : 24 pays concordants) ;
--   - noms dans les cinq langues : Unicode CLDR release-49 (common/main/{fr,en,es,pt,ar}.xml) ;
--   - indicatifs téléphoniques : Union internationale des télécommunications, annexe du bulletin d'exploitation
--     n° 1114 (liste des indicatifs E.164 attribués, 15/12/2016), recoupée avec libphonenumber : 24 pays concordants ;
--   - devises : ISO 4217 (SIX Group, 2026-09-17), recoupée avec CLDR ;
--   - fuseaux horaires : base IANA tzdb 2026f (zone.tab). La RDC compte deux fuseaux (Africa/Kinshasa
--     et Africa/Lubumbashi) : le fuseau par défaut est celui de la capitale, chaque restaurant porte le sien ;
--   - zones économiques : liste des huit États membres de l'UMOA publiée par la BCEAO
--     (https://www.bceao.int/fr/etats-membres) et des six États membres de la CEMAC (https://www.cemac.int/).
--
-- Choix de produit, à confirmer (ce ne sont pas des données officielles) :
--   - default_locale : langue officielle parmi les cinq langues de l'interface (CLDR territoryInfo) ; si plusieurs
--     langues officielles en font partie, celle dont la part de population est la plus élevée (CLDR). Cas
--     concernés : Cameroun (fr), Tchad (ar), Guinée équatoriale (es), Rwanda (en) ;
--   - phone_policy : « optional » pour tous les pays tant que la politique du téléphone n'est pas arrêtée
--     (question ouverte 1) ;
--   - is_active : vrai pour les 24 pays au premier chargement. Un pays n'est activé qu'après l'import de ses subdivisions
--     (docs/geography-strategy.md, section 5, étape 8) : le Sénégal l'est depuis le 22/11/2026 (décision du propriétaire,
--     après le recoupement de ses données, docs/geography-review-sn.md) et les 23 autres le sont depuis le 22/11/2026 (décision
--     du propriétaire, docs/geography-review-countries.md ; leurs données n'ont pas été relues par une personne qui connaît le
--     pays, et la licence d'origine de certains jeux reste à confirmer). Cette valeur ne vaut qu'au PREMIER chargement :
--     rejouer le script ne réécrit jamais is_active (voir la fin du fichier).
--
-- Script idempotent : rejouable sans doublon (clé : code ISO alpha-2). Doit passer après 001_currencies.sql.

insert into public.countries
  (iso2, iso3, names, dial_code, currency_code, default_timezone, default_locale, phone_policy, is_active, economic_zone)
values
  ('SN', 'SEN', '{"fr": "Sénégal", "en": "Senegal", "es": "Senegal", "pt": "Senegal", "ar": "السنغال"}'::jsonb, '221', 'XOF', 'Africa/Dakar', 'fr', 'optional', true, 'uemoa'),
  ('CI', 'CIV', '{"fr": "Côte d’Ivoire", "en": "Côte d’Ivoire", "es": "Côte d’Ivoire", "pt": "Costa do Marfim", "ar": "ساحل العاج"}'::jsonb, '225', 'XOF', 'Africa/Abidjan', 'fr', 'optional', true, 'uemoa'),
  ('BJ', 'BEN', '{"fr": "Bénin", "en": "Benin", "es": "Benín", "pt": "Benin", "ar": "بنين"}'::jsonb, '229', 'XOF', 'Africa/Porto-Novo', 'fr', 'optional', true, 'uemoa'),
  ('TG', 'TGO', '{"fr": "Togo", "en": "Togo", "es": "Togo", "pt": "Togo", "ar": "توغو"}'::jsonb, '228', 'XOF', 'Africa/Lome', 'fr', 'optional', true, 'uemoa'),
  ('BF', 'BFA', '{"fr": "Burkina Faso", "en": "Burkina Faso", "es": "Burkina Faso", "pt": "Burquina Faso", "ar": "بوركينا فاسو"}'::jsonb, '226', 'XOF', 'Africa/Ouagadougou', 'fr', 'optional', true, 'uemoa'),
  ('ML', 'MLI', '{"fr": "Mali", "en": "Mali", "es": "Mali", "pt": "Mali", "ar": "مالي"}'::jsonb, '223', 'XOF', 'Africa/Bamako', 'fr', 'optional', true, 'uemoa'),
  ('NE', 'NER', '{"fr": "Niger", "en": "Niger", "es": "Níger", "pt": "Níger", "ar": "النيجر"}'::jsonb, '227', 'XOF', 'Africa/Niamey', 'fr', 'optional', true, 'uemoa'),
  ('GW', 'GNB', '{"fr": "Guinée-Bissau", "en": "Guinea-Bissau", "es": "Guinea-Bisáu", "pt": "Guiné-Bissau", "ar": "غينيا بيساو"}'::jsonb, '245', 'XOF', 'Africa/Bissau', 'pt', 'optional', true, 'uemoa'),
  ('CM', 'CMR', '{"fr": "Cameroun", "en": "Cameroon", "es": "Camerún", "pt": "Camarões", "ar": "الكاميرون"}'::jsonb, '237', 'XAF', 'Africa/Douala', 'fr', 'optional', true, 'cemac'),
  ('CF', 'CAF', '{"fr": "République centrafricaine", "en": "Central African Republic", "es": "República Centroafricana", "pt": "República Centro-Africana", "ar": "جمهورية أفريقيا الوسطى"}'::jsonb, '236', 'XAF', 'Africa/Bangui', 'fr', 'optional', true, 'cemac'),
  ('CG', 'COG', '{"fr": "Congo-Brazzaville", "en": "Congo - Brazzaville", "es": "Congo", "pt": "República do Congo", "ar": "الكونغو - برازافيل"}'::jsonb, '242', 'XAF', 'Africa/Brazzaville', 'fr', 'optional', true, 'cemac'),
  ('GA', 'GAB', '{"fr": "Gabon", "en": "Gabon", "es": "Gabón", "pt": "Gabão", "ar": "الغابون"}'::jsonb, '241', 'XAF', 'Africa/Libreville', 'fr', 'optional', true, 'cemac'),
  ('TD', 'TCD', '{"fr": "Tchad", "en": "Chad", "es": "Chad", "pt": "Chade", "ar": "تشاد"}'::jsonb, '235', 'XAF', 'Africa/Ndjamena', 'ar', 'optional', true, 'cemac'),
  ('GQ', 'GNQ', '{"fr": "Guinée équatoriale", "en": "Equatorial Guinea", "es": "Guinea Ecuatorial", "pt": "Guiné Equatorial", "ar": "غينيا الاستوائية"}'::jsonb, '240', 'XAF', 'Africa/Malabo', 'es', 'optional', true, 'cemac'),
  ('NG', 'NGA', '{"fr": "Nigeria", "en": "Nigeria", "es": "Nigeria", "pt": "Nigéria", "ar": "نيجيريا"}'::jsonb, '234', 'NGN', 'Africa/Lagos', 'en', 'optional', true, 'other'),
  ('GH', 'GHA', '{"fr": "Ghana", "en": "Ghana", "es": "Ghana", "pt": "Gana", "ar": "غانا"}'::jsonb, '233', 'GHS', 'Africa/Accra', 'en', 'optional', true, 'other'),
  ('GN', 'GIN', '{"fr": "Guinée", "en": "Guinea", "es": "Guinea", "pt": "Guiné", "ar": "غينيا"}'::jsonb, '224', 'GNF', 'Africa/Conakry', 'fr', 'optional', true, 'other'),
  ('RW', 'RWA', '{"fr": "Rwanda", "en": "Rwanda", "es": "Ruanda", "pt": "Ruanda", "ar": "رواندا"}'::jsonb, '250', 'RWF', 'Africa/Kigali', 'en', 'optional', true, 'other'),
  ('TZ', 'TZA', '{"fr": "Tanzanie", "en": "Tanzania", "es": "Tanzania", "pt": "Tanzânia", "ar": "تنزانيا"}'::jsonb, '255', 'TZS', 'Africa/Dar_es_Salaam', 'en', 'optional', true, 'other'),
  ('KE', 'KEN', '{"fr": "Kenya", "en": "Kenya", "es": "Kenia", "pt": "Quênia", "ar": "كينيا"}'::jsonb, '254', 'KES', 'Africa/Nairobi', 'en', 'optional', true, 'other'),
  ('UG', 'UGA', '{"fr": "Ouganda", "en": "Uganda", "es": "Uganda", "pt": "Uganda", "ar": "أوغندا"}'::jsonb, '256', 'UGX', 'Africa/Kampala', 'en', 'optional', true, 'other'),
  ('ZM', 'ZMB', '{"fr": "Zambie", "en": "Zambia", "es": "Zambia", "pt": "Zâmbia", "ar": "زامبيا"}'::jsonb, '260', 'ZMW', 'Africa/Lusaka', 'en', 'optional', true, 'other'),
  ('MW', 'MWI', '{"fr": "Malawi", "en": "Malawi", "es": "Malaui", "pt": "Malaui", "ar": "ملاوي"}'::jsonb, '265', 'MWK', 'Africa/Blantyre', 'en', 'optional', true, 'other'),
  ('CD', 'COD', '{"fr": "Congo-Kinshasa", "en": "Congo - Kinshasa", "es": "República Democrática del Congo", "pt": "Congo - Kinshasa", "ar": "الكونغو - كينشاسا"}'::jsonb, '243', 'CDF', 'Africa/Kinshasa', 'fr', 'optional', true, 'other')
on conflict (iso2) do update
  set iso3 = excluded.iso3,
      names = excluded.names,
      dial_code = excluded.dial_code,
      currency_code = excluded.currency_code,
      default_timezone = excluded.default_timezone,
      default_locale = excluded.default_locale,
      economic_zone = excluded.economic_zone;
-- phone_policy et is_active ne sont volontairement PAS réécrits : ce sont des décisions d'exploitation prises
-- après le premier chargement ; rejouer le seed ne doit pas les annuler.
