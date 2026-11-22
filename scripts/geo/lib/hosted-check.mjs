import { sqlText } from './normalize.mjs';

// Requête de CONTRÔLE, en lecture seule, à lancer sur une base hébergée (préproduction, production) après le chargement des
// données géographiques : pour chaque pays, les niveaux, les subdivisions et les unités masquées présents en base sont comparés
// à ceux des fichiers de données versionnés (scripts/geo/data/<pays>.json). Une seule instruction `select`, aucune écriture.
// Elle est aussi jouée par le test de base généré (27-geography-imported-countries.test.sql) : elle ne peut pas se périmer.

/** @param {{ iso2: string, levels: unknown[], units: { active?: boolean }[] }[]} datasets */
export function hostedCheckQuery(datasets) {
  const expected = datasets
    .map(
      (dataset) =>
        `    (${sqlText(dataset.iso2)}, ${dataset.levels.length}, ${dataset.units.length}, ${dataset.units.filter((unit) => unit.active === false).length})`,
    )
    .join(',\n');
  return [
    'with expected (iso2, levels, units, hidden) as (',
    '  values',
    expected,
    '),',
    'actual as (',
    '  select c.iso2, c.is_active, c.bbox_west is not null as has_bounds,',
    '    (select count(*) from public.country_admin_levels as l where l.country_id = c.id) as levels,',
    '    (select count(*) from public.administrative_regions as r where r.country_id = c.id) as units,',
    '    (select count(*) from public.administrative_regions as r where r.country_id = c.id and not r.is_active) as hidden,',
    '    exists (select 1 from public.pricing_plans as p',
    "      where p.currency_code = c.currency_code and p.plan_code = 'restaurant_base' and p.is_active) as has_price",
    '  from public.countries as c',
    ')',
    'select e.iso2,',
    '  a.is_active as pays_actif,',
    '  a.levels as niveaux, e.levels as niveaux_attendus,',
    '  a.units as unites, e.units as unites_attendues,',
    '  a.hidden as masquees, e.hidden as masquees_attendues,',
    '  a.has_price as tarif_actif,',
    '  case when a.iso2 is not null and a.has_bounds and a.has_price',
    '    and a.levels = e.levels and a.units = e.units and a.hidden = e.hidden',
    "    then 'ok' else 'ECART' end as resultat",
    'from expected as e left join actual as a on a.iso2 = e.iso2',
    'order by e.iso2',
  ].join('\n');
}

/** Contenu du fichier `scripts/geo/hosted-check.sql` : commentaire d'usage puis la requête. */
export function hostedCheckFile(datasets) {
  return [
    "-- Contrôle des données géographiques d'une base HÉBERGÉE (lecture seule : un seul « select », aucune écriture).",
    '--',
    '-- FICHIER GÉNÉRÉ par scripts/geo/generate-hosted-check.mjs : ne pas modifier à la main (« npm run geo:hostedcheck »).',
    '--',
    "-- À lancer, après le chargement des données, dans l'éditeur SQL du projet Supabase ou avec psql.",
    '-- Attendu : une ligne par pays (24), « resultat » = ok partout (géographie conforme aux fichiers ET tarif actif dans la devise du pays : « tarif_actif » vrai). Toute ligne « ECART » arrête la mise en service du pays.',
    "-- « pays_actif » montre l'état du pays : faux avant l'activation, vrai après.",
    '-- Guide : docs/runbooks/geography-rollout.md',
    '',
    `${hostedCheckQuery(datasets)};`,
    '',
  ].join('\n');
}
