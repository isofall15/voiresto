CAHIER DES CHARGES FONCTIONNEL ET TECHNIQUE
PROJET NEARESTO — PLATEFORME SaaS DE RÉFÉRENCEMENT ET DE VISIBILITÉ DES RESTAURANTS EN AFRIQUE
Version : 1.0
Nature du projet : Application Web SaaS / Marketplace géolocalisée
Nom du projet : Nearesto
Public cible : Restaurants, fast-foods, gargotes et établissements de restauration en Afrique.
Zone de lancement : Afrique subsaharienne, avec une architecture conçue pour une extension à l'ensemble du continent africain.
________________________________________
PARTIE 1 — PRÉSENTATION GÉNÉRALE DU PROJET
1.1. Contexte et problématique
En Afrique, de nombreux établissements de restauration, qu'ils soient petits, moyens ou grands, rencontrent des difficultés pour assurer leur visibilité auprès des consommateurs, particulièrement dans leur environnement géographique immédiat.
Beaucoup de restaurants dépendent essentiellement du bouche-à-oreille, de leurs contacts WhatsApp ou de leur présence sur les réseaux sociaux comme Facebook, Instagram et TikTok.
Cette situation pose plusieurs problèmes :
•   Les nouveaux visiteurs et les touristes ont des difficultés à identifier les restaurants situés à proximité.
•   Les établissements peu présents sur Internet restent difficilement accessibles aux nouveaux clients.
•   Les informations relatives aux restaurants, à leurs menus, à leurs horaires et à leurs contacts sont dispersées sur différentes plateformes.
•   Il n'existe pas toujours de plateforme centralisée permettant de rechercher rapidement les restaurants les plus proches.
Cette absence de visibilité numérique constitue un frein au développement commercial de nombreux établissements.
1.2. Solution proposée
Nearesto est une plateforme SaaS panafricaine destinée à faciliter la découverte, la visibilité et la promotion des établissements de restauration.
Elle permettra à chaque restaurateur de créer un compte professionnel, d'enregistrer un ou plusieurs restaurants, de renseigner leurs informations, de publier leurs menus et de gérer leur visibilité depuis un espace personnel.
De leur côté, les visiteurs pourront rechercher et découvrir les restaurants situés autour de leur position géographique, consulter leurs informations, découvrir leurs menus et les contacter directement par WhatsApp ou téléphone.
Le classement des établissements reposera principalement sur leur proximité géographique avec le visiteur.
Nearesto devra être une application :
•   Simple à utiliser, même pour les personnes peu familiarisées avec les outils numériques.
•   Rapide et légère, particulièrement sur les smartphones.
•   Adaptée aux connexions Internet instables ou de faible débit.
•   Multilingue.
•   Sécurisée et évolutive.
•   Accessible depuis un navigateur sans obligation d'installer une application mobile.
1.3. Vision et objectifs
L'ambition de Nearesto est de devenir une plateforme de référence pour la découverte des restaurants en Afrique.
Les objectifs principaux sont :
1.  Référencer des millions de restaurants à travers le continent.
2.  Faciliter la découverte des restaurants les plus proches des visiteurs.
3.  Offrir aux restaurateurs un outil simple de gestion de leur présence numérique.
4.  Permettre la consultation des menus et des horaires de service.
5.  Faciliter la mise en relation entre les restaurateurs et les consommateurs.
6.  Générer des revenus récurrents grâce aux abonnements et aux services complémentaires.
7.  Construire une infrastructure technique capable de supporter plusieurs millions de visiteurs et de transactions.
Important : l'objectif de millions d'utilisateurs constitue une ambition de croissance. L'architecture devra permettre une montée en charge progressive, accompagnée d'une optimisation des ressources et des infrastructures.
________________________________________
PARTIE 2 — MARCHÉ CIBLE ET MODÈLE ÉCONOMIQUE
2.1. Pays concernés
L'architecture devra être conçue dès le départ pour prendre en charge les pays africains, sans nécessiter une refonte technique lors de l'ouverture de nouveaux marchés.
Les premiers territoires prioritaires sont :
Zone UEMOA :
•   Sénégal
•   Côte d'Ivoire
•   Bénin
•   Togo
•   Burkina Faso
•   Mali
•   Niger
•   Guinée-Bissau
Zone CEMAC :
•   Cameroun
•   République centrafricaine
•   République du Congo
•   Gabon
•   Tchad
•   Guinée équatoriale
Autres marchés d'Afrique subsaharienne :
•   Nigeria
•   Ghana
•   Guinée
•   Rwanda
•   Tanzanie
•   Kenya
•   Ouganda
•   Zambie
•   Malawi
•   République démocratique du Congo (RDC)
La structure des pays, leurs subdivisions administratives, leurs indicatifs téléphoniques et leurs moyens de paiement devront être gérés dans une base de données centralisée et extensible.
2.2. Clientèle cible
Les clients professionnels de Nearesto seront principalement :
•   Les restaurants traditionnels.
•   Les fast-foods.
•   Les gargotes.
•   Les restaurants gastronomiques.
•   Les établissements de restauration rapide.
•   Les restaurants d'hôtels.
•   Les petits établissements indépendants.
•   Les chaînes de restaurants.
Les visiteurs et consommateurs constitueront les utilisateurs finaux de la plateforme.
2.3. Sources de revenus
Le modèle économique reposera sur plusieurs sources :
A. Abonnement mensuel
Chaque restaurant enregistré et identifié sur la plateforme devra souscrire à un abonnement mensuel de base fixé à 3 000 FCFA.
L'abonnement sera facturé individuellement pour chaque restaurant, même lorsque plusieurs établissements appartiennent au même compte professionnel.
B. Restaurants sponsorisés
Possibilité pour les restaurateurs de payer pour améliorer temporairement leur visibilité dans les résultats de recherche.
C. Publicité
Intégration future d'espaces publicitaires destinés aux entreprises et partenaires commerciaux.
D. Services premium
Proposition de fonctionnalités complémentaires payantes : statistiques avancées, visibilité renforcée, outils promotionnels et autres services à définir.
________________________________________
PARTIE 3 — ARCHITECTURE FONCTIONNELLE ET UTILISATEURS
3.1. Les différents profils d'utilisateurs
La plateforme devra distinguer trois catégories principales d'utilisateurs.
A. Visiteur
Le visiteur pourra utiliser la plateforme sans obligatoirement créer un compte.
Ses fonctionnalités seront :
•   Consulter la page d'accueil.
•   Autoriser ou refuser la géolocalisation.
•   Découvrir les restaurants les plus proches.
•   Rechercher un restaurant.
•   Consulter les informations d'un établissement.
•   Consulter ses menus et horaires.
•   Contacter le restaurant par WhatsApp ou téléphone.
•   Changer la langue de l'interface.
B. Restaurateur
Le restaurateur disposera d'un espace personnel sécurisé lui permettant de :
•   Créer et gérer son compte.
•   Ajouter un ou plusieurs restaurants.
•   Modifier les informations de ses établissements.
•   Ajouter des photos.
•   Gérer les coordonnées géographiques.
•   Créer et modifier les menus.
•   Définir les horaires de service.
•   Consulter le statut de ses abonnements.
•   Payer et renouveler ses abonnements.
•   Consulter les informations essentielles relatives à ses établissements.
Un restaurateur ne devra jamais pouvoir accéder aux données privées d'un autre restaurateur.
C. Administrateur
L'administrateur disposera d'un tableau de bord centralisé permettant de gérer l'ensemble de la plateforme.
Il pourra notamment :
•   Consulter tous les comptes utilisateurs.
•   Consulter tous les restaurants enregistrés.
•   Rechercher et filtrer les établissements par pays, région, département, commune, statut et date d'inscription.
•   Activer, suspendre ou désactiver un restaurant.
•   Vérifier et modérer les informations publiées.
•   Contrôler les abonnements et les paiements.
•   Consulter les transactions.
•   Gérer les utilisateurs et leurs autorisations.
•   Gérer les langues et les paramètres généraux.
•   Consulter les statistiques globales de la plateforme.
•   Gérer les annonces sponsorisées et les espaces publicitaires.
Les opérations administratives devront être réservées aux utilisateurs disposant explicitement des permissions nécessaires.
________________________________________
PARTIE 4 — FONCTIONNALITÉS DÉTAILLÉES
4.1. Authentification et gestion des comptes
La création d'un compte restaurateur devra comporter les champs suivants :
•   Nom complet : obligatoire.
•   Adresse e-mail : obligatoire.
•   Numéro de téléphone : facultatif ou obligatoire selon la politique retenue pour le marché concerné.
•   Mot de passe : obligatoire.
•   Confirmation du mot de passe : obligatoire.
L'authentification principale reposera sur l'adresse e-mail et le mot de passe.
Vérification de l'adresse e-mail
Après inscription, un code de vérification à six chiffres devra être envoyé par e-mail.
L'utilisateur devra saisir ce code pour confirmer son adresse et activer son accès selon le processus de vérification de Supabase Auth.
Prévoir :
•   Expiration du code.
•   Limitation des demandes de renvoi.
•   Protection contre les tentatives répétées.
•   Vérification effective côté serveur.
•   Messages d'erreur explicites.
Mot de passe oublié
Un système sécurisé de récupération du mot de passe devra être intégré.
Exigences :
•   Vérification de l'adresse e-mail.
•   Envoi d'un lien ou code sécurisé.
•   Limitation à cinq tentatives sur une fenêtre de temps définie, avec contrôle complémentaire par adresse IP.
•   Protection contre les abus et les demandes automatisées.
•   Réinitialisation sécurisée du mot de passe.
4.2. Gestion des restaurants
Chaque restaurateur pourra enregistrer autant de restaurants qu'il le souhaite.
Chaque restaurant devra disposer de sa propre fiche, de son abonnement, de ses menus et de son statut de publication.
Informations obligatoires et facultatives
Champ   Exigence
Nom du restaurant   Obligatoire
Photos du restaurant    Facultatif
Description Facultatif
Indicatif téléphonique du pays  Obligatoire
Numéro de téléphone / WhatsApp  Obligatoire
Pays    Obligatoire
Région  Obligatoire
Département Obligatoire
Arrondissement  Obligatoire
Commune Obligatoire
Ville ou village    Obligatoire
Quartier    Obligatoire
Longitude GPS   Obligatoire
Latitude GPS    Obligatoire
Gestion des subdivisions administratives
La sélection géographique devra respecter strictement les dépendances suivantes :
Pays → Région → Département → Arrondissement → Commune → Ville/Village.
Chaque sélection devra automatiquement filtrer les options du niveau inférieur.
Exemple :
1.  L'utilisateur sélectionne le Sénégal.
2.  La liste des régions du Sénégal apparaît.
3.  Après sélection d'une région, seuls ses départements sont proposés.
4.  Après sélection d'un département, seuls ses arrondissements sont affichés.
5.  Le même fonctionnement s'applique aux communes et aux villes ou villages.
Les données géographiques devront être centralisées dans des tables dédiées à la géographie africaine.
Il faudra prévoir une stratégie de collecte, de normalisation et de mise à jour des données administratives officielles de chaque pays.
Les pays dont le découpage administratif ne correspond pas exactement à cette hiérarchie devront disposer d'un mécanisme de correspondance adapté, sans imposer artificiellement des subdivisions inexistantes.
Une saisie contrôlée complémentaire pourra être proposée lorsque les données d'une localité ne sont pas encore disponibles.
4.3. Gestion des coordonnées GPS
Chaque restaurant devra obligatoirement disposer de coordonnées GPS :
•   Latitude.
•   Longitude.
L'interface devra proposer une méthode simple de récupération de la position géographique :
•   Géolocalisation automatique du navigateur.
•   Saisie ou correction manuelle des coordonnées.
•   Possibilité de réutiliser la position actuelle du téléphone.
Les coordonnées devront être validées côté serveur avant leur enregistrement.
La géolocalisation du restaurant ne devra pas être confondue avec celle du visiteur.
4.4. Gestion des menus
Chaque restaurant pourra créer et gérer ses menus selon quatre catégories de services :
1.  Petit déjeuner.
2.  Déjeuner.
3.  Goûter.
4.  Dîner.
Chaque catégorie devra posséder :
•   Une heure de début de service.
•   Une heure de fin de service.
•   Une liste de menus correspondants.
Chaque catégorie pourra contenir un maximum de 15 menus différents par restaurant.
Le nombre maximal sera donc de 60 menus par restaurant.
Informations nécessaires à la création d'un menu
Chaque menu devra comporter :
•   Nom du menu : obligatoire.
•   Description : facultatif.
•   Photo du menu : une image.
•   Catégorie : obligatoire.
•   Statut de publication : actif ou inactif.
La description devra être automatiquement présentée dans une mise en forme élégante et lisible, sans obliger le restaurateur à maîtriser le HTML ou le CSS.
L'affichage devra être responsive et optimisé pour les écrans mobiles.
Les horaires de service devront être clairement visibles sur la page publique du restaurant.
Prévoir également la possibilité de désactiver temporairement une catégorie de menu ou un menu individuel sans le supprimer.
________________________________________
PARTIE 5 — EXPÉRIENCE VISITEUR ET GÉOLOCALISATION
5.1. Principe général
La géolocalisation constitue l'une des fonctionnalités fondamentales de Nearesto.
La plateforme devra afficher en priorité les restaurants géographiquement les plus proches du visiteur au moment de sa recherche.
Plus un établissement est proche du visiteur, plus il devra apparaître haut dans les résultats, sous réserve des règles de disponibilité et d'éligibilité.
5.2. Fonctionnement de la géolocalisation
Utiliser l'API HTML5 Geolocation du navigateur pour obtenir les coordonnées du visiteur, uniquement après autorisation.
La solution devra être légère et adaptée aux smartphones.
Aucune carte interactive ne sera nécessaire pour le fonctionnement initial de la recherche.
Les calculs de proximité devront être réalisés directement à partir des coordonnées GPS enregistrées dans Supabase/PostgreSQL avec l'extension PostGIS.
L'algorithme devra :
1.  Récupérer la latitude et la longitude du visiteur.
2.  Interroger la base de données.
3.  Calculer la distance entre le visiteur et les restaurants éligibles.
4.  Trier les établissements par distance croissante.
5.  Retourner uniquement les dix premiers résultats.
La recherche devra exploiter les index géographiques PostGIS pour éviter de parcourir inutilement l'ensemble des restaurants.
Gestion des autorisations et des situations particulières
Si le visiteur refuse la géolocalisation ou si son navigateur ne la prend pas en charge, la plateforme devra proposer une recherche manuelle par pays, région, ville ou quartier.
Une localisation approximative par IP pourra être envisagée en solution secondaire, sans la considérer comme suffisamment précise pour déterminer la proximité exacte.
5.3. Présentation des résultats
Chaque restaurant affiché dans les résultats devra présenter les informations suivantes :
•   Nom du restaurant.
•   Photo principale.
•   Distance entre le restaurant et le visiteur, lorsque celle-ci est disponible.
•   Numéro WhatsApp cliquable.
•   Bouton « Voir le menu ».
Le bouton WhatsApp devra ouvrir directement une conversation avec le numéro du restaurant.
Le bouton « Voir le menu » devra rediriger vers la page publique du restaurant concerné.
Les établissements inactifs, suspendus ou dont l'abonnement est expiré ne devront pas apparaître dans les résultats publics.
5.4. Recherche et filtres
La plateforme devra proposer un système de recherche simple et rapide.
Les visiteurs pourront rechercher des établissements selon :
•   Le nom du restaurant.
•   Le pays.
•   La région.
•   La ville ou le village.
•   Le quartier.
•   La proximité géographique.
Des filtres complémentaires pourront être ajoutés progressivement.
5.5. Optimisation des résultats
La recherche devra appliquer les règles suivantes :
•   Priorité aux restaurants actifs et dont l'abonnement est valide.
•   Classement géographique croissant.
•   Retour de dix établissements maximum par chargement initial.
•   Pagination ou chargement progressif pour les résultats supplémentaires.
•   Exclusion des informations inutiles dans les réponses API.
•   Mise en cache des données publiques lorsque cela est pertinent.
________________________________________
PARTIE 6 — ABONNEMENTS ET PAIEMENTS
6.1. Principe de facturation
Chaque restaurant devra disposer d'un abonnement individuel.
Tarif de base : 3 000 FCFA par mois et par restaurant.
Un restaurateur possédant cinq restaurants devra donc souscrire cinq abonnements indépendants.
6.2. Cycle de vie d'un abonnement
Chaque abonnement devra disposer des informations suivantes :
•   Restaurant concerné.
•   Montant.
•   Devise.
•   Date de début.
•   Date d'expiration.
•   Date du dernier paiement.
•   Statut de paiement.
•   Statut de l'abonnement.
•   Référence de transaction.
Les statuts possibles seront notamment :
•   En attente.
•   Actif.
•   Expiré.
•   Suspendu.
•   Annulé.
•   Échec de paiement.
6.3. Gestion automatique des expirations
À la date d'expiration, si aucun renouvellement valide n'a été effectué :
1.  Le système détecte l'expiration.
2.  Le restaurant passe automatiquement au statut inactif.
3.  Il devient invisible dans les résultats publics.
4.  Son propriétaire conserve l'accès à son espace de gestion.
5.  Il peut renouveler son abonnement à tout moment.
6.  Après confirmation du paiement, le restaurant redevient visible.
Prévoir des notifications avant expiration et après expiration.
La désactivation devra être exécutée côté serveur, à partir de données fiables, et non simplement en fonction d'une valeur envoyée par le navigateur.
6.4. Intégration du système de paiement
Intégrer SaaSPay comme solution principale de paiement, sous réserve de vérifier la disponibilité effective de ses API, de sa documentation et de sa couverture géographique.
Les moyens de paiement visés sont :
•   Wave.
•   Orange Money.
•   MTN Mobile Money.
•   Autres solutions Mobile Money disponibles dans les pays concernés.
•   Cartes bancaires.
L'intégration devra être conçue de manière modulaire afin de permettre l'ajout ultérieur d'autres prestataires.
Les paiements devront être confirmés exclusivement à partir de notifications serveur sécurisées (webhooks), après vérification de leur authenticité.
Prévoir :
•   Protection contre les paiements dupliqués.
•   Vérification des références de transaction.
•   Journalisation des opérations.
•   Gestion des paiements échoués.
•   Gestion des remboursements si le prestataire le permet.
•   Historique complet des transactions.
Les montants devront être gérés avec une prise en charge des devises locales des différents pays, notamment le XOF, le XAF et les autres monnaies concernées.
Le tarif de 3 000 FCFA devra être associé à une politique de conversion et de tarification clairement définie pour les marchés qui n'utilisent pas le franc CFA.
________________________________________
PARTIE 7 — INTERFACE UTILISATEUR ET PAGES DE LA PLATEFORME
L'interface devra être moderne, professionnelle, minimaliste et particulièrement optimisée pour les smartphones.
Elle devra respecter intégralement la charte graphique officielle fournie en référence, notamment les couleurs extraites de l'image transmise.
Les composants devront être réutilisables et cohérents sur l'ensemble de l'application.
7.1. Pages publiques
A. Page d'accueil
Elle devra comporter :
•   Logo Nearesto.
•   Barre de navigation.
•   Sélecteur de langue.
•   Présentation concise du service.
•   Barre de recherche.
•   Bouton de géolocalisation.
•   Liste des restaurants proches.
•   Accès à l'espace professionnel.
B. Page de recherche
Elle affichera les résultats correspondant à la position ou aux critères de recherche du visiteur.
C. Page publique d'un restaurant
Chaque restaurant devra disposer d'une page publique unique contenant :
•   Nom.
•   Photos.
•   Description.
•   Localisation.
•   Coordonnées de contact.
•   Bouton WhatsApp.
•   Horaires de service.
•   Menus organisés par catégorie.
D. Page des menus
Elle présentera les quatre catégories de menus avec leurs horaires respectifs et leurs différents plats.
7.2. Espace restaurateur
Prévoir un tableau de bord permettant de :
•   Consulter les restaurants enregistrés.
•   Ajouter un restaurant.
•   Modifier les informations.
•   Gérer les photos.
•   Gérer les menus.
•   Consulter les abonnements.
•   Effectuer les paiements.
•   Consulter l'historique des transactions.
7.3. Espace administrateur
Prévoir un tableau de bord centralisé avec :
•   Statistiques générales.
•   Gestion des utilisateurs.
•   Gestion des restaurants.
•   Gestion géographique.
•   Gestion des menus.
•   Gestion des abonnements.
•   Gestion des paiements.
•   Gestion des publicités.
•   Gestion des langues.
•   Gestion des paramètres de la plateforme.
________________________________________
PARTIE 8 — MULTILINGUISME
Nearesto devra être disponible dès sa conception dans cinq langues :
1.  Français.
2.  Anglais.
3.  Espagnol.
4.  Portugais.
5.  Arabe.
La gestion multilingue devra être native dans l'architecture Next.js.
Exemples de routes :
•   /fr
•   /en
•   /es
•   /pt
•   /ar
La langue arabe devra bénéficier d'une prise en charge complète de l'affichage de droite à gauche (RTL).
Tous les textes de l'interface devront être centralisés dans des fichiers de traduction.
Aucun texte d'interface ne devra être dispersé directement dans les composants lorsque celui-ci doit être traduit.
Les informations rédigées par les restaurateurs pourront initialement être publiées dans une langue principale, avec possibilité d'ajouter ultérieurement des traductions.
Le référencement SEO devra être adapté aux différentes langues avec des métadonnées, des URLs localisées et des balises hreflang.
________________________________________
PARTIE 9 — ARCHITECTURE TECHNIQUE ET TECHNOLOGIES
Le développement devra reposer sur une architecture moderne, maintenable, sécurisée et évolutive.
Les technologies suivantes sont recommandées.
9.1. Frontend et framework
Next.js avec App Router, React et TypeScript.
Rôles :
•   Construction de l'interface utilisateur.
•   Gestion du routage.
•   Gestion multilingue.
•   Optimisation des performances.
•   Référencement SEO.
•   Gestion des composants.
•   Communication avec les API.
Utiliser les Server Components par défaut et réserver les Client Components aux fonctionnalités qui nécessitent une interaction dans le navigateur.
9.2. Styling et interface
Tailwind CSS.
L'ensemble des composants devra respecter la charte graphique officielle.
Prévoir :
•   Design responsive.
•   Composants réutilisables.
•   Espacements cohérents.
•   Typographie lisible.
•   Boutons et formulaires accessibles.
•   Images optimisées.
•   Navigation adaptée aux smartphones.
9.3. Backend et base de données
Supabase avec PostgreSQL.
Les services utilisés seront :
•   PostgreSQL : stockage des données.
•   Supabase Auth : authentification.
•   Supabase Storage : stockage des images.
•   Supabase Realtime : fonctionnalités nécessitant des mises à jour en temps réel.
•   Supabase Edge Functions : traitements serveur adaptés.
•   Row Level Security : protection des données.
•   PostGIS : recherche géographique.
Les données devront être organisées selon une architecture relationnelle cohérente.
Tables principales envisagées
•   profiles
•   user_roles
•   countries
•   administrative_regions
•   restaurants
•   restaurant_photos
•   restaurant_menus
•   menu_categories
•   subscriptions
•   payments
•   payment_transactions
•   advertisements
•   sponsored_restaurants
•   notifications
•   audit_logs
Cette liste constitue une base de conception. Le schéma définitif devra être normalisé, documenté et adapté aux relations réelles du projet.
9.4. Géolocalisation
HTML5 Geolocation + PostgreSQL/PostGIS.
Le navigateur récupérera les coordonnées du visiteur après autorisation.
PostGIS effectuera les calculs de distance et les recherches géographiques.
Aucune carte interactive ne sera imposée au chargement initial.
9.5. Paiements
SaaSPay, avec intégration serveur et webhooks sécurisés.
L'architecture devra permettre d'ajouter d'autres prestataires de paiement sans modifier profondément le fonctionnement des abonnements.
9.6. Hébergement et versioning
GitHub : stockage du code source et gestion des versions.
Vercel : hébergement et déploiement continu.
Le projet devra être relié à GitHub afin que chaque modification validée sur la branche principale puisse déclencher automatiquement un nouveau déploiement sur Vercel.
Prévoir :
•   Environnements de développement, de préproduction et de production.
•   Variables d'environnement distinctes.
•   Configuration des domaines.
•   HTTPS.
•   Déploiements de prévisualisation.
•   Procédure de retour à une version stable.
________________________________________
PARTIE 10 — SÉCURITÉ ET PROTECTION DES DONNÉES
La sécurité devra être intégrée dès le début du développement.
10.1. Row Level Security (RLS)
Activer les politiques RLS sur toutes les tables exposées par l'API Supabase.
Chaque politique devra définir précisément les utilisateurs autorisés à consulter, créer, modifier ou supprimer les données.
Exigences :
•   Un restaurateur ne peut consulter que les données privées de ses propres restaurants.
•   Il ne peut modifier que ses propres établissements.
•   Il ne peut supprimer que ses propres données autorisées.
•   Il ne peut pas accéder aux paiements privés d'un autre restaurateur.
•   Les visiteurs ne peuvent accéder qu'aux informations publiques des restaurants éligibles.
•   Les administrateurs peuvent accéder aux données nécessaires à leurs fonctions, selon leurs permissions.
La propriété des données devra être vérifiée à partir de l'identité authentifiée et des relations enregistrées en base de données.
10.2. Validation côté serveur
Toutes les données envoyées par le navigateur devront être considérées comme non fiables.
Il faudra :
•   Valider les données côté serveur.
•   Vérifier les autorisations sur chaque opération.
•   Contrôler les formats des e-mails et numéros.
•   Vérifier les coordonnées GPS.
•   Contrôler les tailles et formats des images.
•   Empêcher les accès non autorisés.
•   Protéger les API contre les abus.
Utiliser une bibliothèque de validation comme Zod pour centraliser les schémas de validation.
10.3. Middleware et contrôle des accès
Mettre en place une protection rigoureuse des routes.
Les pages privées devront être accessibles uniquement après vérification de l'authentification.
Les permissions devront être contrôlées côté serveur, et pas uniquement par un middleware de navigation.
Prévoir les rôles suivants :
•   Visiteur.
•   Restaurateur.
•   Administrateur.
•   Superadministrateur.
Le middleware devra compléter les contrôles de sécurité, sans constituer l'unique mécanisme de protection.
10.4. Protection des secrets
Ne jamais exposer :
•   Les clés secrètes Supabase.
•   Les clés privées de paiement.
•   Les secrets des webhooks.
•   Les clés administratives.
•   Les informations sensibles de configuration.
La clé Supabase service_role devra exclusivement être utilisée dans un environnement serveur sécurisé.
10.5. Protection contre les attaques
Prévoir :
•   Rate limiting.
•   Protection contre les attaques par force brute.
•   Protection CSRF lorsque nécessaire.
•   Prévention des injections SQL.
•   Protection contre les attaques XSS.
•   Vérification des webhooks.
•   Journalisation des opérations sensibles.
•   Gestion sécurisée des sessions.
•   Sauvegardes régulières.
•   Procédure de restauration des données.
Les opérations sensibles devront être tracées dans des journaux d'audit.
________________________________________
PARTIE 11 — PERFORMANCES, FAIBLE CONNECTIVITÉ ET PWA
L'une des priorités de Nearesto est de fonctionner efficacement dans les zones africaines où la connexion Internet est instable ou particulièrement lente.
11.1. Optimisation du poids des pages
L'application devra être aussi légère que possible.
Exigences :
•   Éviter les bibliothèques inutiles.
•   Limiter les dépendances.
•   Optimiser les images.
•   Utiliser des formats modernes comme WebP ou AVIF lorsque compatibles.
•   Charger les images progressivement.
•   Réduire la taille des réponses JSON.
•   Éviter le chargement de cartes interactives inutiles.
•   Limiter les requêtes réseau.
•   Utiliser la pagination.
11.2. Pagination stricte
La première recherche devra retourner au maximum dix restaurants.
Les résultats supplémentaires seront chargés progressivement à la demande du visiteur.
Les API devront renvoyer uniquement les champs nécessaires à l'affichage.
11.3. Application Web Progressive (PWA)
Prévoir la transformation de Nearesto en PWA.
La plateforme devra pouvoir être installée sur les smartphones compatibles.
Mettre en place :
•   Manifest Web.
•   Service Worker.
•   Cache des ressources statiques.
•   Gestion des connexions interrompues.
•   Écran de chargement rapide.
•   Icônes d'installation.
•   Gestion des mises à jour.
Pour Next.js, privilégier une solution PWA compatible avec son App Router, comme Serwist, plutôt que de reprendre directement une configuration Workbox conçue pour Create React App ou Vite.
11.4. Fonctionnement hors connexion
Après une première visite, les éléments essentiels de l'interface devront pouvoir s'ouvrir sans connexion.
Les données publiques récemment consultées pourront être conservées localement afin de faciliter leur consultation ultérieure.
Prévoir notamment :
•   Conservation de l'interface.
•   Consultation des derniers restaurants consultés.
•   Conservation des derniers menus affichés.
•   Affichage d'un indicateur signalant l'absence de connexion.
Il faudra distinguer les données mises en cache des données réellement actualisées.
Les opérations sensibles, notamment les paiements, les modifications de compte et les renouvellements d'abonnement, devront obligatoirement être confirmées par le serveur.
________________________________________
PARTIE 12 — RÉFÉRENCEMENT ET VISIBILITÉ SUR INTERNET
Nearesto devra être conçu pour obtenir une bonne visibilité sur les moteurs de recherche.
Exigences :
•   URLs propres et descriptives.
•   Pages publiques indexables.
•   Métadonnées dynamiques.
•   Titres et descriptions optimisés.
•   Sitemap XML.
•   Robots.txt.
•   Données structurées Schema.org adaptées aux restaurants.
•   Balises hreflang.
•   Open Graph.
•   Optimisation des images.
Les pages publiques des restaurants devront pouvoir être indexées indépendamment des espaces privés.
L'application devra utiliser un rendu hybride :
•   SSR pour les pages nécessitant des données actualisées.
•   SSG ou ISR pour les contenus publics pouvant être mis en cache.
•   Rendu dynamique pour les espaces authentifiés et les pages privées.
Ne pas forcer inutilement toutes les pages à être dynamiques : cela pourrait dégrader les performances et le référencement.
Dans Next.js App Router, la déclaration correcte pour imposer le rendu dynamique d'une page ou d'une route concernée est :
export const dynamic = 'force-dynamic';
Cette déclaration doit être placée dans le fichier concerné, après les imports. Elle ne doit pas être ajoutée globalement à tous les fichiers.
________________________________________
PARTIE 13 — CONFIGURATION DU PROJET ET DÉPLOIEMENT VERCEL
Le développement sera réalisé principalement avec Claude Code.
Le code source sera conservé sur GitHub, puis déployé sur Vercel.
13.1. Initialisation du projet
Utiliser une version de Node.js LTS compatible avec la version de Next.js retenue et l'environnement de déploiement Vercel.
Créer le projet avec les paramètres adaptés :
•   Next.js.
•   App Router.
•   TypeScript.
•   Tailwind CSS.
•   ESLint.
•   Structure de dossiers évolutive.
Commande de base :
npx create-next-app@latest nearesto
Configurer ensuite les dépendances et les versions compatibles.
13.2. Gestion des dépendances
Toutes les dépendances devront être compatibles entre elles et avec l'environnement Vercel.
Exigences :
•   Éviter les versions obsolètes.
•   Éviter les conflits entre React et Next.js.
•   Vérifier la compatibilité des bibliothèques Supabase.
•   Conserver un fichier package-lock.json.
•   Utiliser des versions stables et maîtrisées.
•   Vérifier les dépendances avant chaque déploiement.
Ne pas utiliser systématiquement --legacy-peer-deps ou --force pour contourner les conflits npm.
Ces paramètres ne devront être utilisés qu'après identification d'un conflit précis et vérification de sa compatibilité réelle.
Important : react-scripts est destiné à Create React App. Il n'est pas nécessaire dans une application Next.js et ne doit pas être ajouté au package.json de Nearesto.
13.3. Configuration du déploiement
Préparer tous les fichiers nécessaires :
•   package.json
•   package-lock.json
•   next.config.ts
•   tsconfig.json
•   postcss.config.mjs
•   eslint.config.mjs
•   .gitignore
•   .env.example
•   Configuration PWA.
•   Configuration Supabase.
•   Scripts de migration SQL.
•   Configuration des variables d'environnement Vercel.
Prévoir également les commandes de vérification :
npm install
npm run lint
npx tsc --noEmit
npm run build
Le déploiement devra être bloqué si des erreurs critiques de compilation, de typage ou de validation sont détectées.
Les secrets de production devront être configurés directement dans les variables d'environnement de Vercel et ne jamais être enregistrés dans GitHub.
________________________________________
PARTIE 14 — ARCHITECTURE DE LA BASE DE DONNÉES
La base de données devra être conçue pour supporter une croissance importante.
Elle devra respecter les principes suivants :
1.  Relations cohérentes entre les tables.
2.  Normalisation des données.
3.  Indexation des champs fréquemment utilisés.
4.  Index géographiques PostGIS.
5.  Contraintes d'intégrité.
6.  Gestion des dates et fuseaux horaires.
7.  Protection RLS.
8.  Historisation des transactions.
9.  Gestion des statuts.
10. Préparation à la montée en charge.
Relations principales
•   Un utilisateur peut posséder plusieurs restaurants.
•   Un restaurant appartient à un seul propriétaire principal.
•   Un restaurant possède un abonnement individuel.
•   Un restaurant possède plusieurs photos.
•   Un restaurant possède plusieurs menus.
•   Chaque menu appartient à une catégorie de service.
•   Un restaurant peut avoir plusieurs transactions successives.
•   Chaque transaction est associée à un abonnement ou à une opération de paiement.
•   Chaque restaurant est rattaché à une localisation administrative et à des coordonnées GPS.
Les migrations de base de données devront être versionnées dans GitHub afin de garantir la reproductibilité de l'environnement.
________________________________________
PARTIE 15 — PLAN DE DÉVELOPPEMENT ET FEUILLE DE ROUTE
Le développement devra suivre une progression rigoureuse.
Il ne faudra pas essayer de construire toutes les fonctionnalités simultanément.
Chaque étape devra être terminée, testée et validée avant de passer à la suivante.
PHASE 1 — Analyse et conception
•   Étude détaillée des besoins.
•   Définition de l'architecture générale.
•   Définition des rôles.
•   Conception de la base de données.
•   Définition des règles de sécurité.
•   Organisation des fonctionnalités.
•   Définition de la charte graphique.
Livrable : architecture technique et fonctionnelle validée.
PHASE 2 — Initialisation technique
•   Création du projet Next.js.
•   Installation des dépendances.
•   Configuration TypeScript.
•   Configuration Tailwind CSS.
•   Création du dépôt GitHub.
•   Configuration Supabase.
•   Configuration Vercel.
•   Gestion des variables d'environnement.
Livrable : application initialisée et premier déploiement fonctionnel.
PHASE 3 — Base de données et sécurité
•   Création des tables.
•   Mise en place des relations.
•   Installation de PostGIS.
•   Configuration des index.
•   Activation des politiques RLS.
•   Gestion des rôles.
•   Configuration des validations serveur.
•   Tests des accès autorisés et interdits.
Livrable : base de données opérationnelle et sécurisée.
PHASE 4 — Authentification
•   Inscription.
•   Connexion.
•   Vérification par code à six chiffres.
•   Mot de passe oublié.
•   Réinitialisation du mot de passe.
•   Gestion des sessions.
•   Protection des espaces privés.
Livrable : système d'authentification complet.
PHASE 5 — Gestion géographique
•   Importation des pays africains.
•   Importation des subdivisions administratives.
•   Mise en place des relations géographiques.
•   Formulaires dépendants.
•   Gestion des coordonnées GPS.
Livrable : système géographique opérationnel.
PHASE 6 — Gestion des restaurants
•   Création d'un restaurant.
•   Modification.
•   Suppression selon les autorisations.
•   Téléchargement des photos.
•   Gestion des coordonnées.
•   Gestion des statuts.
•   Gestion de plusieurs restaurants par utilisateur.
Livrable : espace restaurateur fonctionnel.
PHASE 7 — Gestion des menus
•   Création des quatre catégories.
•   Définition des horaires.
•   Création des menus.
•   Limite de quinze menus par catégorie.
•   Gestion des photos.
•   Modification et suppression.
•   Affichage public des menus.
Livrable : système complet de gestion des menus.
PHASE 8 — Géolocalisation et recherche
•   Géolocalisation HTML5.
•   Calcul de distance avec PostGIS.
•   Classement des restaurants.
•   Recherche par localisation.
•   Affichage des dix premiers résultats.
•   Pagination.
•   Gestion du refus de géolocalisation.
Livrable : moteur de recherche géographique opérationnel.
PHASE 9 — Abonnements et paiements
•   Gestion des abonnements.
•   Intégration SaaSPay.
•   Gestion des transactions.
•   Vérification des webhooks.
•   Renouvellement.
•   Expiration automatique.
•   Désactivation des restaurants non renouvelés.
Livrable : système de monétisation fonctionnel.
PHASE 10 — Tableau de bord administrateur
•   Gestion des utilisateurs.
•   Gestion des restaurants.
•   Gestion des abonnements.
•   Gestion des transactions.
•   Statistiques.
•   Modération.
•   Gestion des paramètres.
Livrable : interface d'administration complète.
PHASE 11 — Multilinguisme et PWA
•   Français.
•   Anglais.
•   Espagnol.
•   Portugais.
•   Arabe.
•   Gestion RTL.
•   Manifest.
•   Service Worker.
•   Cache hors connexion.
•   Optimisation mobile.
Livrable : plateforme multilingue et installable.
PHASE 12 — Tests, sécurité et optimisation
Effectuer des tests approfondis :
•   Tests fonctionnels.
•   Tests d'authentification.
•   Tests RLS.
•   Tests des permissions.
•   Tests des paiements.
•   Tests de géolocalisation.
•   Tests de performance.
•   Tests sur smartphones.
•   Tests avec une connexion lente.
•   Tests de fonctionnement hors connexion.
•   Tests de montée en charge.
Livrable : version stable et prête pour le lancement.
PHASE 13 — Déploiement et lancement
•   Déploiement de production sur Vercel.
•   Configuration du nom de domaine.
•   Activation HTTPS.
•   Vérification des variables d'environnement.
•   Vérification de la base de données.
•   Mise en place des sauvegardes.
•   Surveillance des erreurs.
•   Validation finale.
Livrable : Nearesto accessible publiquement.
________________________________________
PARTIE 16 — EXIGENCES DE QUALITÉ ET CRITÈRES DE VALIDATION
Le projet ne devra pas être considéré comme terminé uniquement parce que les pages s'affichent correctement.
Chaque fonctionnalité devra faire l'objet de tests.
Les critères de validation seront notamment :
Fonctionnalités
•   Un utilisateur peut créer et vérifier son compte.
•   Un restaurateur peut créer plusieurs restaurants.
•   Chaque restaurant possède son abonnement indépendant.
•   Les formulaires géographiques respectent les dépendances.
•   Chaque restaurant peut créer au maximum quinze menus par catégorie.
•   Les horaires sont correctement affichés.
•   Les restaurants expirés deviennent invisibles.
•   Les restaurants proches apparaissent en priorité.
•   Le bouton WhatsApp fonctionne.
•   Les pages publiques sont accessibles sans authentification.
Sécurité
•   Un restaurateur ne peut pas consulter les données privées d'un autre.
•   Les utilisateurs non autorisés ne peuvent pas accéder à l'administration.
•   Les API valident toutes les données côté serveur.
•   Les clés secrètes ne sont pas exposées.
•   Les paiements sont vérifiés côté serveur.
•   Les politiques RLS sont testées.
Performance
•   Dix restaurants maximum sont chargés lors de la première recherche.
•   Les réponses API sont optimisées.
•   Les images sont compressées.
•   Les pages publiques restent rapides sur mobile.
•   L'interface essentielle reste accessible hors connexion après une première visite.
Déploiement
•   Le projet compile sans erreur.
•   Le déploiement Vercel fonctionne.
•   Les variables d'environnement sont correctement configurées.
•   Les migrations de base de données sont reproductibles.
•   Le dépôt GitHub est synchronisé.
________________________________________
PARTIE 17 — DIRECTIVES DE TRAVAIL POUR CLAUDE CODE
Claude Code sera l'outil principal utilisé pour développer Nearesto.
Il devra agir comme un ingénieur logiciel senior, un architecte SaaS, un expert PostgreSQL/Supabase, un spécialiste Next.js et un expert en sécurité applicative.
Les règles de travail suivantes devront être respectées.
1. Respecter le cahier des charges
Ne pas modifier arbitrairement les objectifs fonctionnels ou les règles métier.
Toute proposition d'amélioration devra être expliquée avant son intégration lorsqu'elle modifie le comportement attendu.
2. Développer progressivement
Ne jamais générer toute l'application en une seule opération.
Suivre strictement les phases de développement définies dans la feuille de route.
3. Vérifier avant de continuer
À chaque étape :
•   Examiner les fichiers existants.
•   Vérifier les dépendances.
•   Vérifier la cohérence du code.
•   Contrôler les erreurs TypeScript.
•   Exécuter les tests nécessaires.
•   Vérifier la compilation.
•   Corriger les problèmes détectés.
4. Préserver l'existant
Ne pas supprimer ou remplacer un fichier fonctionnel sans comprendre son rôle et ses dépendances.
Ne pas écraser les fonctionnalités déjà validées lors de l'ajout de nouvelles fonctionnalités.
5. Respecter les bonnes pratiques
Utiliser :
•   TypeScript strict.
•   Composants réutilisables.
•   Architecture modulaire.
•   Validation centralisée.
•   Gestion sécurisée des erreurs.
•   Code documenté lorsque nécessaire.
•   Migrations SQL versionnées.
•   Tests automatisés.
6. Respecter l'environnement Vercel
Toutes les dépendances devront être compatibles avec l'environnement de production.
Aucune fonctionnalité essentielle ne devra dépendre d'un processus serveur permanent non pris en charge par l'environnement de déploiement retenu.
Les traitements périodiques, notamment la vérification des abonnements expirés, devront utiliser une solution de planification compatible avec Vercel, avec vérification des autorisations et possibilité de reprise après échec.
7. Produire des livrables vérifiables
À la fin de chaque phase, fournir :
•   Les fichiers créés ou modifiés.
•   Les fonctionnalités développées.
•   Les commandes exécutées.
•   Les tests effectués.
•   Les résultats obtenus.
•   Les problèmes éventuels.
•   Les tâches restantes.
Ne jamais déclarer une fonctionnalité terminée sans l'avoir réellement testée.
________________________________________
CONCLUSION GÉNÉRALE
Nearesto ambitionne de devenir une plateforme panafricaine de référence pour la visibilité et la découverte des établissements de restauration.
Sa réussite reposera sur trois piliers fondamentaux :
1.  La simplicité : permettre à n'importe quel restaurateur de créer et gérer facilement sa présence numérique.
2.  La proximité : permettre à chaque visiteur de découvrir rapidement les restaurants situés autour de lui.
3.  La fiabilité : construire une plateforme sécurisée, performante, légère et capable d'évoluer à grande échelle.
L'ensemble du développement devra privilégier la qualité du code, la sécurité des données, l'optimisation des performances et la facilité de maintenance.
L'objectif est de construire une véritable infrastructure SaaS évolutive, et non une simple application de référencement de restaurants.
Résultat attendu : une plateforme Nearesto fonctionnelle, sécurisée, multilingue, géolocalisée, monétisable et prête à être déployée progressivement sur les différents marchés africains.
Mes recommandations techniques les plus importantes
Après cette réorganisation, je voudrais attirer ton attention sur six décisions qui auront un impact considérable sur la réussite technique de Nearesto.
Élément Ma recommandation
Framework   Next.js App Router + TypeScript
Base de données Supabase PostgreSQL + PostGIS
Géolocalisation HTML5 Geolocation + PostGIS
Paiements   SaaSPay avec architecture modulaire
Hébergement GitHub + Vercel
PWA Serwist compatible Next.js
1. Ne pas installer React Scripts
C'est une erreur technique dans ton texte initial. React Scripts appartient à Create React App, alors que tu as choisi Next.js.
Il ne faut donc pas l'installer. Cela évitera des dépendances inutiles et certains conflits.
2. Ne pas forcer toutes les pages en rendu dynamique
Les pages publiques des restaurants doivent pouvoir être indexées par Google. Un mélange intelligent de SSR, SSG et ISR est préférable. Les tableaux de bord privés, eux, doivent être dynamiques.
3. Prendre PostGIS très au sérieux
C'est un élément stratégique de Nearesto. Si tu ambitionnes de référencer des millions de restaurants, il faut éviter les calculs de distance effectués manuellement dans le navigateur.
PostGIS permet d'effectuer les recherches géographiques directement dans PostgreSQL avec des index adaptés.
4. Prévoir une vraie architecture multi-pays
Nearesto ne doit pas être conçu comme un logiciel exclusivement sénégalais que tu adapteras ensuite aux autres pays.
Il faut prévoir dès le départ les différences de subdivisions administratives, de devises, d'indicatifs téléphoniques, de fuseaux horaires et de moyens de paiement.
5. Ne pas confondre PWA et fonctionnement totalement hors connexion
Le visiteur pourra consulter certaines données précédemment chargées sans Internet. En revanche, il ne pourra pas découvrir des restaurants jamais téléchargés ou effectuer un paiement sans connexion.
6. Préparer la montée en charge progressivement
Supabase et Vercel constituent une bonne base pour commencer, mais plusieurs millions de connexions simultanées nécessiteront une stratégie spécifique : dimensionnement de la base, cache, pooling des connexions, optimisation des requêtes, surveillance et éventuellement séparation de certains services.
Mon conseil : commence par une architecture propre, capable d'évoluer, plutôt que de chercher à construire immédiatement une infrastructure extrêmement complexe.
La prochaine étape logique serait de transformer ce cahier des charges en une architecture technique détaillée pour Claude Code, avec l'arborescence complète du projet Next.js, le schéma SQL de toutes les tables, les relations, les politiques RLS et les instructions de développement phase par phase.


