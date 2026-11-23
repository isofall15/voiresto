// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { RichDescription } from '../RichDescription';
import { expectNoA11yViolations } from './axe';

afterEach(cleanup);

/** Éléments autorisés dans le rendu : rien d'autre ne peut venir d'un texte. */
const ALLOWED = new Set(['DIV', 'P', 'BR', 'UL', 'LI', 'STRONG']);

function tagsOf(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll('*')).map((node) => node.tagName);
}

describe('RichDescription : rendu élégant', () => {
  it('paragraphes, retours à la ligne, liste à puces et gras', () => {
    const { container } = render(
      <RichDescription text={'Plat du jour : *thiéboudienne*\nservi chaud\n\n- riz\n- poisson\n\nBon appétit'} />,
    );

    expect(container.querySelectorAll('p')).toHaveLength(2);
    expect(container.querySelectorAll('br')).toHaveLength(1);
    expect(Array.from(container.querySelectorAll('li')).map((item) => item.textContent)).toEqual(['riz', 'poisson']);
    expect(container.querySelector('strong')?.textContent).toBe('thiéboudienne');
    expect(container.querySelectorAll('ul')).toHaveLength(1);
  });

  it('un texte vide ne dessine rien', () => {
    const { container } = render(<RichDescription text={'   '} />);

    expect(container.innerHTML).toBe('');
  });

  it('est accessible', async () => {
    const { container } = render(<RichDescription text={'*Entrée*\n- salade\n- avocat'} />);

    await expectNoA11yViolations(container);
  });
});

describe('RichDescription : AUCUNE injection HTML ni CSS possible', () => {
  const attacks = [
    '<script>window.__xss = 1</script>',
    '<img src=x onerror="window.__xss = 1">',
    '<b onclick="window.__xss = 1">gras</b>',
    '[cliquez ici](javascript:window.__xss=1)',
    '<a href="javascript:window.__xss=1">lien</a>',
    '<style>body { display: none }</style>',
    '<div style="position: fixed; inset: 0; background: red">',
    '<svg onload="window.__xss = 1"></svg>',
    '<iframe src="https://exemple.test"></iframe>',
    '<form action="https://exemple.test"><input name="x"></form>',
    '*<script>window.__xss = 1</script>*',
    '**<img src=x onerror=window.__xss=1>**',
    '- <img src=x onerror=window.__xss=1>',
    '"><script>window.__xss = 1</script>',
    "'; alert(1); //",
    '{{constructor.constructor("alert(1)")()}}',
    '${window.__xss}',
  ];

  it.each(attacks)('« %s » s’affiche comme du texte : aucun élément ni attribut venant du texte', (attack) => {
    (window as unknown as { __xss?: number }).__xss = undefined;
    const { container } = render(<RichDescription text={attack} />);

    // Seuls les éléments du composant existent, jamais une balise écrite dans le texte.
    for (const tag of tagsOf(container)) expect(ALLOWED.has(tag), `balise inattendue ${tag}`).toBe(true);
    // Aucun attribut hors « class » : ni style, ni gestionnaire d'événement, ni lien.
    for (const node of Array.from(container.querySelectorAll('*'))) {
      expect(node.getAttributeNames().filter((name) => name !== 'class')).toEqual([]);
    }
    expect(container.querySelector('a, script, img, iframe, style, svg, form, input')).toBeNull();
    expect((window as unknown as { __xss?: number }).__xss).toBeUndefined();
  });

  it.each(attacks)('« %s » : le HTML produit contient le texte ÉCHAPPÉ, jamais la balise', (attack) => {
    const html = renderToStaticMarkup(<RichDescription text={attack} />);

    // Chaque balise du HTML produit est une balise du composant, sans autre attribut que « class » : tout ce qui vient du texte est
    // échappé (« &lt; »), donc ne forme jamais une balise.
    const tags = [...html.matchAll(/<\/?([a-zA-Z][\w-]*)([^>]*)>/g)];
    expect(tags.length).toBeGreaterThan(0);
    for (const [, name, attributes] of tags) {
      expect(ALLOWED.has((name ?? '').toUpperCase()), `balise inattendue ${name}`).toBe(true);
      expect((attributes ?? '').trim()).toMatch(/^(class="[^"]*")?\s*\/?$/);
    }
    // Les caractères « < » et « > » du texte sont échappés.
    if (attack.includes('<')) expect(html).toContain('&lt;');
  });

  it('une entité écrite par le restaurateur (« &lt; ») s’affiche telle quelle, sans être décodée', () => {
    const { container } = render(<RichDescription text={'&lt;b&gt; et &amp;'} />);

    expect(container.textContent).toBe('&lt;b&gt; et &amp;');
  });
});
