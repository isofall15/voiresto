// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Card, CardBody } from '../Card';
import { expectNoA11yViolations } from './axe';

afterEach(cleanup);

describe('Card', () => {
  it('applique le rayon xl, la bordure neutre de 1 px et l’ombre légère', () => {
    render(<Card data-testid="carte">Contenu</Card>);

    const classes = screen.getByTestId('carte').className;
    expect(classes).toContain('rounded-xl');
    expect(classes).toContain('border');
    expect(classes).toContain('border-line');
    expect(classes).toContain('shadow-sm');
    expect(classes).toContain('bg-white');
  });

  it('rogne ses enfants pour que l’image de tête épouse le rayon de la carte', () => {
    render(<Card data-testid="carte">Contenu</Card>);

    expect(screen.getByTestId('carte').className).toContain('overflow-hidden');
  });

  it('n’emploie ni ombre forte ni autre rayon', () => {
    render(<Card data-testid="carte">Contenu</Card>);

    const classes = screen.getByTestId('carte').className;
    expect(classes).not.toMatch(/shadow-(md|lg|xl|2xl)/);
    expect(classes).not.toMatch(/rounded-(sm|md|2xl|3xl)/);
  });

  it('peut être un article ou une section', () => {
    const { container } = render(<Card as="article">Contenu</Card>);

    expect(container.querySelector('article')).not.toBeNull();
  });

  it('CardBody ajoute les marges intérieures', () => {
    render(<CardBody data-testid="corps">Texte</CardBody>);

    expect(screen.getByTestId('corps').className).toContain('p-4');
  });

  it('ne présente aucune violation d’accessibilité', async () => {
    const { container } = render(
      <Card as="article">
        <CardBody>Un restaurant</CardBody>
      </Card>,
    );

    await expectNoA11yViolations(container);
  });
});