Mes recommandations techniques les plus importantes
Après cette réorganisation, je voudrais attirer ton attention sur six décisions qui auront un impact considérable sur la réussite technique de Nearesto.
Élément Ma recommandation
Framework   Next.js App Router + TypeScript
Base de données Supabase PostgreSQL + PostGIS
Géolocalisation HTML5 Geolocation + PostGIS
Paiements   SaaSPay avec architecture modulaire
Hébergement GitHub + Vercel
PWA Serwist compatible Next.js


1. Ne pas installer React Scripts
C'est une erreur technique dans ton texte initial. React Scripts appartient à Create React App, alors que tu as choisi Next.js.


Il ne faut donc pas l'installer. Cela évitera des dépendances inutiles et certains conflits.
2. Ne pas forcer toutes les pages en rendu dynamique
Les pages publiques des restaurants doivent pouvoir être indexées par Google. Un mélange intelligent de SSR, SSG et ISR est préférable. Les tableaux de bord privés, eux, doivent être dynamiques.
3. Prendre PostGIS très au sérieux
C'est un élément stratégique de Nearesto. Si tu ambitionnes de référencer des millions de restaurants, il faut éviter les calculs de distance effectués manuellement dans le navigateur.


PostGIS permet d'effectuer les recherches géographiques directement dans PostgreSQL avec des index adaptés.
4. Prévoir une vraie architecture multi-pays
Nearesto ne doit pas être conçu comme un logiciel exclusivement sénégalais que tu adapteras ensuite aux autres pays.


