-- Géographie (prompt 13) : emprise des pays et lecture publique limitée aux colonnes utiles.
--
-- 1. Emprise de chaque pays (rectangle englobant) : sert au contrôle de plausibilité des coordonnées GPS saisies par un
--    restaurateur (avertissement, jamais un refus de frontière : docs/geography-strategy.md, section 9). Les valeurs
--    viennent de Natural Earth (domaine public) par supabase/seed/004_country_bounds.sql ; une emprise absente est permise
--    (pays sans emprise connue : aucun contrôle de plausibilité).
-- 2. Lecture publique des subdivisions limitée aux colonnes dont les listes déroulantes ont besoin : le visiteur ne lit ni
--    la provenance, ni les dates, ni les centres. Les comptes connectés gardent la lecture complète (outils d'administration).

alter table public.countries
  add column bbox_west numeric(9, 6),
  add column bbox_south numeric(9, 6),
  add column bbox_east numeric(9, 6),
  add column bbox_north numeric(9, 6);

alter table public.countries
  add constraint countries_bbox_check check (
    (bbox_west is null and bbox_south is null and bbox_east is null and bbox_north is null)
    or (
      bbox_west is not null and bbox_south is not null and bbox_east is not null and bbox_north is not null
      and bbox_west between -180 and 180 and bbox_east between -180 and 180
      and bbox_south between -90 and 90 and bbox_north between -90 and 90
      and bbox_west < bbox_east and bbox_south < bbox_north
    )
  );

comment on column public.countries.bbox_west is 'Emprise du pays (WGS 84) : longitude ouest. Les quatre bornes vont ensemble.';
comment on column public.countries.bbox_south is 'Emprise du pays (WGS 84) : latitude sud.';
comment on column public.countries.bbox_east is 'Emprise du pays (WGS 84) : longitude est.';
comment on column public.countries.bbox_north is 'Emprise du pays (WGS 84) : latitude nord.';

-- Les administrateurs autorisés (politiques « geography:manage ») renseignent l'emprise comme les autres colonnes du pays.
grant insert (bbox_west, bbox_south, bbox_east, bbox_north) on public.countries to authenticated;
grant update (bbox_west, bbox_south, bbox_east, bbox_north) on public.countries to authenticated;

-- Lecture publique minimale des subdivisions : identifiant, rattachement, code, noms et état.
revoke select on public.administrative_regions from anon;
grant select (id, country_id, parent_id, level_id, code, name, translations, is_active)
  on public.administrative_regions to anon;
