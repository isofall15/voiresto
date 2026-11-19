# Politique de tarification et de devises

- **Statut :** proposition de la phase 1, à valider avant la phase 9.
- **Date :** 19 novembre 2026.
- **Sources :** cahier des charges, parties 2.3, 6.1 et 6.4 ; CLAUDE.md, section 5 (les prix et montants sont calculés côté serveur).
- **Documents liés :** [database.md](database.md) (tables `currencies`, `plans`, `plan_prices`, `payments`), [security.md](security.md) (menace M3), [architecture.md](architecture.md) (ADR-004).

Ce document fixe la façon de définir, stocker, calculer et afficher les prix. **Aucun taux de change n'est utilisé et aucun prix hors zone CFA n'est proposé** : ils relèvent de votre décision.

## 1. Principes

1. **Le tarif de base est de 3 000 FCFA par restaurant et par mois** (cahier, parties 2.3 et 6.1). Il s'applique à chaque restaurant, même lorsque plusieurs restaurants appartiennent au même compte.
2. **Un prix est une donnée versionnée et validée**, pas une constante du code.
3. **Aucune conversion automatique.** Chaque devise a sa propre grille de prix, décidée par un humain.
4. **Aucun prix, aucun paiement.** Si aucun prix validé n'existe pour la devise d'un restaurant, le paiement est impossible. Ce refus par défaut évite qu'un montant inventé soit facturé.
5. **Le serveur calcule le montant**, jamais le navigateur (CLAUDE.md, section 5).
6. **Les montants sont des entiers** exprimés dans l'unité minimale de la devise, avec leur code de devise.
7. **Toute création, validation ou retrait de prix est auditée** et réservée au superadministrateur.

## 2. Le franc CFA : deux devises distinctes

Le « franc CFA » regroupe deux devises distinctes, de même valeur et non interchangeables :

- le **franc CFA de la zone UEMOA** (code ISO `XOF`), émis par la Banque centrale des États de l'Afrique de l'Ouest ;
- le **franc CFA de la zone CEMAC** (code ISO `XAF`), émis par la Banque des États de l'Afrique centrale.

Les deux sont liées à l'euro par une parité fixe (655,957 francs CFA pour un euro d'après le régime de change en vigueur ; à confirmer auprès des banques centrales avant toute utilisation) et ont la même valeur numérique entre elles. Un restaurant au Gabon paie en `XAF`, un restaurant au Sénégal en `XOF`.

**Hypothèse de lecture :** le tarif de 3 000 FCFA du cahier s'applique à l'identique, soit 3 000 `XOF` dans la zone UEMOA et 3 000 `XAF` dans la zone CEMAC (question ouverte 8 de [architecture.md](architecture.md)). Ces deux prix sont les seuls qui peuvent être marqués « validés » sur la base du cahier, après votre confirmation.

## 3. Devises des pays visés

Les devises ci-dessous découlent des pays listés à la partie 2.1 du cahier. Les nombres de décimales (exposant ISO 4217) sont à recontrôler à l'import depuis la liste officielle ([geography-strategy.md](geography-strategy.md), section 4.2).

| Devise | Libellé | Décimales | Pays concernés | Prix mensuel par restaurant | Statut |
| --- | --- | --- | --- | --- | --- |
| `XOF` | Franc CFA (UEMOA) | 0 | Sénégal, Côte d'Ivoire, Bénin, Togo, Burkina Faso, Mali, Niger, Guinée-Bissau | 3 000 | Défini par le cahier ; à confirmer |
| `XAF` | Franc CFA (CEMAC) | 0 | Cameroun, République centrafricaine, République du Congo, Gabon, Tchad, Guinée équatoriale | 3 000 | Défini par le cahier ; à confirmer |
| `NGN` | Naira | 2 | Nigeria | À définir par vous | **À valider** |
| `GHS` | Cedi | 2 | Ghana | À définir par vous | **À valider** |
| `GNF` | Franc guinéen | 0 | Guinée | À définir par vous | **À valider** |
| `RWF` | Franc rwandais | 0 | Rwanda | À définir par vous | **À valider** |
| `TZS` | Shilling tanzanien | 2 | Tanzanie | À définir par vous | **À valider** |
| `KES` | Shilling kényan | 2 | Kenya | À définir par vous | **À valider** |
| `UGX` | Shilling ougandais | 0 | Ouganda | À définir par vous | **À valider** |
| `ZMW` | Kwacha zambien | 2 | Zambie | À définir par vous | **À valider** |
| `MWK` | Kwacha malawien | 2 | Malawi | À définir par vous | **À valider** |
| `CDF` | Franc congolais | 2 | République démocratique du Congo | À définir par vous | **À valider** |

Au total, vingt-quatre pays et douze devises. Tant qu'un prix n'est pas validé, les restaurants des pays concernés peuvent être enregistrés mais ne peuvent pas payer d'abonnement ; l'interface l'indique par un message clair accompagné d'une icône, et non par une erreur technique.

## 4. Table de tarifs versionnée

