// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/components/ui/__tests__/axe';
import { Container } from '../Container';

afterEach(cleanup);

describe('Container', () => {
  it('centre le contenu et limite sa largeur', () => {
    render(<Container data-testid="conteneur">Contenu</Container>);

    const classes = screen.getByTestId('conteneur').className;
    expect(classes).toContain('mx-auto');
    expect(classes).toContain('max-w-5xl');
    expect(classes).toContain('w-full');
  });

  it('garde des marges latérales dès 360 px de large, plus larges ensuite', () => {
    render(<Container data-testid="conteneur">Contenu</Container>);

    const classes = screen.getByTestId('conteneur').className;
    expect(classes).toContain('px-4');
    expect(classes).toContain('md:px-6');
  });

  it('laisse l’appelant ajouter ses propres classes', () => {
    render(
      <Container data-testid="conteneur" className="flex gap-4">
        Contenu
      </Container>,
    );

    expect(screen.getByTestId('conteneur').className).toContain('flex gap-4');
  });

  it('ne présente aucune violation d’accessibilité', async () => {
    const { container } = render(<Container>Contenu</Container>);

    await expectNoA11yViolations(container);
  });
});
