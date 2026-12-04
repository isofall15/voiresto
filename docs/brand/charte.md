# Charte graphique de Voiresto

- **Statut :** charte appliquée en phase 4, puis **refaite le 3 décembre 2026 pour le nouveau logo Voiresto**. Ce document fait foi pour les valeurs de couleur : `src/app/globals.css` doit lui rester identique (un test échoue en cas de dérive).
- **Date :** 3 décembre 2026.
- **Sources :** `docs/brand/source/charte-graphique.pdf` (fichier remis par le propriétaire) et `docs/brand/source/logo-voiresto.webp` (copie exacte, sans perte, de l'image qu'il contient).
- **Documents liés :** [dependencies.md](../dependencies.md), [security.md](../security.md).

## 1. Ce que montre le logo

Un contour de l'Afrique en vert ; un repère de géolocalisation vert à anneau doré, qui entoure une cloche de service fumante ; un grand trait or et vert qui tourne autour ; le nom « Voiresto » en vert, avec une toque de cuisinier sur le « V » et, à la place du dernier « o », un disque doré portant une fourchette et une cuillère. Chaque forme est cernée d'un liseré blanc. Sous le nom, deux slogans en français : « Découvrez • Savourez • Partagez » et « Votre guide culinaire en Afrique ».

**Les slogans ne font pas partie du logo utilisé dans l'interface** (décision du propriétaire, 3 décembre 2026) : ils sont écrits en texte, traduits dans les cinq langues, sur la page d'accueil.

Le nom de la marque présenté aux visiteurs est **Voiresto**, partout : pages, titres, e-mails et paiement. Les identifiants techniques invisibles (nom du paquet, du projet Supabase, des dossiers) gardent « nearesto ».

Les anciens fichiers du logo « nearesto » (`docs/brand/charte-graphique.jpg`, `docs/brand/source/charte-graphique.ai` et `.svg`) sont conservés pour mémoire et ne servent plus à rien produire.

## 2. À retenir avant tout : le fichier fourni ne contient aucun tracé

**`charte-graphique.pdf` ne contient aucune courbe vectorielle.** Il a été produit par Word et ne renferme qu'une image de **1 254 × 1 254 px** (un JPEG en couleurs) avec son **masque de transparence**.

Conséquences :

1. **Les variantes du logo sont des images raster** (WebP). Elles ne sont pas redimensionnables sans perte : leur définition est celle de l'image d'origine, largement suffisante pour l'interface, mais pas pour une impression en grand format (enseigne, affiche).
2. **Les couleurs sont mesurées par échantillonnage** (section 3).
3. La source du script de fabrication est `logo-voiresto.webp` : l'image et son masque extraits du PDF, enregistrés sans perte et contrôlés pixel par pixel à l'extraction (aucun écart).

Pour obtenir un vrai logo vectoriel, il faudrait le fichier d'origine du dessinateur (SVG ou AI contenant des tracés), ou faire redessiner le logo.

**Décision du propriétaire (3 décembre 2026) :** travailler à partir de l'image. Si un fichier vectoriel arrive, les variantes seront régénérées en SVG optimisé avec `svgo` (après vérification du paquet par `npm view`).

## 3. Méthode de mesure des couleurs

Script : `scripts/brand/sample-colors.mjs` (dépendance de développement `sharp`, voir [dependencies.md](../dependencies.md)).

- Seuls les pixels **opaques et saturés** sont retenus, rangés en deux familles de teinte : vert et or.
- Le logo est fait de dégradés : une seule valeur ne le résume pas. Dans chaque famille, les pixels sont rangés du plus foncé au plus clair, et la couleur est relevée à 10, 25, 50, 75 et 90 % de l'échelle (moyenne d'une tranche de 6 % autour de chaque position).

Commande : `node scripts/brand/sample-colors.mjs [--json]`.

## 4. Résultats de la mesure

