« Mon profil » (phase 11) : un utilisateur consulte et modifie son nom, son téléphone et sa langue préférée. Règles : [docs/security.md](../../../docs/security.md), section 6.2.

| Dossier | Contenu |
| --- | --- |
| `actions/` | `updateProfileAction` : enveloppée par `safeAction` (accès `user`, limite d’écriture, schéma strict, audit `profile.update` sans nom ni téléphone) ; l’identifiant visé est celui de la session, l’écriture passe par le client de l’utilisateur (RLS) |
| `queries/` | `load-profile.ts` : lecture du profil de la session (garde de page, client de l’utilisateur) |
| `schemas/` | `profileUpdateSchema` : nom, téléphone E.164 facultatif, langue ; tout autre champ est refusé |
| `services/` | `split-phone.ts` : sépare le numéro enregistré (E.164) en indicatif et numéro national pour le formulaire, à partir de la liste des pays |
| `components/` | `ProfileForm` (formulaire client) et `ProfileScreen` (écran assemblé par la page, qui ajoute la section « Mot de passe » : `ChangePasswordForm` de la fonctionnalité `auth`, phase 12) |
| `__tests__/` | Schéma, séparation du numéro, action (isolation, journaux), formulaire |

La page `src/app/[locale]/(dashboard)/dashboard/profile` assemble `ProfileScreen` et la liste des indicatifs (`listDialCodes`, fonctionnalité `auth`). Les règles de nom et de téléphone sont partagées avec l’inscription (`src/lib/validation/profile-fields.ts` côté serveur, `client-field-rules.ts` côté navigateur).

**Dépendance entre fonctionnalités :** `profile` importe de `auth` les aides de formulaire (retour d’action, messages par champ, `FormFeedbackAlert`) et la liste des indicatifs (par la page) ; `auth` n’importe rien de `profile`. Aucune dépendance circulaire. Si une troisième fonctionnalité en a besoin, ces aides passent dans `src/components/ui` ou `src/lib`.
