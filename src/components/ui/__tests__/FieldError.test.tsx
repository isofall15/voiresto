// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { FieldError } from '../FieldError';
import { expectNoA11yViolations } from './axe';

afterEach(cleanup);

describe('FieldError', () => {
  it('est annoncée aux lecteurs d’écran (role alert) avec son message', () => {
    render(<FieldError>Le numéro semble incomplet.</FieldError>);

    expect(screen.getByRole('alert').textContent).toContain('Le numéro semble incomplet.');
  });

  it('double la couleur d’un pictogramme : la couleur ne porte jamais seule le sens', () => {
    const { container } = render(<FieldError>Erreur</FieldError>);

    const icon = container.querySelector('svg');
    expect(icon).not.toBeNull();
    expect(icon?.getAttribute('aria-hidden')).toBe('true');
  });

  it('s’écrit en gras, en couleur d’erreur à fort contraste', () => {
    render(<FieldError>Erreur</FieldError>);

    const alert = screen.getByRole('alert');
    expect(alert.className).toContain('text-error-text');
    expect(alert.className).toContain('font-bold');
  });

  it('transmet l’identifiant utilisé par aria-describedby du champ', () => {
    render(<FieldError id="champ-error">Erreur</FieldError>);

    expect(screen.getByRole('alert').id).toBe('champ-error');
  });

  it('ne présente aucune violation d’accessibilité', async () => {
    const { container } = render(<FieldError>Erreur</FieldError>);

    await expectNoA11yViolations(container);
  });
});
