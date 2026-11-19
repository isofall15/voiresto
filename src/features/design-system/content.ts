/**
 * Textes et listes de la page de démonstration du design system (/[locale]/design-system).
 *
 * Cette page n'existe qu'en développement (404 en production) et s'adresse aux développeurs : ses textes
 * sont donc rédigés ici, en français, et non dans src/messages. Rien de ce fichier n'est servi aux
 * visiteurs. Les classes Tailwind sont écrites en entier pour que le compilateur les détecte ; le test
 * de la page vérifie que chaque jeton de src/app/globals.css y figure.
 * Espace insécable : «   » avant « : », « ? », « ! » et dans les guillemets français.
 */

export type Swatch = {
  /** Nom du jeton de couleur, sans le préfixe « --color- ». */
  name: string;
  /** Classe de fond correspondante. */
  className: string;
};

export const greenScale: readonly Swatch[] = [
  { name: 'green-50', className: 'bg-green-50' },
  { name: 'green-100', className: 'bg-green-100' },
  { name: 'green-200', className: 'bg-green-200' },
  { name: 'green-300', className: 'bg-green-300' },
  { name: 'green-400', className: 'bg-green-400' },
  { name: 'green-500', className: 'bg-green-500' },
  { name: 'green-600', className: 'bg-green-600' },
  { name: 'green-700', className: 'bg-green-700' },
  { name: 'green-800', className: 'bg-green-800' },
  { name: 'green-900', className: 'bg-green-900' },
  { name: 'green-950', className: 'bg-green-950' },
];

export const goldScale: readonly Swatch[] = [
  { name: 'gold-50', className: 'bg-gold-50' },
  { name: 'gold-100', className: 'bg-gold-100' },
  { name: 'gold-200', className: 'bg-gold-200' },
  { name: 'gold-300', className: 'bg-gold-300' },
  { name: 'gold-400', className: 'bg-gold-400' },
  { name: 'gold-500', className: 'bg-gold-500' },
  { name: 'gold-600', className: 'bg-gold-600' },
  { name: 'gold-700', className: 'bg-gold-700' },
  { name: 'gold-800', className: 'bg-gold-800' },
  { name: 'gold-900', className: 'bg-gold-900' },
];

export const neutralTokens: readonly Swatch[] = [
  { name: 'white', className: 'bg-white' },
  { name: 'surface', className: 'bg-surface' },
  { name: 'ink', className: 'bg-ink' },
  { name: 'ink-muted', className: 'bg-ink-muted' },
  { name: 'line', className: 'bg-line' },
  { name: 'field', className: 'bg-field' },
];

export const semanticTokens: readonly Swatch[] = [
  { name: 'success-text', className: 'bg-success-text' },
  { name: 'success-bg', className: 'bg-success-bg' },
  { name: 'success-border', className: 'bg-success-border' },
  { name: 'warning-text', className: 'bg-warning-text' },
  { name: 'warning-bg', className: 'bg-warning-bg' },
  { name: 'warning-border', className: 'bg-warning-border' },
  { name: 'error-text', className: 'bg-error-text' },
  { name: 'error-bg', className: 'bg-error-bg' },
  { name: 'error-border', className: 'bg-error-border' },
  { name: 'info-text', className: 'bg-info-text' },
  { name: 'info-bg', className: 'bg-info-bg' },
  { name: 'info-border', className: 'bg-info-border' },
  { name: 'danger', className: 'bg-danger' },
  { name: 'danger-hover', className: 'bg-danger-hover' },
  { name: 'danger-active', className: 'bg-danger-active' },
];

/** Échelle typographique : classe Tailwind, taille réelle et usage. */
export const textSizes = [
  { className: 'text-sm', size: '14 px', usage: 'Aides, étiquettes, texte secondaire' },
  { className: 'text-base', size: '16 px', usage: 'Texte courant' },
  { className: 'text-lg', size: '18 px', usage: 'Titres de niveau 3' },
  { className: 'text-xl', size: '20 px', usage: 'Titres de niveau 2 sur mobile' },
  { className: 'text-2xl', size: '24 px', usage: 'Titres de niveau 1 sur mobile' },
  { className: 'text-4xl', size: '36 px', usage: 'Titres de niveau 1 sur ordinateur' },
] as const;

export const radiusSamples = [
  { className: 'rounded-lg', name: 'rounded-lg', usage: 'Boutons, champs, images' },
  { className: 'rounded-xl', name: 'rounded-xl', usage: 'Cartes et fenêtres' },
  { className: 'rounded-full', name: 'rounded-full', usage: 'Pastilles et badges' },
] as const;

