// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { Textarea } from '../Textarea';
import { expectNoA11yViolations } from './axe';

afterEach(cleanup);

describe('Textarea', () => {
  it('relie le libellé à la zone de texte', () => {
    render(<Textarea label="Description" />);

    expect(screen.getByLabelText('Description').tagName).toBe('TEXTAREA');
  });

  it('accepte la saisie sur plusieurs lignes', async () => {
    render(<Textarea label="Description" />);
    const area = screen.getByLabelText('Description') as HTMLTextAreaElement;

    await userEvent.type(area, 'Ligne un{enter}Ligne deux');

    expect(area.value).toBe('Ligne un\nLigne deux');
  });

  it('a la même mise en forme que les autres champs, en plus haut', () => {
    render(<Textarea label="Description" />);

    const classes = screen.getByLabelText('Description').className;
    expect(classes).toContain('border-field');
    expect(classes).toContain('rounded-lg');
    expect(classes).toContain('min-h-32');
  });

  it('relie l’aide et l’erreur à la zone de texte', () => {
    render(<Textarea label="Description" hint="Facultatif" error="Trop long" />);

    const area = screen.getByLabelText('Description');
    expect(area.getAttribute('aria-describedby')).toContain(screen.getByText('Facultatif').id);
    expect(area.getAttribute('aria-describedby')).toContain(screen.getByRole('alert').id);
    expect(area.getAttribute('aria-invalid')).toBe('true');
  });

  it('ne présente aucune violation d’accessibilité', async () => {
    const { container } = render(<Textarea label="Description" hint="Facultatif" />);

    await expectNoA11yViolations(container);
  });
});
