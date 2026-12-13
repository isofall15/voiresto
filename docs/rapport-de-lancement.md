# Rapport de lancement : validation finale (phase 32)

- **Statut :** présenté au propriétaire le 11/12/2026 ; **feu vert explicite reçu le même jour** ; mise en ligne faite le 11/12/2026 (section 11). Restent les gestes du propriétaire (section 8).
- **Version contrôlée :** branche `main` au commit `2f24581` (les trois contrôles de GitHub verts), plus deux demandes de fusion, chacune avec ses trois contrôles verts : la n° 20 (répétition vingt fois des parcours de compte) et la n° 21 (relecture des traductions : 5 127 tests unitaires, 3 380 tests de base de données, 687 parcours de navigateur, tous réussis). **Elles ont été fusionnées après le feu vert** (section 11).
- **Documents liés :** [non-regression-matrix.md](non-regression-matrix.md) (preuve de chaque critère), [security/audit-interne.md](security/audit-interne.md), [security/rapport-attaque-2026-12-05.md](security/rapport-attaque-2026-12-05.md), [runbooks/deploiement.md](runbooks/deploiement.md), [payments.md](payments.md), [scalability.md](scalability.md).

## 1. En bref

**Le site est prêt à s'ouvrir au public, sans paiement réel, sous deux conditions restantes** (la condition 3 est remplie depuis le 13/12/2026).

1. ~~Fusionner les demandes 20 et 21~~ : **fait le 11/12/2026**, textes corrigés en production (section 11).
2. Recoller les trois modèles d'e-mail dans les consoles Supabase (préproduction, puis production).
3. ~~Décider des pages légales~~ : **fait le 13/12/2026**, pages « Confidentialité », « Conditions d'utilisation » et « Mentions légales » écrites (section 6, risque R1).
4. Faire l'essai sur un vrai téléphone (WhatsApp, installation, vitesse) : je ne peux pas le faire depuis ce poste.

| Ce qui est établi | Résultat |
| --- | --- |
| Critères du cahier (partie 16) | **26 sur 26 remplis** : 20 sans réserve, 6 avec une réserve écrite (section 2) |
| Tests automatiques sur `main` | 5 106 tests unitaires, 3 380 tests de base de données (RLS comprise), 687 parcours de navigateur : **tous réussis** (exécution GitHub du 11/12/2026) |
| Inscription, connexion, mot de passe oublié répétés 20 fois | **3 080 parcours rejoués, 3 080 réussis**, sur téléphone et sur ordinateur, sans aucune reprise (section 3.2) |
| Relecture des cinq langues | **Faite** : 200 textes corrigés (espagnol au vouvoiement, portugais du Portugal, anglais américain, arabe, apostrophes) ; relecture par des personnes qui parlent chaque langue **non faite** |
| Secrets, dépendances | Aucun secret dans le code ni dans l'historique ; **0 vulnérabilité** dans ce qui part en production |
| Attaques par des agents indépendants | Deux campagnes (05/12 et 10/12), huit constats, **tous corrigés ou acceptés par écrit** ; deux familles d'attaque n'ont **pas** pu être rejouées (section 4.3) : un test d'intrusion professionnel est recommandé |
| Production | HTTPS et HSTS en place, test de fumée 14 sur 14, 45 migrations appliquées (identiques au dépôt), tâche planifiée exécutée chaque jour avec succès, sauvegarde et restauration éprouvées |
| Paiements réels | **Non ouverts** : six points à régler avec SasPay (section 6, risque R2) |

## 2. Les 26 critères du cahier (partie 16)

Chaque critère renvoie à sa ligne de [non-regression-matrix.md](non-regression-matrix.md), qui liste les fichiers de test, la date et le document de référence. « Réserve » veut dire : le critère est rempli par ce que les tests prouvent, et un point précis n'est **pas** prouvé.

