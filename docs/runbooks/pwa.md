# Application installable (PWA) et mode hors connexion

Phase 25 (04/12/2026). Code : `src/features/offline/`, `src/app/sw.ts`, `scripts/pwa/build-sw.mjs`, `src/app/[locale]/manifest.webmanifest/`, `src/app/[locale]/offline/`.

## 1. Choix : la bibliothèque Serwist, avec notre propre étape de construction

Next.js 16.4.6 construit avec Turbopack. Trois intégrations de Serwist existent (documentation consultée à la phase 25) :

| Option | Pourquoi elle n'est pas retenue |
| --- | --- |
| `@serwist/next` | Greffon **webpack** : il obligerait tout le projet à construire avec webpack. |
| `@serwist/turbopack` | Demande `@swc/core` (dont le script d'installation est refusé ici) et une route qui sert le service worker. |
| `@serwist/cli` (mode « configurator ») | Garde dès l'installation toutes les pages pré-rendues : trop lourd pour des réseaux faibles, et il faudrait l'encadrer de près. |

**Retenu :** le paquet `serwist` (stratégies de cache, exécution dans le service worker) assemblé par `esbuild` dans un script court, `scripts/pwa/build-sw.mjs`, lancé après `next build`. La liste des fichiers gardés à l'installation est écrite par ce script, fichier par fichier.

## 2. Construction

```bash
npm run build   # next build && node scripts/pwa/build-sw.mjs
```

- Sortie : `public/sw.js`, **non versionné** (`.gitignore`, ignoré par ESLint). Vercel l'obtient en lançant `npm run build`.
- La variable `NEXT_PUBLIC_SUPABASE_URL` est lue à la construction (origine des photos).
- Une langue désactivée dans l'administration au moment de la construction n'a pas de page hors connexion gardée : ses adresses utilisent la page française, comme en ligne. La réactivation est prise en compte au déploiement suivant.
- `/sw.js` est servi sans cache (`next.config.ts`) : une nouvelle version est vue dès la visite suivante.
- Le service worker n'est enregistré qu'en production (`npm run build` puis `npm run start`), jamais avec `npm run dev`.
- **Chez Vercel, « next build » range les pages préparées ailleurs.** Vercel construit avec un adaptateur de Next (variable `NEXT_ADAPTER_PATH`) : les pages sont alors sous `.next/server/route-cache/APP_PAGE/<empreinte>/$/` et non sous `.next/server/app/`. Le script cherche aux deux endroits (`scripts/pwa/lib/pages.mjs`, `prerenderedBase`). Le premier déploiement de la phase 25 a échoué pour cette raison (« Page hors connexion non pré-rendue »), alors que le poste et GitHub réussissaient.
- **Reproduire cette construction sur le poste**, après toute montée de version de Next ou tout changement de ce script : créer un fichier `.mjs` contenant `export default { name: 'essai' };`, puis lancer `npm run build` avec `NEXT_ADAPTER_PATH` égal à son chemin complet.
- Après un déploiement, vérifier `https://www.voiresto.com/sw.js` et `/fr/manifest.webmanifest`.

## 3. Ce qui est gardé, et comment

Principe : **liste blanche** (`services/cache-rules.ts`). Tout ce qui n'y figure pas va au réseau sans rien conserver.

| Contenu | Stratégie | Limites |
| --- | --- | --- |
| Page hors connexion des cinq langues, ses scripts, styles, polices, icône | Gardés à l'installation | Voir la section 6 |
| Fiche et menus d'un restaurant déjà consulté | Réseau d'abord ; copie après 4 secondes sans réponse ou hors connexion | 40 pages, 30 jours |
| Autres pages (accueil, recherche, connexion, espaces privés) | Réseau seul ; page hors connexion en repli | Rien n'est gardé |
| Fichiers de l'application (`/_next/static/`) | Copie servie aussitôt, rafraîchie en arrière-plan | 150 entrées |
| Images (optimiseur, icônes, photos du stockage) | Copie d'abord | 60 images, 7 jours après la dernière utilisation |

**Jamais gardé :** routes `/api/` (paiements, webhooks, tâches, recherche), authentification, tableau de bord, administration, photos affichées par ces pages, toute réponse « no-store » ou « private », toute réponse en échec.

**Première visite et navigation interne.** Une page chargée avant le service worker (lien partagé) ou atteinte par navigation interne ne passe pas par lui : la page de restaurant lui demande de la garder, avec ses photos déjà affichées (message `CACHE_PAGE`). Une copie de moins d'une minute n'est pas retéléchargée.

**Sur l'appareil** (IndexedDB `voiresto-offline`) : les 20 derniers restaurants consultés (nom, lieu, date, adresses des pages). Aucune donnée personnelle. Ils sont listés sur la page hors connexion.

**Déconnexion :** les pages et les photos gardées et la liste des consultations sont effacées (les fichiers de l'application restent).

## 4. Hors connexion

- Bandeau « Pas de connexion Internet » sur toutes les pages.
- Copie enregistrée : mention « Données enregistrées » et date de la copie.
- Connexion, inscription, tableau de bord et administration : **tous les champs et boutons sont désactivés** avec un message ; la saisie reste. Rien n'est mis en file d'attente : le serveur confirme toujours, au retour du réseau.

## 5. Installation et mises à jour

- Invitation « Installer Voiresto sur ce téléphone » quand le navigateur le permet (`beforeinstallprompt`) ; « Plus tard » : pas avant 30 jours. Sur iPhone, Safari n'émet pas cet événement : l'ajout se fait par « Partager », puis « Sur l'écran d'accueil ».
- Nouvelle version : elle **attend**. Un bandeau propose « Mettre à jour » ; rien n'est rechargé sans ce geste.

## 6. Poids à la première visite

Mesure du 04/12/2026 (construction locale, tailles compressées), refaite à chaque construction (le script l'affiche) :

| Élément | Poids |
| --- | --- |
| `sw.js` | 12,9 Ko (40,1 Ko décompressé) |
| Fichiers gardés à l'installation (23) | 229,5 Ko |

Ces fichiers sont pour l'essentiel ceux que les pages du site chargent de toute façon. Plafonds contrôlés par `tests/security/build-output.test.ts` : 20 Ko pour le service worker, 320 Ko à l'installation.

## 7. Tests

| Tests | Ce qu'ils éprouvent |
| --- | --- |
| `src/features/offline/__tests__/` | Pages et langues gardées à la construction, règles de cache, liste des consultations, plafond, purge, couleurs et icônes du manifeste, composants |
| `src/features/auth/__tests__/SignOutPurge.test.tsx` | Purge à la déconnexion |
| `tests/security/build-output.test.ts` | Contenu et poids de `public/sw.js` |
| `tests/e2e/pwa.spec.ts` (groupe « pwa ») | Installabilité, hors connexion, copies, espaces privés jamais gardés, purge, mise à jour |

Les autres parcours **bloquent** les service workers (`playwright.config.ts`). Pour lancer le groupe seul : `npx playwright test --project=pwa --no-deps`. Il utilise le **Google Chrome installé** (présent sur les machines de GitHub) pour le contrôle d'installabilité, et réécrit `public/sw.js` le temps de l'essai de mise à jour avant de le remettre.

## 8. Écarts avec le prompt

| Prompt | Réalisé | Raison |
| --- | --- | --- |
| Audit « PWA » automatisé de Lighthouse avec un seuil | Contrôle d'installabilité de Chrome (aucune erreur admise), lecture du manifeste par le navigateur et parcours hors connexion | La catégorie « PWA » a été **supprimée** de Lighthouse (version 12, 2024) : il n'y a plus de note à seuiller. Le navigateur sans interface de Playwright ne calcule pas l'installabilité (constaté : aucune erreur même sans manifeste), d'où l'usage de Chrome, avec un témoin négatif. |
| `src/app/manifest.ts` | Une route `/{langue}/manifest.webmanifest` par langue | Le prompt demande aussi un texte traduit et la langue : un seul fichier à la racine ne le permet pas. |
| Nom « Nearesto » | « Voiresto » | Nom du produit depuis le 03/12/2026 (CLAUDE.md, section 1). |

## 9. En cas de problème

- **Une ancienne version reste affichée :** appuyer sur « Mettre à jour », ou fermer tous les onglets du site puis le rouvrir.
- **Retirer le service worker de tous les appareils** (en cas de défaut grave) : publier à `/sw.js` un service worker qui efface ses caches et appelle `self.registration.unregister()`. Ne pas simplement supprimer le fichier : les appareils déjà installés peuvent garder l'ancien.