export const content = {
  pageTitle: 'Design system Nearesto',
  pageIntro:
    'Page de démonstration réservée au développement : elle réunit la palette, la typographie, les rayons, les composants et le logo. En production, cette adresse renvoie une erreur 404.',

  palette: {
    title: 'Palette',
    intro:
      'Les couleurs viennent du logo, mesurées dans docs/brand/charte.md. Aucune autre couleur n’est autorisée dans les composants.',
    green: 'Vert (couleur primaire)',
    gold: 'Or (couleur secondaire, jamais en texte courant)',
    neutral: 'Neutres',
    semantic: 'Messages et danger',
  },

  typography: {
    title: 'Typographie',
    intro: 'Police du système (aucun téléchargement), deux graisses : 400 et 700.',
    h1: 'Titre de niveau 1',
    h2: 'Titre de niveau 2',
    h3: 'Titre de niveau 3',
    body: 'Texte courant, lisible en plein soleil : le contraste est d’au moins 7 : 1.',
    muted: 'Texte secondaire, plus discret mais toujours lisible.',
    regular: 'Graisse 400',
    bold: 'Graisse 700',
    scale: 'Échelle des tailles',
  },

  radii: {
    title: 'Rayons et ombre',
    shadow: 'Ombre unique (shadow-sm)',
  },

  buttons: {
    title: 'Boutons',
    intro: 'Cibles d’au moins 48 px de haut. Le bouton principal est vert 700 à texte blanc.',
    primary: 'Principal',
    secondary: 'Secondaire',
    outline: 'Contour',
    danger: 'Supprimer',
    whatsapp: 'WhatsApp',
    disabled: 'Désactivé',
    loading: 'Enregistrer',
    loadingLabel: 'Enregistrement en cours',
    withIcon: 'Appeler',
    link: 'Lien en bouton',
    fullWidth: 'Pleine largeur',
  },

  fields: {
    title: 'Champs de formulaire',
    intro:
      'Chaque champ a une étiquette visible, une aide facultative et un message d’erreur doublé d’un pictogramme.',
    name: 'Nom du restaurant',
    nameHint: 'Tel qu’il apparaît sur la carte.',
    phone: 'Téléphone',
    phoneError: 'Le numéro semble incomplet.',
    password: 'Mot de passe',
    showPassword: 'Afficher le mot de passe',
    hidePassword: 'Masquer le mot de passe',
    otp: 'Code reçu par SMS',
    otpHint: 'Six chiffres.',
    country: 'Pays',
    countries: ['Sénégal', 'Côte d’Ivoire', 'Cameroun'],
    description: 'Description',
    accept: 'J’accepte les conditions d’utilisation',
  },

  feedback: {
    title: 'Retours à l’utilisateur',
    intro: 'La couleur ne porte jamais seule le sens : un pictogramme l’accompagne toujours.',
    success: 'Succès',
    successText: 'Votre fiche a été enregistrée.',
    warning: 'Attention',
    warningText: 'Vos horaires ne sont pas à jour.',
    error: 'Erreur',
    errorText: 'La fiche n’a pas pu être enregistrée.',
    info: 'Information',
    infoText: 'Les menus sont vérifiés chaque semaine.',
    badges: 'Badges de statut',
    sponsored: 'Sponsorisé',
    spinner: 'Chargement en cours',
    skeleton: 'Squelette de chargement',
  },

  cards: {
    title: 'Cartes et images',
    intro:
      'Un seul composant d’image (AppImage) impose trois rapports : carte 4:3, plat 1:1, bannière 16:9.',
    card: 'Carte 4:3',
    dish: 'Plat 1:1',
    banner: 'Bannière 16:9',
    alt: 'Image de démonstration',
    restaurantName: 'Chez Awa',
    restaurantInfo: 'Cuisine sénégalaise · Dakar',
  },

  icons: {
    title: 'Pictogrammes',
    intro: 'Pictogrammes universels, au trait de 2 px. Les flèches se retournent en arabe.',
  },

  modal: {
    title: 'Fenêtre modale',
    intro: 'Élément <dialog> natif : focus piégé, fermeture par la touche Échap.',
    open: 'Ouvrir la fenêtre',
    heading: 'Supprimer cette fiche ?',
    body: 'Cette action est définitive.',
    close: 'Fermer',
  },

  logo: {
    title: 'Logo',
    intro: 'Toujours rendu par le composant Logo, sans déformation ni changement de couleur.',
    full: 'Logo complet',
    icon: 'Icône seule',
    horizontal: 'Horizontal (en-tête)',
    white: 'Blanc monochrome (fond vert 900)',
    sizes: 'Tailles',
  },

  layout: {
    title: 'Mise en page',
    intro:
      'L’en-tête (filet or de 2 px), le pied de page (fond vert 900) et la navigation mobile de cette page sont les vrais composants du site.',
  },
} as const;
