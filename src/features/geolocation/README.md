Client de géolocalisation du navigateur (phase 16) : bouton « Autour de moi », issues explicites, dernière position mémorisée. Règles : [docs/security.md](../../../docs/security.md), section 25.

| Dossier | Contenu |
| --- | --- |
| `components/` | `LocateButton` (grand bouton avec le pictogramme de position et une phrase d'aide), `LocationStatus` (refus, indisponibilité, délai dépassé, navigateur sans géolocalisation ; date de la position mémorisée et « Oublier ma position ») |
| `services/` | `request-position.ts` (API HTML5 Geolocation), `stored-position.ts` (mémoire locale), `use-geolocation.ts` (état de la position), `format-age.ts` (« il y a 5 minutes ») |
| `types/` | `GeolocationOutcome` et `StoredPosition` |
| `__tests__/` | Les quatre issues, les réglages, la mémoire locale, les composants, le hook |

Règles à retenir :

- **La demande d'autorisation n'est faite qu'après un geste du visiteur** (clic sur le bouton), jamais au chargement de la page.
- **Précision modeste** (`enableHighAccuracy: false`), délai de 10 secondes, position de moins de 5 minutes réutilisable pour une première demande : économie de batterie. « Actualiser ma position » exige en revanche une mesure neuve. Un garde-fou global de 45 secondes évite l'attente infinie quand le visiteur ignore la demande d'autorisation.
- **Quatre issues expliquées** : accordée, refusée, indisponible, délai dépassé (et « sans géolocalisation » pour un navigateur ou un contexte non sécurisé).
- **La position est arrondie** à trois décimales (environ 110 m) **dès la réponse du navigateur** : la valeur précise ne quitte pas `requestPosition`.
- **Mémoire locale** (`localStorage`, clé `nearesto:last-position`) : position arrondie et date ; valable **24 heures** ; lue sans nouvelle demande d'autorisation ; effaçable par le visiteur. Un stockage bloqué (navigation privée) ne fait jamais échouer la recherche. Le serveur ne la reçoit jamais autrement que dans une recherche, arrondie, et ne l'enregistre pas.