La table `plan_prices` ([database.md](database.md), section 5) associe un produit (`plans`, par exemple l'abonnement mensuel de base) à une devise et à un montant. Chaque ligne est une **version** :

| Champ | Rôle |
| --- | --- |
| Plan et devise | Ce qui est facturé et dans quelle monnaie |
| Montant en unité minimale | Entier ; pour `XOF` et `XAF`, 3 000 s'écrit `3000` |
| Début et fin de validité | Période d'application de cette version |
| Statut | `draft` (brouillon), `validated` (utilisable), `retired` (retirée) |
| Validé par et validé le | Preuve de la décision |

Règles :

- Seule une version au statut `validated` et en cours de validité peut être utilisée pour un paiement.
- Une contrainte d'exclusion de la base interdit deux versions validées dont les périodes se chevauchent pour le même plan et la même devise.
- Une version n'est jamais modifiée ni supprimée : on en crée une nouvelle et on clôt l'ancienne. L'historique complet est conservé.
- Seul le superadministrateur (permission `pricing:manage`, réservée) crée et valide un prix.

### Procédure d'ajout ou de changement de prix

```mermaid
flowchart TD
  A["Proposition d'un prix en brouillon"] --> B["Décision du propriétaire du produit"]
  B -- Refusée --> X["Version retirée"]
  B -- Acceptée --> C["Validation par un superadministrateur, avec date de début"]
  C --> D["Ancienne version clôturée à la même date"]
  D --> E["Entrée en vigueur et audit"]
```

## 5. Éléments à prendre en compte pour fixer un prix hors zone CFA

Ils ne sont pas chiffrés ici ; ils servent de grille de décision.

- Prix comparables pour un service numérique local, pouvoir d'achat des restaurateurs visés.
- Coûts d'encaissement par moyen de paiement et par pays (frais du prestataire).
- Stabilité de la monnaie : une devise très volatile impose des révisions plus fréquentes, que la table versionnée permet sans modification du code.
- Montants « ronds » adaptés à l'usage local de la monnaie.
- Obligations fiscales et de facturation par pays (question ouverte 9).

## 6. Représentation et affichage des montants

- **Stockage :** entier dans l'unité minimale. Aucun nombre à virgule flottante, aucun arrondi caché. Pour une devise à deux décimales, le montant est stocké en centièmes (par exemple 1 250,50 est stocké `125050`) ; pour une devise sans décimales, il est stocké tel quel.
- **Conversion vers un prestataire :** chaque prestataire peut attendre l'unité principale ou l'unité minimale ; cette conversion est faite en un seul endroit, dans le module du prestataire, par calcul sur des entiers, avec tests, et comparée au montant attendu à la réception de la confirmation.
- **Affichage :** le formatage (séparateur de milliers, symbole, position) est une opération d'affichage, dépendante de la langue, effectuée par les fonctions d'internationalisation du navigateur et du serveur. Le libellé affiché pour `XOF` et `XAF` est « FCFA », comme dans le cahier. Le séparateur de milliers français est une espace insécable (par exemple « 3 000 FCFA »). Les chiffres affichés en arabe sont latins par proposition (question ouverte 26).
- **Jamais de calcul sur le texte affiché.**

## 7. Calcul du montant côté serveur

1. L'utilisateur demande de payer l'abonnement d'un restaurant ; il n'envoie que l'identifiant du restaurant et le moyen de paiement.
2. Le serveur vérifie l'identité et que le restaurant appartient à l'utilisateur.
3. Il lit le pays du restaurant, donc sa devise.
4. Il cherche la version de prix validée et en cours de validité pour le plan et la devise. S'il n'y en a pas, il refuse.
5. Il crée le paiement avec une copie du montant, de la devise et de la version de prix appliquée, puis la période couverte.
6. À la réception de la notification du prestataire, le serveur compare montant, devise et référence aux valeurs enregistrées ; toute différence bloque l'activation et déclenche une alerte ([security.md](security.md), M3).

## 8. Cycle de facturation (hypothèses à confirmer)

- Un abonnement couvre **un mois** : mois calendaire jusqu'au même quantième du mois suivant (ou, en fin de mois, au dernier jour), ou trente jours. À trancher (question ouverte 6).
- Un renouvellement avant l'expiration prolonge à partir de la fin de la période en cours, pour ne pas faire perdre de jours.
- Un paiement après expiration démarre à la date de confirmation du paiement.
- Le prix appliqué est celui en vigueur à la création du paiement. Un changement de prix s'applique au prochain paiement, sans effet rétroactif sur une période déjà payée (question ouverte 10).
- Le paiement de plusieurs mois à l'avance et les remises ne sont pas prévus par le cahier ; ils ne seront pas ajoutés sans votre décision.
- Les moyens de paiement mobile n'offrent pas toujours le prélèvement récurrent : le renouvellement est donc manuel par défaut, accompagné de notifications avant et après l'expiration.

## 9. Exemples

| Cas | Résultat |
| --- | --- |
| Un restaurateur possède cinq restaurants à Dakar | Cinq abonnements indépendants de 3 000 XOF par mois, soit 15 000 XOF par mois au total, avec cinq dates d'expiration pouvant différer |
| Un restaurateur possède un restaurant à Abidjan et un à Libreville | Un abonnement de 3 000 XOF et un abonnement de 3 000 XAF, payés séparément, chacun dans sa devise |
| Un restaurateur crée un restaurant à Accra, sans prix validé en cedis | Le restaurant est enregistré, le paiement est impossible, un message clair l'indique |
| Le prix en XOF passe un jour à une autre valeur | Une nouvelle version est validée avec une date de début ; les périodes déjà payées ne changent pas |

## 10. Autres produits payants

Les restaurants sponsorisés, la publicité et les services premium (cahier, parties 2.3.B à 2.3.D) réutiliseront les mêmes tables, avec d'autres plans. Leurs prix et leur effet sur le classement sont hors périmètre de ce document (question ouverte 19).

## 11. Questions liées

Voir les questions ouvertes 6, 8, 9, 10, 11, 12 et 26 de [architecture.md](architecture.md), section 7.
