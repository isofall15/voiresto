# Domaine, DNS et HTTPS

- **Statut :** domaine en ligne depuis décembre 2026 ; guide rédigé en phase 30.
- **Date :** 10 décembre 2026.
- **Documents liés :** [deploiement.md](deploiement.md), [email.md](email.md) (SPF, DKIM, DMARC), [../security.md](../security.md) (section 12, en-têtes).

## 1. Ce qui est en place (relevé du 10/12/2026)

Relevé par des requêtes de lecture sur le site en ligne :

| Vérification | Résultat |
| --- | --- |
| `http://www.voiresto.com/fr` | Redirection **308** vers `https://www.voiresto.com/fr` |
| `https://voiresto.com/fr` (sans `www`) | Redirection **308** vers `https://www.voiresto.com/fr` |
| En-tête `Strict-Transport-Security` | `max-age=31536000; includeSubDomains` (un an, sous-domaines compris, **sans préchargement**) |
| Témoins posés par les pages publiques | Aucun |

Le domaine canonique est donc **`www.voiresto.com`**. Le certificat HTTPS est émis et renouvelé **automatiquement** par Vercel : aucune action de renouvellement.

## 2. Enregistrements DNS

Les valeurs exactes sont **affichées par Vercel** (projet, **Settings**, **Domains**, en cliquant sur le domaine) : les recopier de là, car Vercel peut proposer des valeurs propres au projet. À titre d'indication, la forme habituelle est :

| Nom | Type | Valeur | Rôle |
| --- | --- | --- | --- |
| `voiresto.com` (racine) | `A` | adresse indiquée par Vercel (historiquement `76.76.21.21`) | La racine, qui redirige vers `www` |
| `www` | `CNAME` | valeur indiquée par Vercel (historiquement `cname.vercel-dns.com`) | Le site |
| (selon le prestataire d'e-mail) | `TXT` / `CNAME` | indiqués par le prestataire | SPF, DKIM, DMARC : voir [email.md](email.md), section 3 |

Où les saisir : chez le **bureau d'enregistrement** du domaine (celui où `voiresto.com` a été acheté), rubrique « Zone DNS » ou « Enregistrements DNS ». Un enregistrement modifié met de quelques minutes à quelques heures à se propager.

Vérifier depuis l'ordinateur :

```powershell
Resolve-DnsName www.voiresto.com -Type CNAME
Resolve-DnsName voiresto.com -Type A
Resolve-DnsName voiresto.com -Type TXT
```

## 3. Sous-domaines

| Sous-domaine | Usage | État |
| --- | --- | --- |
| `www` | Le site de production | En place |
| `preprod` (proposé) | La préproduction : adresse stable pour les essais | **Proposé, non créé** |
| (autres) | Aucun sous-domaine applicatif prévu | |

Pour créer `preprod` : (1) chez le bureau d'enregistrement, ajouter un `CNAME` `preprod` vers la valeur donnée par Vercel ; (2) dans Vercel, **Settings**, **Domains**, **Add**, saisir `preprod.voiresto.com`, choisir « Connect to a Git branch » (une branche dédiée, par exemple `preprod`) ; (3) dans les variables de Vercel, mettre `NEXT_PUBLIC_SITE_URL=https://preprod.voiresto.com` en portée « Preview » ; (4) dans la console Supabase de **préproduction**, mettre la même adresse en « Site URL » ([deploiement.md](deploiement.md), section 6.3).

**Attention à `includeSubDomains`.** L'en-tête HSTS impose HTTPS à **tous** les sous-domaines de `voiresto.com`, y compris ceux qu'un prestataire créerait (suivi d'e-mail, page d'état). Aucun sous-domaine ne doit être servi en HTTP seul.

## 4. HTTPS obligatoire : ce qui le garantit

| Couche | Garantie | Contrôle |
| --- | --- | --- |
| Plateforme (Vercel) | HTTP redirigé vers HTTPS (308), certificat automatique | `npm run smoke` : « HTTPS forcé » |
| Application | `Strict-Transport-Security` sur **toutes** les réponses | `src/lib/security/__tests__/headers.test.ts`, `tests/security/deployment-config.test.ts`, test de fumée |
| Démarrage | `NEXT_PUBLIC_SITE_URL` et `NEXT_PUBLIC_SUPABASE_URL` **refusées en HTTP** hors poste local | `src/lib/env/__tests__/schema.test.ts` |
| Témoins | Attribut `Secure` hors poste local (HTTP seulement en local) | `src/lib/supabase/__tests__/clients.test.ts`, test de fumée |
| Supabase Auth | « Site URL » et « Redirect URLs » limitées à `https://www.voiresto.com` | Réglage de console ([deploiement.md](deploiement.md), section 6.3) |

## 5. HSTS : durée et préchargement

**Aujourd'hui :** un an (`max-age=31536000`) avec les sous-domaines. C'est la durée « longue » recommandée ; elle est posée depuis le début.

**Préchargement : non, tant que le propriétaire ne l'a pas demandé par écrit.** Le préchargement inscrit le domaine dans la liste intégrée aux navigateurs : les visiteurs sont alors forcés en HTTPS **dès la première visite**, sans jamais passer par une redirection. En contrepartie, c'est **très difficile à défaire** (le retrait de la liste prend des mois et dépend de la mise à jour des navigateurs) : si un jour un sous-domaine devait être servi sans HTTPS, il deviendrait inaccessible. Le test `tests/security/deployment-config.test.ts` échoue si le mot `preload` apparaît dans un en-tête : on ne l'active pas par inadvertance.

Conditions avant de le demander : au moins quelques semaines de fonctionnement sans incident HTTPS sur le domaine **et tous ses sous-domaines** ; aucune intention de servir un sous-domaine en HTTP ; accord écrit du propriétaire. Procédure à ce moment-là : ajouter `; preload` à la valeur dans `src/lib/security/headers.ts`, **mettre à jour les deux tests** qui fixent la valeur (avec justification écrite), déployer, vérifier avec le test de fumée, puis soumettre le domaine sur le site officiel de la liste de préchargement (`hstspreload.org`), qui contrôle les conditions.

## 6. Liste blanche des domaines

| Où | Valeur autorisée |
| --- | --- |
| `NEXT_PUBLIC_SITE_URL` (Vercel, Production) | `https://www.voiresto.com` |
| Supabase Auth, « Site URL » | `https://www.voiresto.com` |
| Supabase Auth, « Redirect URLs » | `https://www.voiresto.com` seulement : pas de joker, pas de `localhost` |
| Retour après connexion (`returnTo`) | Chemin interne du site seulement, jamais une adresse externe (validé côté serveur) |
| Politique de contenu (CSP) | Le site lui-même et le projet Supabase de l'environnement (`connect-src`, `img-src`) |

## 7. Si le site ne répond plus après un changement de DNS

1. Vérifier les enregistrements (section 2) : l'ancienne valeur est-elle encore en cache ? (patienter, ou interroger un autre serveur : `Resolve-DnsName www.voiresto.com -Server 1.1.1.1`).
2. Dans Vercel, **Settings**, **Domains** : le domaine doit être « Valid Configuration ».
3. Relancer `npm run smoke -- https://www.voiresto.com`.
4. Si le certificat est signalé invalide : ne **rien** contourner (pas de désactivation de HSTS) ; attendre l'émission automatique ou contacter l'assistance de Vercel.