Il faut prévoir dès le départ les différences de subdivisions administratives, de devises, d'indicatifs téléphoniques, de fuseaux horaires et de moyens de paiement.
5. Ne pas confondre PWA et fonctionnement totalement hors connexion
Le visiteur pourra consulter certaines données précédemment chargées sans Internet. En revanche, il ne pourra pas découvrir des restaurants jamais téléchargés ou effectuer un paiement sans connexion.
6. Préparer la montée en charge progressivement
Supabase et Vercel constituent une bonne base pour commencer, mais plusieurs millions de connexions simultanées nécessiteront une stratégie spécifique : dimensionnement de la base, cache, pooling des connexions, optimisation des requêtes, surveillance et éventuellement séparation de certains services.


La prochaine étape logique serait de transformer ce cahier des charges en une architecture technique détaillée pour Claude Code, avec l'arborescence complète du projet Next.js, le schéma SQL de toutes les tables, les relations, les politiques RLS et les instructions de développement phase par phase.


Remarque : les choses à vraiment respecter sérieusement : 
✔️ ne commet aucune faute de grammaire, ni de vocabulaire, ni d'orthographe, ni de syntaxe. 
✔️ Respecter scrupuleusement la typographie, les couleurs etc; spécifier harmoniser et respecter les différences entre les tailles des titres, des sous - titres, des paragraphes ; respecter les ponctuations.
✔️ Harmoniser les affichages des images (des contours parfaitement bien faites avec border Radius bien fait sans exagération) 
✔️ Les couleurs des textes en parfaites corrélation avec les couleurs de typographie et les couleurs primaires les plus adéquate pour la lisibilité du site (il faut que le site soit clairement lisible). 
✔️ Respecter la responsivité des pages et donner même la priorité aux affichages mobiles.
✔️ Optimiser au maximum possible pour que l'application soit la plus légère possible car les zones à faible couverture réseau son mes priorités. 
✔️ Il faut rendre l'interface attrayante et la plus simple possible à utiliser pour faciliter la compréhension à une personne qui ne sait ni lire, ni écrire.
✔️ Il faut créer les pages d'authentification et d'inscription quelle soient le plus simples possible mais doivent forcément marcher dès la phase de test.
✔️ Pour la page d'inscription, il faut que les informations correspondent à celles de la table utilisateur (profil) pour que l'inscription se fait une seule fois. Il faut également que le formulaire envoie forcément les informations dans la base de données. 
✔️ Fait tout pour qu'il n'y est absolument aucun bugs sur l'inscription (Signup) et l'authentification (login) 
✔️ Configurer l'option mot de passe oublié, récupérer ou modifier mot de passe. 
✔️ Tester, corriger toutes les fonctionnalités jusqu'à ce que tout marche surtout les boutons d'action (cliquables).
✔️ Il faut scrupuleusement respecter les recommandations émises et conseils émises précédents pour avoir une meilleure version de la logique de développement de l'application. 
✔️ Je veux une application sécurisée alors pendant que tu codes :


    * Sors mes clés secrètes du code. Mets-les dans des variables d'environnement.


    * Ajoute le fichier `.env` au `.gitignore`.


    * Ne laisse pas ma base de données ouverte.


    * Chaque utilisateur ne doit voir que ses propres données.


    * Vérifie les autorisations côté serveur.


    * Protège les pages administrateur.


    * Utilise un service de connexion reconnu.


    * Limite les tentatives de connexion.


    * Fais expirer les sessions.


    * Vérifie chaque saisie côté serveur.


    * Utilise des requêtes paramétrées.


    * Contrôle le type et la taille des fichiers.


    * Ajoute les en-têtes de sécurité.


    * Limite le CORS à mon domaine.


    * Calcule les prix côté serveur.


    * Vérifie la signature des webhooks de paiement.


    * Plafonne mes dépenses liées à l'IA.


    * Cache les erreurs détaillées.


    * Ne mets aucune donnée personnelle dans les logs.


    * Vérifie que chaque paquet existe réellement.


    * Sépare la base de données de test de la base de production.


    * Avant la mise en ligne, recherche les secrets oubliés.


    * Corrige les dépendances à risque.


    * Vérifie les 10 principales vulnérabilités de l'OWASP.


Puis lance de nouveaux agents qui n'ont jamais vu mon code.


Leur mission : attaquer mon application pour identifier ses failles.


Explique-moi chaque vulnérabilité avec des mots simples et propose une correction.


Enfin, avant la mise en ligne :


    * Force le HTTPS.


    * Programme des sauvegardes automatiques de ma base de données.


    * Vérifie que tout fonctionne correctement.