| Famille | Pixels retenus | 10 % | 25 % | 50 % | 75 % | 90 % |
| --- | --- | --- | --- | --- | --- | --- |
| Vert | 304 512 | #033326 | #023D2D | #024935 | #02573F | #03664A |
| Or | 85 110 | #AB6704 | #B87408 | #D18E13 | #EAA921 | #F4BC38 |

### Couleurs retenues

| Jeton | Valeur | Origine |
| --- | --- | --- |
| `green-500` à `green-800` | #03664A, #02573F, #024935, #023D2D | Mesure : 90, 75, 50 et 25 % |
| `gold-400` à `gold-700` | #F4BC38, #EAA921, #D18E13, #B87408 | Mesure : 90, 75, 50 et 25 % |
| `green-50` à `green-400`, `green-900`, `green-950` | voir la section 5 | Nuances construites dans la même teinte |
| `gold-50` à `gold-300`, `gold-800`, `gold-900` | voir la section 5 | Nuances construites dans la même teinte |
| Fond | #FFFFFF | Inchangé |

### Ce que cela change par rapport à l'ancien logo

- **Les verts sont un peu plus francs** : le bouton primaire passe de #094435 à #024935. Tous les textes restent au-dessus de 7:1.
- **L'or est nettement plus vif** : l'anneau pâle (#D1B87D) devient un or ambré (#EAA921). Le bouton d'accent, le filet de l'en-tête et les liens du pied de page changent visiblement. L'or reste interdit comme couleur de texte courant, hors or 900.
- Les neutres (texte, surface, bordures) et les couleurs de statut ne changent pas.

Règles de lisibilité maintenues (jamais assouplies) :

- **Texte secondaire** : #46564E (7,29:1 sur la surface, 7,77:1 sur le blanc).
- **Succès** : texte #2A5F12, fond #F2FAEB, bordure #8FCB6A, un vert à dominante jaune distinct du vert de marque (ΔE 2000 de 14,0).

## 5. Jetons de couleur

Source des valeurs : `src/app/globals.css` (bloc `@theme`). Ce tableau est lu par un test : toute différence entre lui et le CSS fait échouer la suite. Les classes Tailwind par défaut (`bg-red-500`, etc.) n'existent pas : seuls ces jetons existent.

| Jeton | Valeur | Rôle |
| --- | --- | --- |
| `green-50` | #E9F6F0 | Fond de survol du bouton contour, fond de menu |
| `green-100` | #CCEBDD | Appui du bouton contour |
| `green-200` | #9DD6BD | Tracés décoratifs clairs |
| `green-300` | #62B895 | Décor, illustrations |
| `green-400` | #15805C | Décor, illustrations |
| `green-500` | #03664A | Ton clair des dégradés du logo (mesuré) ; pictogrammes et décor |
| `green-600` | #02573F | Vert soutenu du logo (mesuré) ; pictogrammes, grands éléments décoratifs, contours. Jamais pour du texte courant |
| `green-700` | #024935 | Vert médian du logo (mesuré) ; boutons primaires et WhatsApp, liens, bouton contour, anneau de focus |
| `green-800` | #023D2D | Vert foncé du logo (mesuré) ; titres h1 et h2, survol du bouton primaire |
| `green-900` | #023025 | Appui du bouton primaire, fond du pied de page |
| `green-950` | #012219 | Texte du bouton secondaire |
| `gold-50` | #FEF8E8 | Fond or très clair |
| `gold-100` | #FDEDC2 | Fond du badge « Sponsorisé » |
| `gold-200` | #FBDC87 | Liens du pied de page au survol |
| `gold-300` | #F8CA55 | Or clair ; liens du pied de page ; anneau de focus sur fond vert foncé |
| `gold-400` | #F4BC38 | Reflet de l'anneau (mesuré) ; fond du bouton secondaire, bordure du badge « Sponsorisé » |
| `gold-500` | #EAA921 | Or principal (mesuré) ; filet décoratif de 2 px |
| `gold-600` | #D18E13 | Or soutenu (mesuré) ; décor |
| `gold-700` | #B87408 | Or ombré (mesuré) ; décor foncé |
| `gold-800` | #875304 | Décor foncé |
| `gold-900` | #5A3903 | Seule nuance autorisée pour du texte doré |
| `white` | #FFFFFF | Fond de page |
| `surface` | #F6F8F7 | Surface (arrière-plan des zones, champs désactivés) |
| `ink` | #14201B | Texte principal |
| `ink-muted` | #46564E | Texte secondaire et libellés d’aide |
| `line` | #D9E2DD | Bordure décorative (cartes, séparateurs) |
| `field` | #6B7C73 | Bordure des champs et des éléments interactifs (contraste d’au moins 3:1) |
| `success-text` | #2A5F12 | Texte de succès |
| `success-bg` | #F2FAEB | Fond clair de succès |
| `success-border` | #8FCB6A | Bordure de succès |
| `warning-text` | #93370D | Texte d’avertissement |
| `warning-bg` | #FFFAEB | Fond clair d’avertissement |
| `warning-border` | #FEC84B | Bordure d’avertissement |
| `error-text` | #912018 | Texte d’erreur |
| `error-bg` | #FEF3F2 | Fond clair d’erreur |
| `error-border` | #FDA29B | Bordure d’erreur |
| `info-text` | #1849A9 | Texte d’information |
| `info-bg` | #EFF8FF | Fond clair d’information |
| `info-border` | #84CAFF | Bordure d’information |
| `danger` | #912018 | Fond du bouton de danger |
| `danger-hover` | #7A1A13 | Survol du bouton de danger |
| `danger-active` | #64150F | Appui du bouton de danger |

Classes d'emploi : `bg-green-700`, `text-ink`, `border-field`, `bg-success-bg`, etc. Aucune valeur arbitraire dans les composants (ni valeur entre crochets, ni code hexadécimal).

## 6. Règles d'usage

- **Boutons primaires :** fond vert 700, texte blanc en gras ; survol vert 800 ; appui vert 900.
- **Bouton secondaire (accent, un seul par écran au maximum) :** fond or 400, texte vert 950.
- **Bouton contour :** bordure vert 700, texte vert 700, fond transparent.
- **Bouton WhatsApp :** fond vert 700, texte blanc en gras, pictogramme WhatsApp blanc. Un autre vert que celui de la marque est interdit.
- **Bouton de danger :** fond `danger`, texte blanc.
- **Vert 600 :** pictogrammes, grands éléments décoratifs et contours. Jamais pour du texte courant.
- **Titres :** h1 et h2 en vert 800 sur fond blanc ; h3 et paragraphes en texte principal ; texte secondaire en texte secondaire. **Liens :** vert 700, soulignés.
- **Filet décoratif :** une ligne or 500 de 2 px sous l'en-tête et pour l'onglet actif (écho de l'anneau doré du logo).
- **Pied de page :** fond vert 900, texte blanc, liens or 300 soulignés.
- **Badge « Sponsorisé » :** fond or 100, bordure or 400, texte or 900.
- **Pastilles et badges de statut :** fond clair de la teinte sémantique, texte foncé, bordure et **icône distincte** (coche, triangle, croix, « i »), car le vert de succès est proche du vert de marque et l'ambre d'avertissement proche de l'or. La couleur ne porte jamais seule le sens.
- **Texte doré :** uniquement la nuance or 900, jamais sur un fond foncé ni en grand paragraphe.

## 7. Lisibilité : contrastes vérifiés

Règle : au moins **7:1** pour le texte courant (niveau AAA), **4,5:1** pour le grand texte (24 px, ou 19 px en gras) et **3:1** pour les contours et les éléments d'interface. Chaque paire ci-dessous est calculée à chaque exécution des tests (`src/components/ui/__tests__/design-tokens.test.ts`, paires déclarées dans `contrast-pairs.ts`) ; la suite échoue si l'une passe sous son seuil. Aucune paire n'a eu besoin d'un assouplissement de la règle.

| Usage | Premier plan | Fond | Rapport | Minimum | Résultat |
| --- | --- | --- | --- | --- | --- |
| Bouton primaire et bouton WhatsApp (texte blanc en gras) | `white` | `green-700` | 10,46 : 1 | 7 : 1 | Réussi |
| Bouton primaire au survol | `white` | `green-800` | 12,30 : 1 | 7 : 1 | Réussi |
| Bouton primaire à l’appui ; pied de page | `white` | `green-900` | 14,46 : 1 | 7 : 1 | Réussi |
| Bouton secondaire (accent) | `green-950` | `gold-400` | 9,72 : 1 | 7 : 1 | Réussi |
| Bouton secondaire au survol | `green-950` | `gold-300` | 10,91 : 1 | 7 : 1 | Réussi |
| Bouton secondaire à l’appui | `green-950` | `gold-500` | 8,19 : 1 | 7 : 1 | Réussi |
| Bouton contour et liens sur fond blanc | `green-700` | `white` | 10,46 : 1 | 7 : 1 | Réussi |
| Liens sur une surface | `green-700` | `surface` | 9,81 : 1 | 7 : 1 | Réussi |
| Bouton contour au survol et menu mobile | `green-700` | `green-50` | 9,42 : 1 | 7 : 1 | Réussi |
| Bouton contour à l’appui | `green-700` | `green-100` | 8,22 : 1 | 7 : 1 | Réussi |
| Bouton de danger | `white` | `danger` | 8,66 : 1 | 7 : 1 | Réussi |
| Bouton de danger au survol | `white` | `danger-hover` | 10,58 : 1 | 7 : 1 | Réussi |
| Bouton de danger à l’appui | `white` | `danger-active` | 12,68 : 1 | 7 : 1 | Réussi |
| Titres h1 et h2 | `green-800` | `white` | 12,30 : 1 | 7 : 1 | Réussi |
| Texte principal sur fond blanc | `ink` | `white` | 16,77 : 1 | 7 : 1 | Réussi |
| Texte principal sur une surface | `ink` | `surface` | 15,72 : 1 | 7 : 1 | Réussi |
| Texte secondaire sur fond blanc | `ink-muted` | `white` | 7,77 : 1 | 7 : 1 | Réussi |
| Texte secondaire sur une surface | `ink-muted` | `surface` | 7,29 : 1 | 7 : 1 | Réussi |
| Badge « Sponsorisé » | `gold-900` | `gold-100` | 8,94 : 1 | 7 : 1 | Réussi |
| Texte doré sur fond blanc | `gold-900` | `white` | 10,39 : 1 | 7 : 1 | Réussi |
| Texte doré sur fond or très clair | `gold-900` | `gold-50` | 9,80 : 1 | 7 : 1 | Réussi |
| Liens du pied de page | `gold-300` | `green-900` | 9,35 : 1 | 7 : 1 | Réussi |
| Liens du pied de page au survol | `gold-200` | `green-900` | 10,80 : 1 | 7 : 1 | Réussi |
| Message et badge de succès | `success-text` | `success-bg` | 7,16 : 1 | 7 : 1 | Réussi |
| Message et badge d’avertissement | `warning-text` | `warning-bg` | 7,21 : 1 | 7 : 1 | Réussi |
| Message et badge d’erreur | `error-text` | `error-bg` | 7,97 : 1 | 7 : 1 | Réussi |
| Message et badge d’information | `info-text` | `info-bg` | 7,62 : 1 | 7 : 1 | Réussi |
| Message d’erreur sous un champ | `error-text` | `white` | 8,66 : 1 | 7 : 1 | Réussi |
| Bordure des champs sur fond blanc | `field` | `white` | 4,42 : 1 | 3 : 1 | Réussi |
| Bordure des champs sur une surface | `field` | `surface` | 4,14 : 1 | 3 : 1 | Réussi |
| Bordure du bouton contour et anneau de focus | `green-700` | `white` | 10,46 : 1 | 3 : 1 | Réussi |
| Anneau de focus sur fond vert foncé | `gold-300` | `green-900` | 9,35 : 1 | 3 : 1 | Réussi |
| Bordure d’un champ en erreur | `error-text` | `white` | 8,66 : 1 | 3 : 1 | Réussi |
| Pictogrammes secondaires (afficher le mot de passe, flèche de liste) | `ink-muted` | `white` | 7,77 : 1 | 3 : 1 | Réussi |

Exemptions assumées : les bordures **décoratives** (cartes, séparateurs, bordure du badge « Sponsorisé », filet or) ne sont pas des éléments interactifs et n'ont pas à atteindre 3:1 ; le sens y est porté par le texte et l'icône. Le texte d'un bouton désactivé est exempté par les règles d'accessibilité, mais reste lisible.

## 8. Typographie, rayons, bordures et ombres

### Typographie (mobile d'abord, légèreté maximale)

- **Pile de polices système**, aucun téléchargement : `system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, 'Noto Sans', sans-serif`. Le nom dessiné dans le logo est une image, pas une police. Aucune police auto-hébergée n'est ajoutée sans votre accord. En arabe (`:root:lang(ar)` dans `src/app/globals.css`), la police est celle du système (`Noto Sans Arabic`, `Segoe UI`, `Geeza Pro` selon l’appareil), toujours sans téléchargement ; le corps de base passe à 106,25 % et les interlignes sont agrandis (1,75 pour le texte courant) pour la lisibilité. Toutes les tailles en « rem » suivent, logo compris, sans déformation (phase 23).
- **Deux graisses seulement : 400 et 700.** La classe `font-semibold` (demandée pour h2 et h3) est donc alignée sur 700 : la hiérarchie vient de la taille et de la couleur.
- **Échelle fixe :**

| Élément | Classes | Taille |
| --- | --- | --- |
| h1 | `text-2xl font-bold leading-tight`, puis `md:text-4xl` | 24 px, puis 36 px |
| h2 | `text-xl font-semibold leading-snug`, puis `md:text-2xl` | 20 px, puis 24 px |
| h3 | `text-lg font-semibold` | 18 px |
| Paragraphe | `text-base leading-relaxed` | 16 px |
| Texte secondaire, libellés | `text-sm` | 14 px (jamais moins) |

- Casse de phrase partout (pas de majuscules forcées), ponctuation française respectée, une seule balise h1 par page. Les tailles de texte inutilisées (`text-xs`, `text-3xl`, etc.) n'existent pas.

### Rayons, bordures, ombres (une seule valeur pour toute l'application)

| Élément | Règle |
| --- | --- |
| Boutons et champs | `rounded-lg` (8 px) |
| Cartes | `rounded-xl` (12 px), bordure de 1 px `border-line`, `shadow-sm` au plus |
| Images autonomes | `rounded-lg` |
| Image en tête de carte | La carte rogne ses enfants (`overflow-hidden`) : l'image épouse le rayon de la carte |
| Avatars et pastilles | `rounded-full` |
| Ombre | Une seule, `shadow-sm`, très légère |

Aucune autre valeur de rayon ni d'ombre n'existe dans le CSS.

### Images : le composant `AppImage`

Un seul composant (`src/components/ui/AppImage.tsx`, fondé sur `next/image`) impose : ratios fixes **4:3** (cartes de restaurants), **1:1** (plats) et **16:9** (bannières) ; `object-cover` ; rayon cohérent ; dimensions réservées (aucun décalage de mise en page) ; chargement différé, sauf l'image principale de la première vue ; espace réservé de couleur neutre ; texte alternatif **obligatoire** (ou `decorative` déclaré explicitement). Seules les images locales et celles du stockage public de notre projet Supabase sont autorisées (liste blanche dans `next.config.ts`, tirée de `NEXT_PUBLIC_SUPABASE_URL`).

## 9. Logo

### Variantes

Fichiers produits par `scripts/brand/build-logo.mjs` à partir de `logo-voiresto.webp`, dans `src/components/brand/assets/`. Aucun fichier source brut n'est copié dans `public/` ni dans le bundle.

| Variante | Fichier | Contenu | Dimensions | Poids | Plafond |
| --- | --- | --- | --- | --- | --- |
| Complète | `logo-full.webp` | Dessin (Afrique, repère, cloche) et nom, à leur place d'origine. Sans les slogans | 360 × 287 px | 14,4 Ko | 15 Ko |
| Icône | `logo-icon.webp` | Dessin seul | 287 × 240 px | 9,2 Ko | 12 Ko |
| Horizontale | `logo-horizontal.webp` | Dessin et nom côte à côte | 420 × 120 px | 8,2 Ko | 12 Ko |
| Monochrome blanche | `logo-white.webp` | Variante horizontale blanche, transparente, pour fonds foncés | 420 × 120 px | 7,1 Ko | 8 Ko |

Les trois variantes en couleurs sont enregistrées **sur fond blanc** (sans transparence), ce qui les rend deux fois plus légères. La variante blanche rend blanches les parties vertes et dorées, et transparentes les parties blanches du dessin (liserés, toque, couverts).

Chaque variante est utilisée par le composant `src/components/brand/Logo.tsx` (variantes `full`, `horizontal`, `icon`, `white`) : texte alternatif « Voiresto », dimensions réservées, largeur automatique (jamais déformé), jamais recoloré par le code de l'interface, **jamais inversé en arabe** (le nom, en caractères latins, garde son sens). Le logo est toujours rendu par ce composant.

### Fidélité à la source (mesurée)

- **Logo complet** comparé à la source à la même taille : écart moyen **1,96 sur 255** par canal ; **1,38 %** des pixels diffèrent de plus de 24 niveaux (sur les arêtes des liserés, dus au codage WebP sous le plafond de 15 Ko). Planche côte à côte (référence, variante, différence amplifiée huit fois) : `docs/brand/fidelite-logo.jpg`.
- **Découpage** : le dessin, le nom et les slogans sont des groupes de formes séparés par de la transparence. Le script les sépare sans retoucher de couleur, et contrôle l'absence des slogans.

### Non-régression

- **Test visuel** (`src/components/brand/__tests__/logo-assets.test.ts`) : chaque variante est comparée à une image de référence versionnée (`__tests__/golden/`), avec une tolérance définie : même taille, écart moyen d'au plus **1** niveau par canal, et au plus **0,5 %** de pixels écartés de plus de 24 niveaux. Un changement volontaire se valide avec `node scripts/brand/build-logo.mjs --update-golden`.
- **Poids** : plafonds par variante (tableau ci-dessus), 6 Ko pour le favicon, 12 Ko pour l'icône Apple, 14 Ko et 48 Ko pour les icônes de PWA de 192 et 512 px, 40 Ko pour l'icône masquable, 60 Ko pour l'image Open Graph.
- **Reproductibilité** : `node scripts/brand/build-logo.mjs --check` régénère tout et compare aux fichiers versionnés.

### Slogans

« Découvrez • Savourez • Partagez » et « Votre guide culinaire en Afrique » ne figurent dans **aucune image** de l'interface : ils sont écrits en texte sur la page d'accueil, à partir des fichiers de traduction. La signature de l'ancien logo (« RESTAURANT MAPS & GEOLOCATION ») ne figure jamais dans l'interface.

### Règles d'usage

- **Zone de protection :** laisser autour du logo une marge libre d'au moins **un quart de sa hauteur** (par exemple 10 px autour d'un logo horizontal de 40 px). Aucun texte, aucune image ni aucun bord de page dans cette zone.
- **Tailles minimales :** icône de **32 px de haut** au moins (`h-8`) ; logo horizontal de 32 px de haut au moins, 40 px (`h-10`) dans l'en-tête ; logo complet de 128 px de haut (`h-32`) dans les grandes présentations. Le composant n'offre pas de taille inférieure.
- **Fonds :** les variantes colorées se posent sur fond **blanc** uniquement (elles sont enregistrées sur blanc). La variante blanche se pose sur un fond vert 900 (jamais sur un fond clair).
- **Usages interdits :** recolorer le logo, l'étirer ou le déformer, le faire pivoter, le mettre en transparence ou sous filtre, le poser sur un fond chargé ou une photo, le reconstituer dans une police, ajouter une ombre ou un cadre.

## 10. Icônes de l'application et image de partage

Générées par `scripts/brand/build-logo.mjs` à partir du dessin seul, optimisées en poids (PNG à palette, JPEG optimisé).

| Fichier | Usage | Taille |
| --- | --- | --- |
| `src/app/icon.png` | Favicon, fond transparent | 64 × 64 px |
| `src/app/apple-icon.png` | Icône Apple, fond blanc | 180 × 180 px |
| `public/icons/icon-192.png` | Icône de PWA | 192 × 192 px |
| `public/icons/icon-512.png` | Icône de PWA | 512 × 512 px |
| `public/icons/icon-maskable-512.png` | Icône masquable de PWA (dessin dans la zone de sécurité centrale) | 512 × 512 px |
| `src/app/opengraph-image.jpg` | Image de partage par défaut : dessin et nom centrés sur fond blanc, filet or en bas | 1 200 × 630 px |

Les icônes de PWA sont préparées dès maintenant ; la PWA elle-même est traitée au prompt 25. À la taille d'un onglet de navigateur (16 px), le dessin est très réduit : seul un logo simplifié, fourni par un dessinateur, y serait vraiment lisible.

### Pictogrammes de l'interface

Jeu interne de 25 pictogrammes SVG (`src/components/ui/icon-data.ts`, généré par `scripts/brand/generate-icons.mjs`), à partir de Lucide (licence ISC) et, pour WhatsApp, de Simple Icons (licence CC0) : WhatsApp, téléphone, position, menu, restaurant, couverts, horloge, panier, utilisateur, déconnexion, paramètres, alerte, succès, erreur, aide, information, flèches, fermer, validation, afficher et masquer, plus, chargement. Les pictogrammes directionnels (flèches, déconnexion) sont **inversés en droite à gauche**. Chaque action importante est accompagnée d'un pictogramme universel, pour rester compréhensible sans lire. Les avis de licence figurent en tête du fichier généré.

## 11. Accessibilité

- Anneau de focus visible : vert 700 avec décalage de 2 px sur fond clair, or 300 sur fond vert foncé.
- Cibles tactiles de **48 px** au moins (boutons, champs, liens de navigation, cases à cocher).
- Libellés associés aux champs, messages d'erreur reliés au champ par `aria-describedby`, erreur annoncée aux lecteurs d'écran, icône d'accompagnement.
- Navigation entièrement possible au clavier ; fenêtre modale fondée sur l'élément natif `<dialog>` (piège à focus, touche Échap, retour du focus).
- Respect de `prefers-reduced-motion` : animations et transitions supprimées.
- Aucun thème sombre dans cette version.

## 12. Reproduire et vérifier

```bash
node scripts/brand/sample-colors.mjs                         # mesure des couleurs du logo
node scripts/brand/build-logo.mjs                            # génère le logo, les icônes et l'image Open Graph
node scripts/brand/build-logo.mjs --check                    # vérifie que les fichiers versionnés sont à jour
node scripts/brand/build-logo.mjs --update-golden            # met à jour les images de référence des tests
node scripts/brand/build-logo.mjs --fidelity                 # compare le logo complet à sa source
npm test                                                     # contrastes, jetons, logo, composants
```
