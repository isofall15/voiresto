Briques de sécurité de l'application (phase 9). **Toutes les fonctionnalités les utilisent, sans exception** ; règles d'usage dans [docs/security.md](../../../docs/security.md), section 21.

| Fichier | Rôle |
| --- | --- |
| `guards.ts` | `requireUser`, `requireRole`, `requirePermission`, `requireRestaurantOwnership` : à appeler au début de chaque page privée, action serveur et route API |
| `session-activity.ts`, `session-cookie.ts` | Politique d’expiration des sessions (inactivité de 7 jours pour un restaurateur et de 30 minutes pour un administrateur, durée absolue réglable) : règles pures et cookie d’activité signé ; pose, lecture et suppression des cookies de session (`httpOnly`) |
| `return-to.ts`, `page-guard.ts` | `resolveReturnTo` : liste blanche de l’adresse de retour (jamais de redirection ouverte) ; `requireUserOrRedirect` : garde d’une page ou d’un gabarit privé, qui redirige vers la connexion |
| `signed-value.ts` | `encodeSigned` / `decodeSigned` : charge utile JSON signée par HMAC (préfixe de domaine propre à chaque usage), validée par un schéma strict ; sert aux cookies de la réinitialisation du mot de passe (phase 12) |
| `turnstile.ts` | `verifyTurnstileToken` : validation d’un jeton Cloudflare Turnstile auprès de `siteverify` (jamais un laissez-passer sur une panne) ; `turnstileVerifyUrl` : adresse de validation, remplaçable par un faux service **uniquement** en environnement local, pour les tests de parcours (phase 12) |
| `identity.ts` | Lecture des rôles, permissions et propriétés avec le client de l'utilisateur (RLS) ; aucune clé de service |
| `permissions.ts` | Rôles et catalogue des permissions (copie testée de la table `permissions`) |
| `safe-action.ts` | `safeAction` : enveloppe obligatoire de toute action serveur |
| `safe-route.ts` | `safeRoute` : enveloppe des routes API (origine, type de contenu, taille, erreurs HTTP) |
| `pipeline.ts` | Étapes communes : limitation, droit d'accès, validation stricte, propriété, audit, conversion des erreurs |
| `rate-limit.ts`, `rate-limit-upstash.ts` | Interface `RateLimiter`, limiteur en mémoire (local, test) et Upstash Redis (préproduction, production), clés composées condensées, repli ouvert ou fermé |
| `client-ip.ts`, `hash.ts`, `services.ts` | Adresse IP lue dans les seuls en-têtes de Vercel (et, pour les tests de parcours uniquement, avec `E2E_TRUST_IP_HEADER=1` en environnement local) ; condensation HMAC ; limiteur, clé et contexte de la requête de l’environnement |
| `audit.ts` | `auditLog()` : écriture dans `audit_logs` par le serveur, sans donnée personnelle |
| `logger.ts`, `redact.ts` | Journal structuré avec expurgation automatique ; aucun `console.*` ailleurs (règle ESLint) |
| `errors.ts` | Erreurs typées, codes traduisibles, identifiant de corrélation |
| `headers.ts`, `csrf.ts`, `cors.ts` | En-têtes de sécurité, CSP (publique et à nonce), contrôle d'origine, CORS |

Les tests sont dans `__tests__`. Le proxy (`src/proxy.ts`) et `src/instrumentation.ts` utilisent ces briques sans importer de module « server-only ».
