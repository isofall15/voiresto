Inscription et vérification de l’adresse e-mail (phase 10), connexion et déconnexion (phase 11). Règles et menaces : [docs/security.md](../../../docs/security.md), sections 6.1 (inscription), 6.2 (connexion) et 8 (sessions).

| Dossier | Contenu |
| --- | --- |
| `actions/` | `signUpAction`, `verifyEmailAction`, `resendCodeAction` (phase 10), `signInAction` et `signOutAction` (phase 11) : toutes enveloppées par `safeAction` (limite par IP, validation stricte, erreurs génériques, audit) |
| `queries/` | `list-dial-codes.ts` : liste des pays et indicatifs lue dans la table `countries` (client public, cache de données Next.js d’une heure ; sans entrée en cache : liste vide à la construction et en développement, erreur relancée en production pour ne jamais mettre en cache une liste vide) |
| `types/` | Types partagés entre le serveur et le navigateur (`DialCodeOption`) |
| `schemas/` | Schémas Zod du serveur (référence) : inscription, code, connexion |
| `services/` | Cookie signé de la vérification en cours (`pending-verification.ts`, `pending-cookie.ts`), limites par adresse e-mail (`email-rate-limit.ts` : par adresse seule, ou par couple adresse + IP pour la connexion), audit de la connexion (`login-audit.ts` : connexion, déconnexion, échecs répétés, sans adresse en clair), traduction des erreurs du service d’authentification, règles du navigateur (`client-rules.ts`, sans Zod), indicateur de solidité, durées du code (`otp.ts`) |
| `components/` | `SignUpForm`, `VerifyEmailForm`, `LoginForm`, `SignOutButton`, `PasswordStrengthMeter`, `FormFeedbackAlert` et les écrans assemblés par les pages (`SignUpScreen`, `VerifyEmailScreen`, `LoginScreen`) |
| `__tests__/` | Schémas, règles du navigateur comparées au serveur, cookie signé, actions (limites, issues, audit, journaux), formulaires |

Les pages `src/app/[locale]/(auth)/signup`, `verify-email` et `login` ne font qu’assembler ces composants. Les textes sont dans `src/messages` (espace `auth`), jamais dans les composants.

La politique de session (inactivité, durée absolue, cookies) et la liste blanche de l’adresse de retour sont dans `src/lib/security` (`session-activity.ts`, `session-cookie.ts`, `return-to.ts`, `page-guard.ts`) : la connexion et la vérification de l’adresse e-mail ouvrent la session par `startSessionActivity`, la déconnexion la ferme.

Les composants du formulaire de connexion et de profil partagent des aides (`feedbackFor`, `firstCodePerField`, `fieldMessageKey`, `FormFeedbackAlert`) : la fonctionnalité `profile` les importe d’ici (dépendance à sens unique `profile` → `auth`, sans retour).
