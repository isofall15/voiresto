Publicités affichées au public (prompt 22). Règles : [docs/security.md](../../../docs/security.md), section 31. La gestion (création, image, période, activation) est dans `features/admin/advertisements`.

- `api/ads-route.ts` : `GET /api/ads` (`safeRoute`), une publicité au plus ; `src/app/api/ads/route.ts` la ré-exporte seulement.
- `queries/pick-ad.ts` : lecture avec le client public (la base ne rend que les publicités actives dans leur période), ciblage de pays et de langue, tirage au sort, adresse d'image signée d'une heure.
- `components/AdBanner.tsx` : bannière marquée « Publicité », demandée après l'affichage, absente sans rien laisser voir.
- `services/` : emplacements et format (`placements.ts`), contrôle de l'adresse de destination (`target-url.ts`), sans dépendance : partagés avec l'administration.
