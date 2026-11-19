// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Spinner } from '../Spinner';
import { expectNoA11yViolations } from './axe';

afterEach(cleanup);

describe('Spinner', () => {
  it('annonce le chargement aux lecteurs d’écran', () => {
    render(<Spinner label="Chargement" />);

    expect(screen.getByRole('status').textContent).toBe('Chargement');
  });

  it('tourne, sauf si l’utilisateur réduit les animations', () => {
    const { container } = render(<Spinner label="Chargement" />);
    const classes = container.querySelector('svg')?.getAttribute('class') ?? '';

    expect(classes).toContain('animate-spin');
    expect(classes).toContain('motion-reduce:animate-none');
  });

  it('ne présente aucune violation d’accessibilité', async () => {
    const { container } = render(<Spinner label="Chargement" />);

    await expectNoA11yViolations(container);
  });
});
