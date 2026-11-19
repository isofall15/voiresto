// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Text } from '../Text';
import { expectNoA11yViolations } from './axe';

afterEach(cleanup);

describe('Text', () => {
  it('rend un paragraphe de 16 px en couleur principale par défaut', () => {
    render(<Text>Un paragraphe.</Text>);

    const paragraph = screen.getByText('Un paragraphe.');
    expect(paragraph.tagName).toBe('P');
    expect(paragraph.className).toContain('text-base');
    expect(paragraph.className).toContain('text-ink');
  });

  it('rend le texte secondaire à 14 px, en couleur secondaire lisible (jamais en or)', () => {
    render(<Text tone="muted">Une précision.</Text>);

    const paragraph = screen.getByText('Une précision.');
    expect(paragraph.className).toContain('text-sm');
    expect(paragraph.className).toContain('text-ink-muted');
    expect(paragraph.className).not.toContain('gold');
  });

  it('peut devenir un span ou un div sans changer son aspect', () => {
    render(
      <div>
        <Text as="span">Dans une ligne</Text>
        <Text as="div">Dans un bloc</Text>
      </div>,
    );

    expect(screen.getByText('Dans une ligne').tagName).toBe('SPAN');
    expect(screen.getByText('Dans un bloc').tagName).toBe('DIV');
  });

  it('transmet l’identifiant et la classe supplémentaire reçus', () => {
    render(
      <Text id="aide" className="mt-2">
        Aide
      </Text>,
    );

    const paragraph = screen.getByText('Aide');
    expect(paragraph.id).toBe('aide');
    expect(paragraph.className).toContain('mt-2');
  });

  it('ne présente aucune violation d’accessibilité', async () => {
    const { container } = render(<Text>Un paragraphe.</Text>);

    await expectNoA11yViolations(container);
  });
});