| N° | Critère | Statut | Preuve | Réserve |
| --- | --- | --- | --- | --- |
| F1 | Créer et vérifier un compte | Conforme | `tests/e2e/auth-signup.spec.ts`, `tests/e2e/auth-login.spec.ts`, `supabase/tests/database/24-signup-trigger.test.sql` ; répété 20 fois (3.2) ; inscription réelle par e-mail réussie en production le 02/12/2026 | — |
| F2 | Plusieurs restaurants par restaurateur | Conforme | `tests/e2e/restaurants.spec.ts`, `supabase/tests/database/28-restaurant-management.test.sql` | — |
| F3 | Abonnement indépendant par restaurant | Conforme | `supabase/tests/database/10-billing.test.sql`, `tests/e2e/payments.spec.ts` (deux restaurants, deux abonnements payés séparément) | — |
| F4 | Formulaires géographiques dépendants | Conforme | `tests/e2e/geography.spec.ts`, `supabase/tests/database/05-geography.test.sql` ; 24 pays chargés | Points ouverts sur les données des 23 pays (licence d'origine, relecture locale) : [geography-review-countries.md](geography-review-countries.md) §4 |
| F5 | Quinze menus au plus par catégorie | Conforme | `supabase/tests/database/29-menu-management.test.sql`, `tests/supabase/menu-limit-concurrency.test.ts` (accès simultanés) | — |
| F6 | Horaires correctement affichés | Conforme | `src/features/public-pages/__tests__/open-now.test.ts` (fuseau, traversée de minuit), `tests/e2e/public-pages.spec.ts` | — |
| F7 | Restaurants expirés invisibles | Conforme | `supabase/tests/database/33-subscription-expiration.test.sql`, `tests/e2e/expiration.spec.ts` ; en production, la tâche d'expiration a réussi les 09, 10 et 11/12/2026 (0 erreur) | — |
| F8 | Proches en priorité | Conforme | `supabase/tests/database/30-proximity-search.test.sql`, `tests/e2e/search.spec.ts` ; mesures sur un million de restaurants : [scalability.md](scalability.md) §14 | — |
| F9 | Bouton WhatsApp | Conforme | `src/features/search/__tests__/whatsapp.test.ts`, `tests/e2e/buttons.spec.ts` | Lien et libellé vérifiés dans le navigateur ; **essai sur un vrai téléphone avec WhatsApp non fait** |
| F10 | Pages publiques sans authentification | Conforme | `tests/e2e/home.spec.ts`, `tests/e2e/public-pages.spec.ts` ; test de fumée de la production du 11/12/2026 (14 sur 14) | — |
| S1 | Un restaurateur ne voit pas les données d'un autre | Conforme | `tests/supabase/rls-api.test.ts`, `supabase/tests/database/15-rls-restaurants.test.sql` ; campagnes d'attaque : lecture ou modification des données d'un autre restaurateur dans toutes les tables principales, tout refusé | — |
| S2 | Administration inaccessible aux non autorisés | Conforme | `supabase/tests/database/34-admin-space.test.sql`, `tests/e2e/admin.spec.ts` | — |
| S3 | Validation côté serveur | Conforme | `tests/security/server-validation.test.ts`, `src/lib/security/__tests__/safe-action.test.ts` | — |
| S4 | Clés secrètes non exposées | Conforme | `tests/security/client-bundle.test.ts`, `tests/security/secret-scanner.test.ts` ; analyse de tout l'historique du 11/12/2026 : aucun secret ; le test de fumée vérifie le code envoyé au navigateur | — |
| S5 | Paiements vérifiés côté serveur | Conforme | `supabase/tests/database/32-payments-processing.test.sql`, `src/features/subscriptions/__tests__/webhook-route.test.ts`, `tests/e2e/payments.spec.ts` (webhooks forgés, rejoués, montants falsifiés) | Prouvé avec le prestataire simulé et le bac à sable de SasPay ; **le vrai prestataire n'est pas ouvert** (risque R2) |
| S6 | RLS testée | Conforme | `supabase/tests/database/01-rls-everywhere.test.sql`, `supabase/tests/database/22-rls-posture.test.sql` ; 44 fichiers, 3 380 vérifications réussies | — |
| P1 | Dix restaurants au premier chargement | Conforme | `src/features/search/__tests__/search-schema.test.ts`, `tests/e2e/search.spec.ts` | — |
| P2 | Réponses d'API optimisées | Conforme | `src/features/search/__tests__/response-size.test.ts`, `tests/performance/pages.spec.ts` | — |
| P3 | Images compressées | Conforme | `src/features/restaurant-photos/__tests__/optimize-image.test.ts`, `tests/e2e/restaurants.spec.ts` | — |
| P4 | Pages rapides sur mobile | Conforme | `tests/performance/pages.spec.ts` (budgets sur réseau lent émulé) ; Lighthouse mobile : [performance.md](performance.md) §12 (accessibilité 100, LCP environ 1,1 s) | Mesures **émulées** sur ordinateur, pas sur un téléphone réel en réseau africain |
| P5 | Interface essentielle hors connexion | Conforme | `tests/e2e/pwa.spec.ts`, `src/features/offline/__tests__/cache-rules.test.ts` | **Installation sur un vrai téléphone non essayée** |
| D1 | Compile sans erreur | Conforme | `.github/workflows/ci.yml` (lint, types, tests, build) vert sur `main` | — |
| D2 | Déploiement Vercel | Conforme | `tests/security/vercel-config.test.ts` ; production en ligne, test de fumée du 11/12/2026 | — |
| D3 | Variables d'environnement | Conforme | `src/lib/env/__tests__/schema.test.ts`, `tests/security/startup-validation.test.ts` (le site refuse de démarrer si une variable manque) | La liste des variables de Vercel a été relue le 10/12/2026 ; **à relire avant l'ouverture** (section 8) |
| D4 | Migrations reproductibles | Conforme | `tests/supabase/migrations.test.ts` ; la base est reconstruite de zéro puis testée à chaque envoi ; 45 migrations en production, la dernière `20261210120000`, comme le dépôt | — |
| D5 | Dépôt GitHub synchronisé | Conforme | `scripts/__tests__/check-repo-sync.test.ts` ; `main` protégée (demande de fusion et trois contrôles obligatoires) | — |

**Défauts trouvés par cette phase sur ses propres outils :** la première répétition n'a joué que 2 combinaisons sur 6 (fichier corrigé, test ajouté) ; les traductions contenaient 200 écarts avec les conventions décidées (section 3.1).

## 3. Qualité

### 3.1 Relecture des traductions (cinq langues)

Les 1 263 textes de chaque langue ont été relus en entier. Décisions du propriétaire du 11/12/2026 : **espagnol au vouvoiement partout** (comme le français) et **portugais du Portugal partout**.

| Langue | Textes corrigés | Nature des corrections |
| --- | --- | --- |
| Français | 8 | Apostrophes typographiques dans les pages d'erreur |
| Anglais | 21 | Orthographe américaine partout, « email », « Internet », cinq tournures calquées sur le français |
| Espagnol | 97 | Tutoiement remplacé par le vouvoiement dans les textes publics |
| Portugais | 51 | Portugais du Brésil (« você », « conexão », « Carregando »…) remplacé par celui du Portugal |
| Arabe | 23 | Signe du tanwin, consignes au singulier, vocabulaire de l'administration |

S'y ajoutent la page d'erreur globale (qui recopie ces phrases) et **les trois modèles d'e-mail de Supabase** (espagnol au vouvoiement, portugais sans « você », apostrophes du français). Un test (src/i18n/language-conventions.test.ts, demande 21) garde ces conventions ; il échouait 17 fois avant les corrections. Les conventions sont écrites dans `src/i18n/README.md`.

**Limite :** cette relecture est faite par l'assistant, pas par des personnes dont c'est la langue. L'arabe et le portugais méritent un regard humain avant une campagne dans ces langues.

### 3.2 Inscription, connexion et mot de passe oublié répétés vingt fois

Le fichier .github/workflows/repetition-comptes.yml (demande 20) rejoue **20 fois, sans aucune reprise**, trois groupes de parcours sur téléphone et sur ordinateur (six tâches) : inscription, connexion, mot de passe oublié et modifié. Elle ne tourne que sur demande ou quand ce fichier change ; elle ne touche ni la production ni la préproduction.

**Résultat (exécution GitHub du 11/12/2026) : 3 080 parcours rejoués, 3 080 réussis, 0 échec, 0 reprise.**

| Groupe | Parcours par répétition | Téléphone | Ordinateur |
| --- | --- | --- | --- |
| Inscription | 20 | 400 sur 400 | 400 sur 400 |
| Connexion | 28 | 560 sur 560 | 560 sur 560 |
| Mot de passe oublié et modifié | 29 | 580 sur 580 | 580 sur 580 |

**Défaut trouvé et corrigé en chemin :** la première version du fichier fusionnait les trois groupes et n'a joué que « mot de passe » (1 160 parcours, 2 tâches sur 6). La correction écrit les six combinaisons une à une, et un test (tests/security/repetition-comptes-workflow.test.ts, demande 20) refuse le retour à la forme fautive.

### 3.3 Charte, interface et simplicité

| Contrôle | Résultat | Preuve |
| --- | --- | --- |
| Couleurs, tailles et rayons uniquement par jetons | Aucune valeur en dur dans `src` en dehors de la définition des jetons (`src/app/globals.css`) | Recherche du 11/12/2026 ; `src/components/ui/__tests__/design-rules.test.ts` |
| Contraste d'au moins 7:1 (texte courant) et 4,5:1 (grand texte) | Chaque paire de couleurs est contrôlée par calcul | `src/components/ui/__tests__/design-tokens.test.ts` |
| Bouton WhatsApp : vert 700, texte blanc, jamais de doré | Conforme | `src/components/ui/__tests__/Button.test.tsx` |
| Or jamais en texte courant | Conforme | `src/components/ui/__tests__/design-rules.test.ts` |
| Logo toujours rendu par le composant `Logo`, jamais déformé | Conforme ; les images du logo ne contiennent aucun slogan | `src/components/brand/__tests__/Logo.test.tsx`, `tests/security/brand-assets.test.ts` |
| Slogans « Découvrez • Savourez • Partagez » et « Votre guide culinaire en Afrique » | Écrits en texte traduit à l'accueil (vérifié sur le site réel en français et en arabe) ; aucune signature en anglais en dehors du fichier anglais | `src/messages/*.json` |
| Aucun bouton sans effet, aucun bouton inactif avant le chargement | Conforme | `tests/e2e/buttons.spec.ts` |
| Légèreté et vitesse | Budgets de poids et de temps contrôlés à chaque envoi ; Lighthouse mobile : accessibilité 100, bonnes pratiques 100 | [performance.md](performance.md) |
| Typographie française | Espaces insécables et guillemets contrôlés ; apostrophes typographiques maintenant imposées dans les cinq langues | src/i18n/language-conventions.test.ts, `src/i18n/check-translations.test.ts` |

**Écart avec la consigne de la phase :** le fichier source du logo est une **image** (`docs/brand/source/logo-voiresto.webp`), pas un fichier vectoriel : il n'en existe pas (décision du 03/12/2026). Le logo en haute définition dépend donc de cette image.

## 4. Sécurité

### 4.1 Secrets

- `npm run scan:secrets` : arbre et **historique complet** propres (11/12/2026). Le contrôle de GitHub ajoute gitleaks à chaque envoi.
- Le code envoyé au navigateur ne contient aucun secret (test du paquet, et vérification du test de fumée sur le site réel).
- Dans GitHub : uniquement les quatre entrées de la sauvegarde nocturne (accès en lecture seule à la base, jeton limité au dépôt privé des copies).

### 4.2 Dépendances

- `npm audit` sur ce qui part en production : **0 vulnérabilité**.
- `npm audit` complet : deux alertes de gravité moyenne dans des outils de développement (`glob`, `minimatch`), qui n'arrivent jamais en production. Les demandes automatiques n° 13 et n° 14 de Dependabot les corrigent ; elles ne sont utilisables qu'à partir du 16 ou 17/12/2026 (règle des sept jours de la chaîne d'approvisionnement).
- Contrôle des dépendances : 36 paquets directs, aucun écart, un avertissement (version d'`eslint` signalée comme remplacée, outil de développement).

### 4.3 Attaques par des agents indépendants

| Campagne | Résultat |
| --- | --- |
| 05/12/2026 (agents sur l'application locale) | Six constats (F1 à F6), tous traités |
| 10/12/2026 (deuxième vague, agents neufs) | Deux constats de plus (F7, F8) ; F7 corrigée et revérifiée par de nouveaux agents (aucune faille), F8 réduite et le reste accepté par écrit |
| Phase 32 | **Aucune nouvelle attaque lancée.** Les agents « injections » et « infrastructure » ont été arrêtés par les protections de sécurité d'Anthropic et ne doivent pas être relancés ; les autres sont conçus pour l'application locale, que ce poste ne peut pas démarrer en entier (ports réservés par Windows, mémoire) ; la production n'est jamais visée |

**Recommandation :** faire réaliser par une société spécialisée un **test d'intrusion professionnel** (section 7) : il couvre justement les injections et l'infrastructure, que les agents n'ont pas pu rejouer.

### 4.4 OWASP Top 10 (édition 2025)

Le tableau complet, avec les contrôles et les fichiers de test de chaque catégorie, est dans [security/audit-interne.md](security/audit-interne.md) §12 ; [security.md](security.md) §18 le rattache aux règles du projet. Bilan de la phase 32 :

| Catégorie | Statut | Ce qui reste |
| --- | --- | --- |
| A01 Contrôle d'accès | Conforme | — |
| A02 Mauvaise configuration | Conforme pour le code ; réglages des consoles relus le 10/12/2026 | Relire les consoles avant l'ouverture (section 8) |
| A03 Chaîne d'approvisionnement | Conforme | Deux demandes Dependabot à fusionner vers le 17/12/2026 |
| A04 Cryptographie | Conforme | — |
| A05 Injection | Conforme dans le code | `'unsafe-inline'` pour les scripts des pages publiques (risque faible, R5) ; injections à faire attaquer par un professionnel |
| A06 Conception | Conforme | — |
| A07 Authentification | Conforme | Jeton de rafraîchissement volé : limite de l'offre gratuite de Supabase (R6) |
| A08 Intégrité | Conforme | — |
| A09 Journalisation et alertes | Conforme, mieux qu'à l'audit du 05/12 | Alertes par e-mail et supervision en service depuis le 11/12/2026 ; pas d'alerte sur les motifs suspects (R7) |
| A10 Situations exceptionnelles | Conforme | — |

## 5. Contrôles de la production (lecture seule, 11/12/2026)

| Contrôle | Résultat | Qui |
| --- | --- | --- |
| HTTPS forcé | HTTP vers HTTPS en redirection 308 ; `voiresto.com` vers `www.voiresto.com` | Fait |
| HSTS | Un an, sous-domaines compris, sans préchargement | Fait |
| Certificat | Valide du 04/12/2026 au 04/03/2027 (renouvelé par l'hébergeur) | Fait |
| En-têtes de sécurité | Politique de contenu, `X-Frame-Options`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, `COOP` présents | Fait |
| Test de fumée | **14 vérifications sur 14** (`npm run smoke -- https://www.voiresto.com`) | Fait |
| Route de santé | `/api/health` répond 200, sans mise en cache | Fait |
| Migrations | 45 appliquées, la dernière `20261210120000` : identiques au dépôt | Fait |
| Tâche d'expiration | Exécutée chaque jour vers 03 h 17 UTC, succès, 0 erreur (09, 10 et 11/12/2026) | Fait |
| Sauvegarde et restauration | Sauvegarde deux fois par jour depuis le 12/12/2026 ; restauration réelle éprouvée (base : 74 s ; photos : 5 sur 5 identiques) ; objectifs de reprise validés (perte au plus 24 h, reprise en 4 h) | Fait ; première exécution planifiée vérifiée le 12/12 (réussie, mais lancée par GitHub avec 15 heures de retard : un second horaire a été ajouté) |
| Supervision | Sondes externes et alertes par e-mail en service | Fait |
| E-mails | Envoi réel de production prouvé le 02/12/2026 (inscription) ; DKIM présent, DMARC en mode « observation » | **SPF absent : à ajouter** (R4) |
| Variables d'environnement de Vercel | 16 en production (relevé du 10/12/2026) | **Propriétaire : relire** |
| Plafonds de dépenses | Vercel Hobby n'a pas de plafond réglable ; Supabase gratuit coupe le service au lieu de facturer ; Brevo gratuit limite à 300 e-mails par jour ; comportement d'Upstash à confirmer ([runbooks/quotas.md](runbooks/quotas.md)) | **Propriétaire : confirmer** |
| Conditions de l'offre Vercel Hobby | Usage non commercial à vérifier avant les vrais paiements | **Propriétaire** |
| Domaine | Vérifications de domaine, DKIM et DMARC présents ([runbooks/dns.md](runbooks/dns.md)) ; SPF absent (R4) | Fait, sauf SPF |

Contenu de la base de production au 11/12/2026 : 1 restaurant et 2 comptes. Elle est donc **quasi vide** : aucun restaurateur réel n'est encore inscrit.

## 6. Risques résiduels

Aucun n'est critique. Rangés du plus important au moins important.

| N° | Gravité | Risque | Mesure |
| --- | --- | --- | --- |
| R1 | Moyenne | **Pages légales écrites le 13/12/2026** (confidentialité, conditions, mentions légales, cinq langues), à partir des informations du propriétaire, qui les a validées. Elles n'ont été relues **ni par un juriste, ni par des personnes parlant les autres langues**. Les démarches auprès de la Commission des données personnelles du Sénégal (CDP) restent à faire : déclaration du site et autorisation de transfert des données hors du pays | Le propriétaire fait les démarches auprès de la CDP et, s'il le peut, fait relire les textes par un juriste |
| R2 | Élevée pour les paiements | Paiements réels non ouverts. Six points restent à régler ([payments.md](payments.md) §1.3), dont le premier est **bloquant** : SasPay facture des frais au payeur malgré le réglage « déduit » (3 158 payés pour 3 000 lors de l'essai). Les autres : essai d'un paiement échoué, essai de la signature réelle du webhook sur un aperçu Vercel, couverture des pays avec la clé de production, mention dans la politique de confidentialité (faite le 13/12/2026), clés de production. Pas de remboursement prévu par SasPay | Ouvrir le site **sans paiement**, avec les offres gratuites de l'administration, et ouvrir les paiements pays par pays quand ces points sont réglés |
| R3 | Moyenne | Textes en arabe et en portugais relus par l'assistant seulement | Faire relire par une personne dont c'est la langue |
| R4 | Moyenne | Pas d'enregistrement SPF sur le domaine ; DMARC en observation seulement | Ajouter SPF (Brevo), puis resserrer DMARC après quelques semaines de mesures |
| R5 | Faible | `'unsafe-inline'` pour les scripts des pages publiques (choix imposé par le rendu statique) | À revoir quand Next.js stabilisera l'intégrité des sous-ressources |
| R6 | Moyenne | Un jeton de rafraîchissement volé échappe à la durée de vie de 15 minutes | Réglages de session de Supabase : offre payante |
| R7 | Moyenne | Pas d'alerte automatique sur les motifs suspects (échecs de signature, pics de refus) | À prévoir avec l'exploitation |
| R8 | Moyenne | Un indice de durée de réponse peut encore trahir qu'une adresse a un compte pour qui parle directement au service d'authentification (F8, accepté) | Défi anti-robot si le besoin se confirme |
| R9 | Moyenne | Offres gratuites : Supabase (pause du projet en cas d'inactivité, coupure au dépassement), Vercel (conditions d'usage), Brevo (300 e-mails par jour) | Passer aux offres payantes avant la montée en charge |
| R10 | Faible | L'adresse de retour de Supabase finit par `/**` | Resserrer sur `https://www.voiresto.com` (le site n'utilise aucun lien de retour) |
| R11 | Moyenne | Données géographiques des 23 pays : licence d'origine à confirmer pour trois pays (Guinée équatoriale, Congo-Brazzaville, Togo), unités sans centre dans sept pays | Relecture locale ; ouverture progressive (section 7) |

## 7. Recommandations

### 7.1 Test d'intrusion professionnel

Avant une campagne publique, faire attaquer le site par une société spécialisée, avec un cadre écrit (périmètre, dates, accord de l'hébergeur et de Supabase). Il doit couvrir ce que les agents n'ont pas pu rejouer : **injections** et **infrastructure**. Il se fait sur la préproduction (une seconde base Upstash est nécessaire pour y essayer la connexion : [runbooks/deploiement.md](runbooks/deploiement.md) §10), jamais sur la production sans accord écrit.

### 7.2 Plan de montée en charge

Le plan complet est dans [scalability.md](scalability.md) (paliers, déclencheurs mesurés, liste de contrôle). Résumé, adapté à l'état actuel :

| Palier | Quand | Actions |
| --- | --- | --- |
| 0. Lancement (aujourd'hui) | Quelques centaines de restaurants au plus | Offres gratuites ; supervision et sauvegardes en service ; budgets de performance contrôlés |
| Avant le palier 1 | Dès que le trafic réel dépasse les limites gratuites, ou avant les premiers paiements | Passer Vercel en offre Pro (usage commercial), Supabase en offre payante (pas de pause, sauvegardes plus fines, réglages de session), Brevo en offre payante |
| 1. Croissance | Dizaines de milliers de restaurants | Surveiller la latence du 95e centile de la recherche, le processeur de la base, la durée de la tâche planifiée (aujourd'hui une fois par jour, limite de l'offre gratuite) |
| 2 et 3 | Plusieurs centaines de milliers de restaurants et plus | Réplicas de lecture, précalcul par cellules géographiques : seulement si les mesures le justifient |

La recherche a été mesurée sur **un million de restaurants** ([scalability.md](scalability.md) §14) et l'application complète sous charge le 05/12/2026 (§15) ; la mesure est limitée par la mémoire de ce poste et doit être refaite sur l'infrastructure payante avant le palier 1.

### 7.3 Ouverture progressive des pays

Les 24 pays sont actifs dans les bases. Une ouverture **par vagues** limite les risques : données, langue, paiement et assistance sont chacun vérifiés sur peu de pays avant d'élargir.

| Vague | Pays | Pourquoi |
| --- | --- | --- |
| 1 | Sénégal | Pays de référence : données relues en détail ([geography-review-sn.md](geography-review-sn.md)) |
| 2 | Côte d'Ivoire, Bénin, Cameroun | Français comme langue, données avec centres (point ouvert : noms des niveaux de la Côte d’Ivoire), paiement à vérifier avec la clé de production |
| 3 | Autres pays de l'UEMOA et de la CEMAC | Après relecture locale des données et des conditions de paiement |
| 4 | Pays anglophones et d'Afrique de l'Est et australe | Interface anglaise relue par une personne du pays ; données sans centres pour Rwanda, Tanzanie, Congo-Kinshasa |

Le choix et le rythme des vagues sont des décisions du propriétaire. Les 24 pays sont déjà actifs dans les bases : l'ouverture par vagues se fait donc par la communication. Le retour arrière d'un chargement de pays est décrit dans [runbooks/geography-rollout.md](runbooks/geography-rollout.md), section 4.

## 8. Gestes à faire par le propriétaire

Je ne peux pas faire ces gestes depuis ce poste (consoles) ou ils demandent ta décision. Coche au fur et à mesure et note la date dans [runbooks/deploiement.md](runbooks/deploiement.md), section 9.

**Avant l'ouverture au public**

- ☐ **Recoller les trois modèles d'e-mail** (`supabase/templates/confirmation.html`, `recovery.html`, `password_changed_notification.html`) dans les consoles Supabase : d'abord la préproduction, puis la production ([runbooks/email.md](runbooks/email.md) §3). Sans ce geste, les e-mails gardent l'ancien texte.
- ☑ **Pages légales** : informations fournies et textes validés le 13/12/2026 (R1).
- ☐ **CDP** : déclarer le site et demander l'autorisation de transférer des données hors du Sénégal (R1).
- ☐ **Essai sur un vrai téléphone** : ouvrir le site, installer l'application, passer en mode avion, toucher le bouton WhatsApp d'un restaurant.
- ☐ **Relire les variables de Vercel** (16 en production) et la liste des réglages Supabase de production (jeton à 900 secondes, confirmation du téléphone, TOTP, limites de débit).
- ☐ **Plafonds de dépenses** : confirmer ce que chaque service fait au dépassement ([runbooks/quotas.md](runbooks/quotas.md)).
- ☐ **Conditions de Vercel Hobby** : vérifier l'usage commercial avant les vrais paiements.
- ☐ **Resserrer l'adresse de retour de Supabase** (R10) et **ajouter l'enregistrement SPF** (R4).

**Rendez-vous déjà prévus**

- ☑ **12/12/2026** : sauvegarde planifiée vérifiée (base et photos) ; retard de GitHub constaté, second horaire ajouté.
- ☐ **Vers le 17/12/2026** : me dire « reprends Dependabot » (demandes n° 13 et n° 14).

**Pour ouvrir les paiements (plus tard)**

- ☐ Régler avec SasPay les six points de [payments.md](payments.md) §1.3, puis activer `saaspay` dans `PAYMENT_PROVIDERS` après un nouvel accord écrit.
- ☐ Fixer le prix de la mise en avant (décision du propriétaire, phase 22).
- ☐ Faire relire l'arabe et le portugais (R3).
- ☐ Commander le test d'intrusion professionnel (7.1).

## 9. Ce que ce rapport ne couvre pas

- Aucune attaque n'a été menée contre la production ni contre la préproduction.
- Le parcours de création de compte n'a pas pu être rejoué sur la préproduction (limiteur de débit factice) : il l'a été vingt fois sur une base locale reconstruite à chaque exécution.
- Les réglages faits à la main dans les consoles (Supabase, Vercel, Brevo, Upstash, DNS) ne sont lus que quand tu me les montres ou quand un test les voit de l'extérieur.
- Ni vrai téléphone, ni vrai paiement, ni vrai WhatsApp.
- Un audit fait par l'auteur du code ne remplace pas un regard extérieur (7.1).

## 10. Suite

Le propriétaire a donné son **feu vert explicite le 11/12/2026**, puis son accord précis pour la séquence de fusion. Ce qui a été fait est décrit en section 11. Reste à faire : les gestes de la section 8, dont le premier (recoller les trois modèles d'e-mail) est nécessaire pour que les e-mails d'inscription et de mot de passe aient eux aussi les textes corrigés.

## 11. Mise en ligne du 11/12/2026

| Heure (UTC) | Étape | Résultat |
| --- | --- | --- |
| 20 h 32 | Demande 20 (répétition des parcours de compte) fusionnée en « rebase » | Deux commits dans `main`, auteur et committeur à l'adresse anonyme ; Vercel reconstruit le site à l'identique |
| 20 h 33 à 20 h 53 | Demande 21 remise à jour sur le nouveau `main` (conflit de la matrice résolu en gardant les deux lignes), contrôles refaits | Trois contrôles verts sur le dernier commit |
| 20 h 53 | Demande 21 (traductions) fusionnée : **mise en production des textes** | Commit `242acce`, auteur et committeur à l'adresse anonyme |
| 20 h 55 | Textes en ligne et déploiement Vercel | Espagnol (« Encuentre… a usted ») et portugais (« … de si ») servis ; plus aucun « você » en portugais sur l'accueil ; Vercel : déploiement terminé |
| 20 h 55 | Test de fumée de la production (`npm run smoke -- https://www.voiresto.com`) | **14 vérifications sur 14** |
| 20 h 55 | Pages d'accueil et de recherche dans les cinq langues | Toutes répondent 200 |

La décision « on garde » du guide de déploiement ([runbooks/deploiement.md](runbooks/deploiement.md), section 5.4) est remplie : test de fumée vert et déploiement terminé. Aucun retour arrière n'a été nécessaire. La présente demande (le rapport) est une documentation : sa fusion ne change pas le site.
