Inscription et vérification de l’adresse e-mail (phase 10). Règles et menaces : [docs/security.md](../../../docs/security.md), section 6.1.

| Dossier | Contenu |
| --- | --- |
| `actions/` | `signUpAction`, `verifyEmailAction`, `resendCodeAction` : toutes enveloppées par `safeAction` (limite par IP, validation stricte, erreurs génériques, audit) |
| `schemas/` | Schémas Zod du serveur (référence) : inscription, code, renvoi |
| `services/` | Cookie signé de la vérification en cours (`pending-verification.ts`, `pending-cookie.ts`), limite par adresse e-mail, traduction des erreurs du service d’authentification, règles du navigateur (`client-rules.ts`, sans Zod), indicateur de solidité, durées du code (`otp.ts`) |
| `components/` | `SignUpForm`, `VerifyEmailForm`, `PasswordStrengthMeter`, `FormFeedbackAlert` et les deux écrans assemblés par les pages |
| `__tests__/` | Schémas, règles du navigateur comparées au serveur, cookie signé, actions (limites, doublons, journaux), formulaires |

Les pages `src/app/[locale]/(auth)/signup` et `verify-email` ne font qu’assembler ces composants. Les textes sont dans `src/messages` (espace `auth`), jamais dans les composants.
