/**
 * Mise en forme AUTOMATIQUE d'un texte simple (description d'un menu), sans HTML ni CSS ni bibliothèque : le restaurateur écrit
 * du texte ordinaire, le convertisseur reconnaît seulement trois choses.
 *
 *  - un retour à la ligne : saut de ligne dans le paragraphe ; une ligne vide sépare deux paragraphes ;
 *  - une ligne qui commence par « - » : élément d'une liste ;
 *  - un mot ou un groupe de mots entre astérisques (`*gras*`, ou `**gras**`) : gras.
 *
 * Le résultat est une STRUCTURE (blocs et morceaux de texte), jamais du HTML : le composant `RichDescription` la dessine avec des
 * éléments React dont le contenu est toujours du texte (échappé par React). Aucune balise, aucun attribut, aucun lien n'est
 * interprété : `<script>`, `<b onclick=…>` ou `[x](javascript:…)` s'affichent tels quels, comme du texte inoffensif. Module PUR,
 * sans dépendance (le navigateur et le serveur l'importent).
 */

export type RichInline = { text: string; bold: boolean };

export type RichBlock =
  | { type: 'paragraph'; lines: RichInline[][] }
  | { type: 'list'; items: RichInline[][] };

/** Longueur maximale traitée : une description fait 1 000 caractères au plus (base) ; au-delà, le texte est coupé, jamais traité. */
export const RICH_TEXT_MAX_LENGTH = 5000;

// Gras : `**mot**` ou `*mot*`. L'astérisque ouvrant est suivi d'un caractère visible et le fermant précédé d'un caractère visible :
// « 2 * 3 * 4 » reste du texte. Le contenu ne contient pas d'astérisque.
const BOLD = /\*\*(\S(?:[^*]*?\S)?)\*\*|\*(\S(?:[^*]*?\S)?)\*/g;
const LIST_ITEM = /^\s*-\s+(.*\S)\s*$/;

/** Découpe une ligne en morceaux de texte, gras ou non. Aucun morceau n'est vide. */
export function parseInline(line: string): RichInline[] {
  const parts: RichInline[] = [];
  let last = 0;
  for (const match of line.matchAll(BOLD)) {
    const start = match.index ?? 0;
    if (start > last) parts.push({ text: line.slice(last, start), bold: false });
    parts.push({ text: match[1] ?? match[2] ?? '', bold: true });
    last = start + match[0].length;
  }
  if (last < line.length) parts.push({ text: line.slice(last), bold: false });
  return parts.filter((part) => part.text.length > 0);
}

/** Convertit un texte simple en blocs (paragraphes et listes). Un texte vide donne aucun bloc. */
export function parseRichText(source: string): RichBlock[] {
  const lines = source.slice(0, RICH_TEXT_MAX_LENGTH).replace(/\r\n?/g, '\n').split('\n');
  const blocks: RichBlock[] = [];
  let paragraph: RichInline[][] | null = null;
  let list: RichInline[][] | null = null;

  const closeParagraph = () => {
    if (paragraph && paragraph.length > 0) blocks.push({ type: 'paragraph', lines: paragraph });
    paragraph = null;
  };
  const closeList = () => {
    if (list && list.length > 0) blocks.push({ type: 'list', items: list });
    list = null;
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (line === '') {
      closeParagraph();
      closeList();
      continue;
    }
    const item = LIST_ITEM.exec(raw);
    if (item) {
      closeParagraph();
      list ??= [];
      list.push(parseInline(item[1] ?? ''));
      continue;
    }
    closeList();
    paragraph ??= [];
    paragraph.push(parseInline(line));
  }
  closeParagraph();
  closeList();
  return blocks;
}
