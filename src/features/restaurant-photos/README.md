Photos d’un restaurant (prompt 14) : ajout multiple (huit au plus), photo principale, réordonnancement, suppression.

Flux d’envoi (docs/security.md, section 23.2) : le navigateur prépare chaque image (`services/optimize-image.ts` : 1 200 px, miniature de 400 px, WebP, moins de 200 Kio) ; `prepareRestaurantPhotoUploadAction` génère les noms et obtient des adresses d’envoi à usage unique (RLS du stockage) ; le navigateur envoie directement au stockage ; `registerRestaurantPhotoAction` relit les fichiers (`services/register-photo.ts` : signature binaire, taille, dimensions), supprime tout fichier invalide et enregistre la photo.

- `services/photo-rules.ts`, `image-meta.ts` : règles et lecture des dimensions dans l’en-tête (sans bibliothèque), partagées avec le navigateur ; `photo-slot.ts` : emplacement signé (HMAC) ; `register-photo.ts` : enregistrement.
- `actions/` : préparation, enregistrement, photo principale, ordre, suppression (garde `owner`, `safeAction`).
- `queries/photo-views.ts` : adresses signées d’une heure (seaux privés).
- `components/PhotoManager.tsx` : seul composant client ; les images passent par `AppImage` (option `unoptimized` pour les adresses signées).

Ne dépend d’aucune autre fonctionnalité ; la fonctionnalité `restaurants` l’assemble sur la fiche.
