import { describe, expect, it } from 'vitest';
import { RICH_TEXT_MAX_LENGTH, parseInline, parseRichText } from '../rich-text';

const bold = (text: string) => ({ text, bold: true });
const plain = (text: string) => ({ text, bold: false });

describe('parseInline : gras entre astérisques', () => {
  it('reconnaît *gras* et **gras**', () => {
    expect(parseInline('un *plat* du jour')).toEqual([plain('un '), bold('plat'), plain(' du jour')]);
    expect(parseInline('un **plat** du jour')).toEqual([plain('un '), bold('plat'), plain(' du jour')]);
    expect(parseInline('*riz au poisson*')).toEqual([bold('riz au poisson')]);
  });

  it('plusieurs passages en gras sur une ligne', () => {
    expect(parseInline('*a* et *b*')).toEqual([bold('a'), plain(' et '), bold('b')]);
  });

  it('un astérisque seul, collé à une espace ou sans fermeture reste du texte', () => {
    expect(parseInline('2 * 3 * 4')).toEqual([plain('2 * 3 * 4')]);
    expect(parseInline('prix * à voir')).toEqual([plain('prix * à voir')]);
    expect(parseInline('* pas de gras *')).toEqual([plain('* pas de gras *')]);
    expect(parseInline('texte *ouvert')).toEqual([plain('texte *ouvert')]);
    expect(parseInline('**')).toEqual([plain('**')]);
  });

  it('ne produit jamais de morceau vide', () => {
    for (const line of ['', '*a*', 'a*b*c', '**x**', ' *y* ']) {
      for (const part of parseInline(line)) expect(part.text.length).toBeGreaterThan(0);
    }
  });
});

describe('parseRichText : paragraphes, retours à la ligne et listes', () => {
  it('un texte vide ou fait d’espaces ne donne aucun bloc', () => {
    expect(parseRichText('')).toEqual([]);
    expect(parseRichText('  \n \n')).toEqual([]);
  });

  it('retour à la ligne : une ligne de plus dans le même paragraphe ; ligne vide : nouveau paragraphe', () => {
    expect(parseRichText('Ligne 1\nLigne 2\n\nAutre paragraphe')).toEqual([
      { type: 'paragraph', lines: [[plain('Ligne 1')], [plain('Ligne 2')]] },
      { type: 'paragraph', lines: [[plain('Autre paragraphe')]] },
    ]);
  });

  it('les fins de ligne Windows et Mac sont comprises', () => {
    expect(parseRichText('a\r\nb\rc')).toEqual([{ type: 'paragraph', lines: [[plain('a')], [plain('b')], [plain('c')]] }]);
  });

  it('une liste : lignes qui commencent par un tiret', () => {
    expect(parseRichText('- riz\n- *poisson* frit\n  -  sauce')).toEqual([
      { type: 'list', items: [[plain('riz')], [bold('poisson'), plain(' frit')], [plain('sauce')]] },
    ]);
  });

  it('un texte avant et après une liste : trois blocs', () => {
    expect(parseRichText('Au menu :\n- riz\n- poisson\nBon appétit')).toEqual([
      { type: 'paragraph', lines: [[plain('Au menu :')]] },
      { type: 'list', items: [[plain('riz')], [plain('poisson')]] },
      { type: 'paragraph', lines: [[plain('Bon appétit')]] },
    ]);
  });

  it('un tiret sans espace (« -riz », « 5-6 ») n’est pas une liste', () => {
    expect(parseRichText('-riz')).toEqual([{ type: 'paragraph', lines: [[plain('-riz')]] }]);
    expect(parseRichText('5-6 pièces')).toEqual([{ type: 'paragraph', lines: [[plain('5-6 pièces')]] }]);
  });

  it('un tiret seul n’est pas un élément de liste', () => {
    expect(parseRichText('-')).toEqual([{ type: 'paragraph', lines: [[plain('-')]] }]);
  });

  it('un texte démesuré est coupé avant tout traitement', () => {
    const blocks = parseRichText('a'.repeat(RICH_TEXT_MAX_LENGTH * 3));
    const total = blocks.flatMap((block) => (block.type === 'paragraph' ? block.lines.flat() : block.items.flat()));

    expect(total.map((part) => part.text).join('').length).toBe(RICH_TEXT_MAX_LENGTH);
  });
});

describe('parseRichText : le HTML n’est jamais interprété (ce sont des textes)', () => {
  const attacks = [
    '<script>alert(1)</script>',
    '<img src=x onerror=alert(1)>',
    '<b onclick="alert(1)">gras</b>',
    '[cliquez](javascript:alert(1))',
    '<a href="javascript:alert(1)">lien</a>',
    '<style>body{display:none}</style>',
    '<div style="position:fixed;inset:0">',
    '&lt;script&gt;alert(1)&lt;/script&gt;',
    '<svg onload=alert(1)>',
    '<iframe src="https://exemple.test"></iframe>',
    'javascript:alert(1)',
    '*<script>alert(1)</script>*',
    '- <img src=x onerror=alert(1)>',
  ];

  it.each(attacks)('« %s » est conservé tel quel comme TEXTE, sans structure supplémentaire', (attack) => {
    const blocks = parseRichText(attack);
    const text = blocks
      .flatMap((block) => (block.type === 'paragraph' ? block.lines.flat() : block.items.flat()))
      .map((part) => part.text)
      .join('');

    // Aucun type de bloc ni de morceau en dehors de ceux prévus : le convertisseur ne sait produire que du texte.
    for (const block of blocks) expect(['paragraph', 'list']).toContain(block.type);
    // Le texte d'origine est intact (hors marques de gras et de liste) : rien n'est retiré ni transformé en balise.
    expect(text.replace(/\*/g, '').replace(/^-\s+/, '')).toBe(attack.replace(/\*/g, '').replace(/^-\s+/, ''));
  });
});
