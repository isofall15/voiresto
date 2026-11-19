// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Heading } from '../Heading';
import { Text } from '../Text';
import { expectNoA11yViolations } from './axe';

afterEach(cleanup);

describe('Heading', () => {
  it('rend la balise correspondant au niveau', () => {
    render(
      <div>
        <Heading level={1}>Titre un</Heading>
        <Heading level={2}>Titre deux</Heading>
        <Heading level={3}>Titre trois</Heading>
      </div>,
    );

    for (const [level, name] of [
      [1, 'Titre un'],
      [2, 'Titre deux'],
      [3, 'Titre trois'],
    ] as const) {
      expect(screen.getByRole('heading', { level, name })).not.toBeNull();
    }
  });

  it('applique l’échelle de la charte : h1 et h2 en vert 800, h3 en texte principal', () => {
    render(
      <div>
        <Heading level={1}>Un</Heading>
        <Heading level={2}>Deux</Heading>
        <Heading level={3}>Trois</Heading>
      </div>,
    );

    const [h1, h2, h3] = screen.getAllByRole('heading');
    expect(h1?.className).toEqual(expect.stringContaining('text-2xl'));
    expect(h1?.className).toContain('md:text-4xl');
    expect(h1?.className).toContain('text-green-800');
    expect(h1?.className).toContain('font-bold');
    expect(h1?.className).toContain('leading-tight');
    expect(h2?.className).toContain('text-xl');
    expect(h2?.className).toContain('md:text-2xl');
    expect(h2?.className).toContain('text-green-800');
    expect(h2?.className).toContain('leading-snug');
    expect(h3?.className).toContain('text-lg');
    expect(h3?.className).toContain('text-ink');
  });

  it('permet de séparer l’aspect du niveau sémantique', () => {
    render(
      <Heading level={3} as="h2">
        Sous-titre
      </Heading>,
    );

    expect(screen.getByRole('heading', { level: 2 }).className).toContain('text-lg');
  });

  it('n’emploie jamais de capitales forcées', () => {
    render(<Heading level={1}>Titre</Heading>);

    expect(screen.getByRole('heading').className).not.toContain('uppercase');
  });
});

describe('Text', () => {
  it('rend un paragraphe de 16 px avec un interligne confortable', () => {
    render(<Text>Un paragraphe.</Text>);

    const paragraph = screen.getByText('Un paragraphe.');
    expect(paragraph.tagName).toBe('P');
    expect(paragraph.className).toContain('text-base');
    expect(paragraph.className).toContain('leading-relaxed');
    expect(paragraph.className).toContain('text-ink');
  });

  it('rend le texte secondaire à 14 px au moins, en couleur secondaire', () => {
    render(<Text tone="muted">Aide.</Text>);

    const text = screen.getByText('Aide.');
    expect(text.className).toContain('text-sm');
    expect(text.className).toContain('text-ink-muted');
  });

  it('ne présente aucune violation d’accessibilité', async () => {
    const { container } = render(
      <main>
        <Heading level={1}>Titre</Heading>
        <Text>Texte</Text>
      </main>,
    );

    await expectNoA11yViolations(container);
  });
});
