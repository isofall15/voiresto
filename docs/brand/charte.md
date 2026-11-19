# Charte graphique de Nearesto

- **Statut :** charte appliquée en phase 4. Ce document fait foi pour les valeurs de couleur : `src/app/globals.css` doit lui rester identique (un test échoue en cas de dérive).
- **Date :** 19 novembre 2026.
- **Sources :** `docs/brand/charte-graphique.jpg` (référence visuelle) et `docs/brand/source/` (fichiers .ai, .pdf et .svg d'origine).
- **Documents liés :** [dependencies.md](../dependencies.md), [security.md](../security.md).

## 1. Ce que montre la charte

Un contour de l'Afrique en vert foncé ; un repère de géolocalisation vert avec un anneau doré et des couverts (fourchette et couteau) dorés ; le logotype « nearesto » en vert très foncé ; la signature anglaise en or ; un cadre fin doré et un fond blanc. Le cadre, l'ombre qui l'entoure et la signature anglaise **ne font pas partie du logo utilisé dans l'interface** (voir la section 9).

## 2. À retenir avant tout : le « vectoriel » ne contient aucun tracé

**Aucun des trois fichiers de `docs/brand/source/` (.ai, .pdf, .svg) ne contient de courbe vectorielle.** Vérification des fichiers .ai et .pdf faite avec PyMuPDF 1.28 (outil d'inspection installé dans un environnement isolé, hors du projet ; licence AGPL-3.0, publié sur PyPI), recoupée par un décompte des opérateurs de tracé du flux de contenu du .pdf (aucun `m`, `l` ni `c`, aucun dégradé, un seul appel d'image). Vérification du fichier .svg par lecture directe de son code, comme l'exige la phase 4 (lire les valeurs de remplissage, de contour et les arrêts de dégradé) :

| Fichier | Format | Page | Tracés vectoriels | Texte | Image intégrée |
| --- | --- | --- | --- | --- | --- |
| `charte-graphique.ai` | PDF 1.6 d'Adobe Illustrator 26.0 | 387 × 388 pt | 0 | aucun | une image de 1 024 × 1 024 px (CMYK, profil U.S. Web Coated SWOP v2) |
| `charte-graphique.pdf` | PDF 1.6 d'Adobe Illustrator 26.0 | 387 × 388 pt | 0 | aucun | une image de 1 024 × 1 024 px (CMYK) |
| `charte-graphique.svg` | SVG 1.1 exporté par Adobe Illustrator 26.0.3 (551 Ko) | `viewBox` 387 × 388 | 0 | aucun | une seule balise `<image>` : un JPEG de 1 024 × 1 024 px (sRVB) encodé en base64 |

Le fichier .svg ne comporte que deux éléments : la balise `<svg>` et cette balise `<image>`. Il n'y a aucun `path`, aucun remplissage (`fill`), aucun contour (`stroke`), aucun arrêt de dégradé, aucun script et aucun lien externe : **il n'y a donc aucune valeur de couleur exacte à y lire.** Le JPEG qu'il embarque, extrait puis comparé à `charte-graphique.jpg`, est **identique pixel pour pixel** (écart moyen de 0,000 sur 255, écart maximal de 0) : c'est le même fichier dans une enveloppe SVG.

Conséquences :

1. **Il n'y a rien à convertir ni à lire dans le vectoriel** : aucun outil ne peut extraire des courbes qui n'existent pas, et le fichier .svg ne change donc ni les couleurs, ni les variantes du logo. Les valeurs des couleurs restent **mesurées par échantillonnage** (section 3).
2. **Les variantes du logo sont des images raster** (WebP) recadrées dans la charte, comme le prévoit le repli de la phase 4. Elles ne sont pas des SVG et ne sont pas redimensionnables sans perte : leur définition est celle de l'image d'origine (1 024 px de côté pour tout le logo). `svgo` n'a pas été installé : il n'aurait rien à optimiser.
3. **Les images intégrées donnent les mêmes valeurs que le JPEG** : celle du .svg est identique au JPEG ; celles du .ai et du .pdf en diffèrent de 0,98 sur 255 par canal en moyenne (conversion depuis le CMYK), et chaque zone mesurée diffère de deux niveaux au plus. Le JPEG est donc bien le même dessin, et il sert de source (il est en sRVB, sans conversion de couleurs à deviner).

Pour obtenir un vrai logo vectoriel, il faudrait le fichier d'origine du dessinateur (SVG ou AI contenant des tracés, et non une image placée dans Illustrator), faire redessiner le logo, ou en faire une vectorisation automatique (une approximation, sans les dégradés exacts, à faire valider avant tout usage).

**Décision validée (19 novembre 2026) :** le logo reste en WebP tant qu'aucun véritable fichier vectoriel n'est fourni. Si un tel fichier arrive, les variantes seront régénérées en SVG optimisé avec `svgo` (après vérification du paquet par `npm view`), puis comparées au WebP actuel.

## 3. Méthode de mesure des couleurs

Script : `scripts/brand/sample-colors.mjs` (dépendance de développement `sharp` 0.35.5, vérifiée, voir [dependencies.md](../dependencies.md)).

- Les zones sont repérées en pixels sur l'image de 1 024 × 1 024 px, contrôlées visuellement par une image de superposition.
- Seuls les pixels **intérieurs** sont retenus : un pixel et ses huit voisins doivent appartenir à la zone et avoir des couleurs proches (écart d'au plus 14 niveaux par canal). Cela écarte les bords adoucis et le bruit du JPEG.
- Zones unies (lettres, trait, fond) : médiane de tous les pixels intérieurs. Dégradés (repère, anneau, couverts) : trois zones, **sombre** (5 à 15 % de luminance), **moyenne** (45 à 55 %) et **claire** (85 à 95 %).
- Comparaison à la valeur de départ par la distance colorimétrique **ΔE 2000** (CIEDE2000). La formule est écrite sans dépendance dans `scripts/brand/lib/color.mjs` et reproduit les dix résultats de référence publiés par Sharma, Wu et Dalal (2005) à trois décimales (test `scripts/brand/__tests__/color.test.ts`).
- Règle de décision : le vectoriel l'emporte sur la mesure, qui l'emporte sur les valeurs de départ ; si l'écart avec une valeur de départ est **inférieur à 6**, la valeur de départ est conservée, sinon la mesure est retenue.

Commande : `node scripts/brand/sample-colors.mjs [--overlay image.png] [--json]`.

## 4. Résultats de la mesure

| Zone | Pixels retenus | Mesure | Valeur de départ | ΔE 2000 | Décision |
| --- | --- | --- | --- | --- | --- |
| Lettres du logotype « nearesto » | 14 220 | #073C2F | #0B4D36 (vert logotype) | 6,31 | Mesure retenue |
| Trait du contour de l'Afrique | 5 098 | #0B4D3B | #0F6B4A (vert primaire) | 10,39 | Mesure retenue |
| Corps du repère, zone moyenne | 17 521 | #094A39 (sombre #063A2E, claire #0A5943) | #0F6B4A (vert primaire) | 11,36 | Mesure retenue |
| Anneau doré, zone moyenne | 8 805 | #D1B87D (sombre #AD8E57, claire #EBD79A) | #C9A24B (or principal) | 8,15 | Mesure retenue |
| Anneau doré, zone claire | 8 805 | #EBD79A | #E0C676 (or clair) | 5,56 | **Valeur de départ conservée** |
| Couverts dorés, zone moyenne | 2 371 | #D7C085 (sombre #B39661, claire #EBD79B) | #C9A24B (or principal) | 9,87 | Mesure retenue |
| Lettres de la signature | 281 | #A88D5A | #B8963F (or signature) | 7,33 | Mesure retenue |
| Fond à l'intérieur du cadre | 11 881 | #FFFFFF | #FFFFFF | 0 | Valeur de départ conservée |
| Trait du cadre (hors logo) | 620 | #D1C08F (dégradé) | aucune | non applicable | Non utilisé |

Aucune zone n'est restée ambiguë : les zones d'un même groupe concordent (contour #0B4D3B et corps #094A39 : ΔE 0,98 ; anneau #D1B87D et couverts #D7C085 : ΔE 2,08).

### Couleurs retenues

| Couleur | Départ | Retenue | Origine |
| --- | --- | --- | --- |
| Vert primaire (contour de l'Afrique, corps du repère) | #0F6B4A | **#0B4D3B** | Mesure (contour) |
| Vert logotype | #0B4D36 | **#073C2F** | Mesure |
| Or principal (anneau, couverts) | #C9A24B | **#D1B87D** | Mesure (anneau) |
| Or clair (reflets) | #E0C676 | **#E0C676** | Départ conservé (ΔE 5,56) |
| Or signature | #B8963F | **#A88D5A** | Mesure (non utilisée dans l'interface) |
| Fond | #FFFFFF | **#FFFFFF** | Départ conservé |

### Ce que cela change par rapport aux valeurs de départ

Les valeurs de départ avaient été estimées visuellement. La mesure montre que :

- **les verts du logo sont plus sombres** : le contour et le corps du repère sont à #0B4D3B, pas à #0F6B4A. Le vert de départ #0F6B4A existe bien dans le logo, mais comme **ton clair du dégradé du repère** (environ 10 % des pixels verts du repère sont aussi clairs, jusqu'à #0B634A en moyenne dans cette tranche) ;
- **les ors sont plus pâles et moins saturés** : l'anneau est à #D1B87D, pas à #C9A24B.

L'échelle de nuances a donc été **recalée sur les valeurs mesurées** (la règle de la charte : « à ajuster selon la mesure »). Le vert 600, qui doit être « la couleur du logo », vaut #0B4D3B ; le vert 800 (logotype) vaut #073C2F ; l'ancien vert 600 #0F6B4A devient le vert 500. Effets visibles : les boutons primaires (vert 700) passent de #0C5A3E à #094435 (ΔE 7,99), les titres (vert 800) de #0B4D36 à #073C2F (ΔE 6,31). Tous les contrastes augmentent. Les nuances 50 à 300 (tons très clairs) sont celles du tableau de départ.

Autres ajustements justifiés par la règle de lisibilité (jamais par un assouplissement de la règle) :

- **Texte secondaire** : #4A5A52 donnait 6,85:1 sur la surface (#F6F8F7), sous les 7:1 exigés. Il est assombri à #46564E (7,29:1 sur la surface, 7,77:1 sur le blanc).
- **Succès** : le tableau de départ demandait « une nuance verte distincte du vert de marque ». Retenu : texte #2A5F12, fond #F2FAEB, bordure #8FCB6A, un vert à dominante jaune (ΔE 16,8 avec le vert de marque), qui réussit 7,16:1.
- **Avertissement, erreur, information** : valeurs de départ conservées, elles réussissent 7:1.

## 5. Jetons de couleur

Source des valeurs : `src/app/globals.css` (bloc `@theme`). Ce tableau est lu par un test : toute différence entre lui et le CSS fait échouer la suite. Les classes Tailwind par défaut (`bg-red-500`, etc.) n'existent pas : seuls ces jetons existent.

| Jeton | Valeur | Rôle |
| --- | --- | --- |
| `green-50` | #EBF5F0 | Fond de survol du bouton contour, fond de menu |
| `green-100` | #D1E8DD | Appui du bouton contour |
| `green-200` | #A5D1BC | Tracés décoratifs clairs |
| `green-300` | #74B598 | Décor, illustrations |
| `green-400` | #2A7F5E | Décor, illustrations |
| `green-500` | #0F6B4A | Ton clair du dégradé du repère ; pictogrammes et décor |
| `green-600` | #0B4D3B | Couleur de base du logo (contour de l’Afrique, corps du repère, mesurée) ; pictogrammes, grands éléments décoratifs, contours. Jamais pour du texte courant |
| `green-700` | #094435 | Boutons primaires et WhatsApp, liens, bouton contour, anneau de focus |
| `green-800` | #073C2F | Logotype (mesuré), titres h1 et h2, survol du bouton primaire |
| `green-900` | #052F25 | Appui du bouton primaire, fond du pied de page |
| `green-950` | #03231A | Texte du bouton secondaire |
| `gold-50` | #FBF7EA | Fond or très clair |
| `gold-100` | #F5EBC9 | Fond du badge « Sponsorisé » |
| `gold-200` | #EBD998 | Liens du pied de page au survol |
| `gold-300` | #E0C676 | Or clair (reflets, conservé) ; liens du pied de page ; anneau de focus sur fond vert foncé |
| `gold-400` | #D8BF7A | Fond du bouton secondaire, bordure du badge « Sponsorisé » |
| `gold-500` | #D1B87D | Or principal (anneau du repère, mesuré) ; filet décoratif de 2 px |
| `gold-600` | #A88D5A | Or de la signature (mesuré) ; décor |
| `gold-700` | #9A7A2C | Décor foncé |
| `gold-800` | #7A5B12 | Décor foncé |
| `gold-900` | #5C440D | Seule nuance autorisée pour du texte doré |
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

Classes d'emploi : `bg-green-700`, `text-ink`, `border-field`, `bg-success-bg`, etc. Aucune valeur arbitraire dans les composants (ni valeur entre crochets, ni code hexadécimal).

## 6. Règles d'usage

- **Boutons primaires :** fond vert 700, texte blanc en gras ; survol vert 800 ; appui vert 900.
- **Bouton secondaire (accent, un seul par écran au maximum) :** fond or 400, texte vert 950.
- **Bouton contour :** bordure vert 700, texte vert 700, fond transparent.
- **Bouton WhatsApp :** fond vert 700, texte blanc en gras, pictogramme WhatsApp blanc. Un autre vert que celui de la marque est interdit.
- **Bouton de danger :** fond `danger`, texte blanc.
- **Vert 600 (couleur du logo) :** pictogrammes, grands éléments décoratifs et contours. Jamais pour du texte courant.
- **Titres :** h1 et h2 en vert 800 sur fond blanc ; h3 et paragraphes en texte principal ; texte secondaire en texte secondaire. **Liens :** vert 700, soulignés.
- **Filet décoratif :** une ligne or 500 de 2 px sous l'en-tête et pour l'onglet actif (écho du cadre doré du logo).
- **Pied de page :** fond vert 900, texte blanc, liens or 300 soulignés.
- **Badge « Sponsorisé » :** fond or 100, bordure or 400, texte or 900.
- **Pastilles et badges de statut :** fond clair de la teinte sémantique, texte foncé, bordure et **icône distincte** (coche, triangle, croix, « i »), car le vert de succès est proche du vert de marque et l'ambre d'avertissement proche de l'or. La couleur ne porte jamais seule le sens.
- **Texte doré :** uniquement la nuance or 900, jamais sur un fond foncé ni en grand paragraphe.

## 7. Lisibilité : contrastes vérifiés

Règle : au moins **7:1** pour le texte courant (niveau AAA), **4,5:1** pour le grand texte (24 px, ou 19 px en gras) et **3:1** pour les contours et les éléments d'interface. Chaque paire ci-dessous est calculée à chaque exécution des tests (`src/components/ui/__tests__/design-tokens.test.ts`, paires déclarées dans `contrast-pairs.ts`) ; la suite échoue si l'une passe sous son seuil. Aucune paire n'a eu besoin d'un assouplissement de la règle.

| Usage | Premier plan | Fond | Rapport | Minimum | Résultat |
| --- | --- | --- | --- | --- | --- |
| Bouton primaire et bouton WhatsApp (texte blanc en gras) | `white` | `green-700` | 11,11 : 1 | 7 : 1 | Réussi |
| Bouton primaire au survol | `white` | `green-800` | 12,38 : 1 | 7 : 1 | Réussi |
| Bouton primaire à l’appui ; pied de page | `white` | `green-900` | 14,59 : 1 | 7 : 1 | Réussi |
| Bouton secondaire (accent) | `green-950` | `gold-400` | 9,25 : 1 | 7 : 1 | Réussi |
| Bouton secondaire au survol | `green-950` | `gold-300` | 9,93 : 1 | 7 : 1 | Réussi |
| Bouton secondaire à l’appui | `green-950` | `gold-500` | 8,63 : 1 | 7 : 1 | Réussi |
| Bouton contour et liens sur fond blanc | `green-700` | `white` | 11,11 : 1 | 7 : 1 | Réussi |
| Liens sur une surface | `green-700` | `surface` | 10,42 : 1 | 7 : 1 | Réussi |
| Bouton contour au survol et menu mobile | `green-700` | `green-50` | 9,98 : 1 | 7 : 1 | Réussi |
| Bouton contour à l’appui | `green-700` | `green-100` | 8,62 : 1 | 7 : 1 | Réussi |
| Bouton de danger | `white` | `danger` | 8,66 : 1 | 7 : 1 | Réussi |
| Bouton de danger au survol | `white` | `danger-hover` | 10,58 : 1 | 7 : 1 | Réussi |
| Bouton de danger à l’appui | `white` | `danger-active` | 12,68 : 1 | 7 : 1 | Réussi |
| Titres h1 et h2 | `green-800` | `white` | 12,38 : 1 | 7 : 1 | Réussi |
| Texte principal sur fond blanc | `ink` | `white` | 16,77 : 1 | 7 : 1 | Réussi |
| Texte principal sur une surface | `ink` | `surface` | 15,72 : 1 | 7 : 1 | Réussi |
| Texte secondaire sur fond blanc | `ink-muted` | `white` | 7,77 : 1 | 7 : 1 | Réussi |
| Texte secondaire sur une surface | `ink-muted` | `surface` | 7,29 : 1 | 7 : 1 | Réussi |
| Badge « Sponsorisé » | `gold-900` | `gold-100` | 7,70 : 1 | 7 : 1 | Réussi |
| Texte doré sur fond blanc | `gold-900` | `white` | 9,18 : 1 | 7 : 1 | Réussi |
| Texte doré sur fond or très clair | `gold-900` | `gold-50` | 8,56 : 1 | 7 : 1 | Réussi |
| Liens du pied de page | `gold-300` | `green-900` | 8,69 : 1 | 7 : 1 | Réussi |
| Liens du pied de page au survol | `gold-200` | `green-900` | 10,36 : 1 | 7 : 1 | Réussi |
| Message et badge de succès | `success-text` | `success-bg` | 7,16 : 1 | 7 : 1 | Réussi |
| Message et badge d’avertissement | `warning-text` | `warning-bg` | 7,21 : 1 | 7 : 1 | Réussi |
| Message et badge d’erreur | `error-text` | `error-bg` | 7,97 : 1 | 7 : 1 | Réussi |
| Message et badge d’information | `info-text` | `info-bg` | 7,62 : 1 | 7 : 1 | Réussi |
| Message d’erreur sous un champ | `error-text` | `white` | 8,66 : 1 | 7 : 1 | Réussi |
| Bordure des champs sur fond blanc | `field` | `white` | 4,42 : 1 | 3 : 1 | Réussi |
| Bordure des champs sur une surface | `field` | `surface` | 4,14 : 1 | 3 : 1 | Réussi |
| Bordure du bouton contour et anneau de focus | `green-700` | `white` | 11,11 : 1 | 3 : 1 | Réussi |
| Anneau de focus sur fond vert foncé | `gold-300` | `green-900` | 8,69 : 1 | 3 : 1 | Réussi |
| Bordure d’un champ en erreur | `error-text` | `white` | 8,66 : 1 | 3 : 1 | Réussi |
| Pictogrammes secondaires (afficher le mot de passe, flèche de liste) | `ink-muted` | `white` | 7,77 : 1 | 3 : 1 | Réussi |

Exemptions assumées : les bordures **décoratives** (cartes, séparateurs, bordure du badge « Sponsorisé », filet or) ne sont pas des éléments interactifs et n'ont pas à atteindre 3:1 ; le sens y est porté par le texte et l'icône. Le texte d'un bouton désactivé est exempté par les règles d'accessibilité, mais reste lisible.

## 8. Typographie, rayons, bordures et ombres

### Typographie (mobile d'abord, légèreté maximale)

- **Pile de polices système**, aucun téléchargement : `system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, 'Noto Sans', sans-serif`. Le logotype de la marque est une image, pas une police. Aucune police auto-hébergée n'est ajoutée sans votre accord. La police arabe est traitée avec la traduction complète.
- **Deux graisses seulement : 400 et 700.** La classe `font-semibold` (demandée pour h2 et h3) est donc alignée sur 700 : la hiérarchie vient de la taille et de la couleur.
- **Échelle fixe :**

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
| Image en tête de carte | La carte rogne ses enfants (`overflow-hidden`) : l'image épouse le rayon de la carte |
| Avatars et pastilles | `rounded-full` |
| Ombre | Une seule, `shadow-sm`, très légère |

Aucune autre valeur de rayon ni d'ombre n'existe dans le CSS.

### Images : le composant `AppImage`

Un seul composant (`src/components/ui/AppImage.tsx`, fondé sur `next/image`) impose : ratios fixes **4:3** (cartes de restaurants), **1:1** (plats) et **16:9** (bannières) ; `object-cover` ; rayon cohérent ; dimensions réservées (aucun décalage de mise en page) ; chargement différé, sauf l'image principale de la première vue ; espace réservé de couleur neutre ; texte alternatif **obligatoire** (ou `decorative` déclaré explicitement). Seules les images locales et celles du stockage public de notre projet Supabase sont autorisées (liste blanche dans `next.config.ts`, tirée de `NEXT_PUBLIC_SUPABASE_URL`).

## 9. Logo

### Variantes

Fichiers produits par `scripts/brand/build-logo.mjs` à partir de `charte-graphique.jpg`, dans `src/components/brand/assets/`. Aucun fichier source brut n'est copié dans `public/` ni dans le bundle.

| Variante | Fichier | Contenu | Dimensions | Poids | Plafond |
| --- | --- | --- | --- | --- | --- |
| Complète | `logo-full.webp` | Repère, contour de l'Afrique, logotype. Sans cadre, ombre ni signature | 400 × 411 px | 11,5 Ko | 15 Ko |
| Icône | `logo-icon.webp` | Repère et couverts seuls (contour de l'Afrique retiré par masque) | 169 × 240 px | 4,0 Ko | 12 Ko |
| Horizontale | `logo-horizontal.webp` | Icône et logotype côte à côte | 301 × 96 px | 4,0 Ko | 12 Ko |
| Monochrome blanche | `logo-white.webp` | Variante horizontale blanche, transparente, pour fonds foncés | 301 × 96 px | 1,7 Ko | 8 Ko |

Chaque variante est utilisée par le composant `src/components/brand/Logo.tsx` (variantes `full`, `horizontal`, `icon`, `white`) : texte alternatif « Nearesto », dimensions réservées, largeur automatique (jamais déformé), jamais recoloré, **jamais inversé en arabe** (le logotype latin garde son sens). Le logo est toujours rendu par ce composant.

### Fidélité à la charte (mesurée)

- **Logo complet** comparé au recadrage de la charte à la même taille : écart moyen **1,14 sur 255** par canal ; **0,03 %** des pixels diffèrent de plus de 24 niveaux (principalement sur les arêtes, dues au codage WebP). Planche côte à côte (référence, variante, différence amplifiée huit fois) : `docs/brand/fidelite-logo.jpg`.
- **Icône et variantes dérivées** : composées à partir des mêmes pixels de la charte (recadrage, masque du repère, mise à l'échelle). Le masque retire le contour de l'Afrique (traits fins) et les fragments isolés, et garde le repère et les couverts ; il a été contrôlé visuellement. Une variante dérivée n'est donc pas une copie pixel à pixel de la charte : elle en reprend les pixels, sans retouche de couleur.
- **Aucune simplification de dégradé n'a été nécessaire** : toutes les variantes sont sous 15 Ko, donc aucune perte de fidélité n'est à signaler au titre du plafond de poids. La limite réelle est la définition de l'image d'origine (voir la section 2).

### Non-régression

- **Test visuel** (`src/components/brand/__tests__/logo-assets.test.ts`) : chaque variante est comparée à une image de référence versionnée (`__tests__/golden/`), avec une tolérance définie : même taille, écart moyen d'au plus **1** niveau par canal, et au plus **0,5 %** de pixels écartés de plus de 24 niveaux. Un changement volontaire se valide avec `node scripts/brand/build-logo.mjs --update-golden`.
- **Poids** : plafonds par variante (tableau ci-dessus), 6 Ko pour le favicon, 12 Ko pour l'icône Apple, 14 Ko et 48 Ko pour les icônes de PWA de 192 et 512 px, 40 Ko pour l'icône masquable, 60 Ko pour l'image Open Graph.
- **Reproductibilité** : `node scripts/brand/build-logo.mjs --check` régénère tout et compare aux fichiers versionnés.

### Signature anglaise

**La signature « RESTAURANT MAPS & GEOLOCATION » ne figure jamais dans l'interface, ni dans l'en-tête** (décision validée). Aucune variante du logo ne la contient, et des tests vérifient que l'en-tête et le pied de page ne l'affichent pas.

### Règles d'usage

- **Zone de protection :** laisser autour du logo une marge libre d'au moins **un quart de sa hauteur** (par exemple 10 px autour d'un logo horizontal de 40 px). Aucun texte, aucune image ni aucun bord de page dans cette zone.
- **Tailles minimales :** icône de **32 px de haut** au moins (`h-8`) ; logo horizontal de 32 px de haut au moins, 40 px (`h-10`) dans l'en-tête ; logo complet de 128 px de haut (`h-32`) dans les grandes présentations. Le composant n'offre pas de taille inférieure.
- **Fonds :** les variantes colorées se posent sur fond **blanc** (ou une surface très claire). La variante blanche se pose sur un fond vert 900 (jamais sur un fond clair).
- **Usages interdits :** recolorer le logo, l'étirer ou le déformer, le faire pivoter, le mettre en transparence ou sous filtre, le poser sur un fond chargé ou une photo, le reconstituer dans une police, ajouter une ombre ou un cadre, afficher la signature anglaise.

## 10. Icônes de l'application et image de partage

Générées par `scripts/brand/build-logo.mjs` à partir de l'icône (repère et couverts), optimisées en poids (PNG à palette, JPEG optimisé).

| Fichier | Usage | Taille |
| --- | --- | --- |
| `src/app/icon.png` | Favicon, fond transparent | 64 × 64 px |
| `src/app/apple-icon.png` | Icône Apple, fond blanc | 180 × 180 px |
| `public/icons/icon-192.png` | Icône de PWA | 192 × 192 px |
| `public/icons/icon-512.png` | Icône de PWA | 512 × 512 px |
| `public/icons/icon-maskable-512.png` | Icône masquable de PWA (repère dans les 60 % centraux) | 512 × 512 px |
| `src/app/opengraph-image.jpg` | Image de partage par défaut : logo complet centré sur fond blanc, filet or en bas | 1 200 × 630 px |

Les icônes de PWA sont préparées dès maintenant ; la PWA elle-même est traitée au prompt 25.

### Pictogrammes de l'interface

Jeu interne de 25 pictogrammes SVG (`src/components/ui/icon-data.ts`, généré par `scripts/brand/generate-icons.mjs`), à partir de Lucide (licence ISC) et, pour WhatsApp, de Simple Icons (licence CC0) : WhatsApp, téléphone, position, menu, restaurant, couverts, horloge, panier, utilisateur, déconnexion, paramètres, alerte, succès, erreur, aide, information, flèches, fermer, validation, afficher et masquer, plus, chargement. Les pictogrammes directionnels (flèches, déconnexion) sont **inversés en droite à gauche**. Chaque action importante est accompagnée d'un pictogramme universel, pour rester compréhensible sans lire. Les avis de licence figurent en tête du fichier généré.

## 11. Accessibilité

- Anneau de focus visible : vert 700 avec décalage de 2 px sur fond clair, or 300 sur fond vert foncé.
- Cibles tactiles de **48 px** au moins (boutons, champs, liens de navigation, cases à cocher).
- Libellés associés aux champs, messages d'erreur reliés au champ par `aria-describedby`, erreur annoncée aux lecteurs d'écran, icône d'accompagnement.
- Navigation entièrement possible au clavier ; fenêtre modale fondée sur l'élément natif `<dialog>` (piège à focus, touche Échap, retour du focus).
- Respect de `prefers-reduced-motion` : animations et transitions supprimées.
- Aucun thème sombre dans cette version.

## 12. Reproduire et vérifier

```bash
node scripts/brand/sample-colors.mjs --overlay controle.png   # mesure des couleurs de la charte
node scripts/brand/build-logo.mjs                            # génère le logo, les icônes et l'image Open Graph
node scripts/brand/build-logo.mjs --check                    # vérifie que les fichiers versionnés sont à jour
node scripts/brand/build-logo.mjs --update-golden            # met à jour les images de référence des tests
npm test                                                     # contrastes, jetons, logo, composants
```
