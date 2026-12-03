Espace administrateur (pages privées, rendu dynamique), prompt 20. Les pages ne font qu’assembler la fonctionnalité `src/features/admin`.

- `layout.tsx` : gabarit commun, sans garde propre à une page.
- `admin/mfa` : double authentification (configuration au premier passage, puis code à chaque connexion).
- `admin/(console)` : accueil, `users`, `users/[id]` et `audit`, avec la navigation d’administration.

Chaque page de la console appelle elle-même `requireAdminOrRedirect`, avec la permission précise quand elle en a une (un gabarit n’est pas rendu à chaque navigation) ; `admin/mfa`, seule page ouverte à un administrateur à un seul facteur, vérifie la connexion puis le rôle. Visiteur : connexion ; compte non autorisé : « introuvable » ; administrateur à un seul facteur : `admin/mfa`. Les actions serveur refont les mêmes contrôles. Voir [docs/security.md](../../../../docs/security.md), section 29.
