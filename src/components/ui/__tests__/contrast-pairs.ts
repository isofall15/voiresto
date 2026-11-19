/**
 * Paires texte/fond (ou contour/fond) déclarées par les règles d'usage de la charte
 * (docs/brand/charte.md). Le test des jetons (design-tokens.test.ts) calcule le rapport de contraste
 * de chacune à partir des valeurs de src/app/globals.css et échoue sous le seuil de sa catégorie :
 *  - texte courant : 7:1 (niveau AAA) ;
 *  - grand texte (24 px, ou 19 px en gras) : 4,5:1 ;
 *  - éléments d'interface et contours : 3:1.
 * Les noms sont ceux des jetons de couleur (--color-<nom>).
 */
export type ContrastKind = 'texte' | 'grand texte' | 'interface';

export type ContrastPair = {
  readonly foreground: string;
  readonly background: string;
  readonly kind: ContrastKind;
  readonly usage: string;
};

export const MINIMUM_RATIO: Record<ContrastKind, number> = {
  texte: 7,
  'grand texte': 4.5,
  interface: 3,
};

export const contrastPairs: readonly ContrastPair[] = [
  // Boutons et liens
  {
    foreground: 'white',
    background: 'green-700',
    kind: 'texte',
    usage: 'Bouton primaire et bouton WhatsApp (texte blanc en gras)',
  },
  {
    foreground: 'white',
    background: 'green-800',
    kind: 'texte',
    usage: 'Bouton primaire au survol',
  },
  {
    foreground: 'white',
    background: 'green-900',
    kind: 'texte',
    usage: 'Bouton primaire à l’appui ; pied de page',
  },
  {
    foreground: 'green-950',
    background: 'gold-400',
    kind: 'texte',
    usage: 'Bouton secondaire (accent)',
  },
  {
    foreground: 'green-950',
    background: 'gold-300',
    kind: 'texte',
    usage: 'Bouton secondaire au survol',
  },
  {
    foreground: 'green-950',
    background: 'gold-500',
    kind: 'texte',
    usage: 'Bouton secondaire à l’appui',
  },
  {
    foreground: 'green-700',
    background: 'white',
    kind: 'texte',
    usage: 'Bouton contour et liens sur fond blanc',
  },
  { foreground: 'green-700', background: 'surface', kind: 'texte', usage: 'Liens sur une surface' },
  {
    foreground: 'green-700',
    background: 'green-50',
    kind: 'texte',
    usage: 'Bouton contour au survol et menu mobile',
  },
  {
    foreground: 'green-700',
    background: 'green-100',
    kind: 'texte',
    usage: 'Bouton contour à l’appui',
  },
  { foreground: 'white', background: 'danger', kind: 'texte', usage: 'Bouton de danger' },
  {
    foreground: 'white',
    background: 'danger-hover',
    kind: 'texte',
    usage: 'Bouton de danger au survol',
  },
  {
    foreground: 'white',
    background: 'danger-active',
    kind: 'texte',
    usage: 'Bouton de danger à l’appui',
  },
  // Titres et textes
  { foreground: 'green-800', background: 'white', kind: 'texte', usage: 'Titres h1 et h2' },
  {
    foreground: 'ink',
    background: 'white',
    kind: 'texte',
    usage: 'Texte principal sur fond blanc',
  },
  {
    foreground: 'ink',
    background: 'surface',
    kind: 'texte',
    usage: 'Texte principal sur une surface',
  },
  {
    foreground: 'ink-muted',
    background: 'white',
    kind: 'texte',
    usage: 'Texte secondaire sur fond blanc',
  },
  {
    foreground: 'ink-muted',
    background: 'surface',
    kind: 'texte',
    usage: 'Texte secondaire sur une surface',
  },
  // Or : seule la nuance 900 sert de texte doré
  { foreground: 'gold-900', background: 'gold-100', kind: 'texte', usage: 'Badge « Sponsorisé »' },
  {
    foreground: 'gold-900',
    background: 'white',
    kind: 'texte',
    usage: 'Texte doré sur fond blanc',
  },
  {
    foreground: 'gold-900',
    background: 'gold-50',
    kind: 'texte',
    usage: 'Texte doré sur fond or très clair',
  },
  // Pied de page
  {
    foreground: 'gold-300',
    background: 'green-900',
    kind: 'texte',
    usage: 'Liens du pied de page',
  },
  {
    foreground: 'gold-200',
    background: 'green-900',
    kind: 'texte',
    usage: 'Liens du pied de page au survol',
  },
  // Sémantique : texte foncé sur fond clair de la teinte
  {
    foreground: 'success-text',
    background: 'success-bg',
    kind: 'texte',
    usage: 'Message et badge de succès',
  },
  {
    foreground: 'warning-text',
    background: 'warning-bg',
    kind: 'texte',
    usage: 'Message et badge d’avertissement',
  },
  {
    foreground: 'error-text',
    background: 'error-bg',
    kind: 'texte',
    usage: 'Message et badge d’erreur',
  },
  {
    foreground: 'info-text',
    background: 'info-bg',
    kind: 'texte',
    usage: 'Message et badge d’information',
  },
  {
    foreground: 'error-text',
    background: 'white',
    kind: 'texte',
    usage: 'Message d’erreur sous un champ',
  },
  // Contours et éléments d'interface (3:1)
  {
    foreground: 'field',
    background: 'white',
    kind: 'interface',
    usage: 'Bordure des champs sur fond blanc',
  },
  {
    foreground: 'field',
    background: 'surface',
    kind: 'interface',
    usage: 'Bordure des champs sur une surface',
  },
  {
    foreground: 'green-700',
    background: 'white',
    kind: 'interface',
    usage: 'Bordure du bouton contour et anneau de focus',
  },
  {
    foreground: 'gold-300',
    background: 'green-900',
    kind: 'interface',
    usage: 'Anneau de focus sur fond vert foncé',
  },
  {
    foreground: 'error-text',
    background: 'white',
    kind: 'interface',
    usage: 'Bordure d’un champ en erreur',
  },
  {
    foreground: 'ink-muted',
    background: 'white',
    kind: 'interface',
    usage: 'Pictogrammes secondaires (afficher le mot de passe, flèche de liste)',
  },
];
