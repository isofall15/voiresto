// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Skeleton } from '../Skeleton';
import { expectNoA11yViolations } from './axe';

afterEach(cleanup);

describe('Skeleton', () => {
  it('est décoratif : masqué aux lecteurs d’écran', () => {
    render(<Skeleton data-testid="espace" />);

    expect(screen.getByTestId('espace').getAttribute('aria-hidden')).toBe('true');
  });

  it('pulse, sauf si l’utilisateur réduit les animations', () => {
    render(<Skeleton data-testid="espace" />);

    const classes = screen.getByTestId('espace').className;
    expect(classes).toContain('animate-pulse');
    expect(classes).toContain('motion-reduce:animate-none');
  });

  it('a le rayon des boutons et une couleur neutre légère', () => {
    render(<Skeleton data-testid="espace" />);

    const classes = screen.getByTestId('espace').className;
    expect(classes).toContain('rounded-lg');
    expect(classes).toContain('bg-line');
  });

  it('prend la taille demandée par l’appelant', () => {
    render(<Skeleton data-testid="espace" className="h-4 w-3/4" />);

    expect(screen.getByTestId('espace').className).toContain('h-4 w-3/4');
  });

  it('ne présente aucune violation d’accessibilité', async () => {
    const { container } = render(<Skeleton className="h-4 w-full" />);

    await expectNoA11yViolations(container);
  });
});
