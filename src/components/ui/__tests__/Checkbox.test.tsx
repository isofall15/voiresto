// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Checkbox } from '../Checkbox';
import { expectNoA11yViolations } from './axe';

afterEach(cleanup);

describe('Checkbox', () => {
  it('relie le libellé à la case', () => {
    render(<Checkbox label="J’accepte les conditions" />);

    expect(screen.getByRole('checkbox', { name: 'J’accepte les conditions' })).not.toBeNull();
  });

  it('se coche en cliquant sur la case ou sur le libellé', async () => {
    const onChange = vi.fn();
    render(<Checkbox label="Recevoir les rappels" onChange={onChange} />);
    const box = screen.getByRole('checkbox') as HTMLInputElement;

    await userEvent.click(box);
    expect(box.checked).toBe(true);
    await userEvent.click(screen.getByText('Recevoir les rappels'));
    expect(box.checked).toBe(false);
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('se coche au clavier avec la barre d’espace', async () => {
    render(<Checkbox label="Option" />);
    const box = screen.getByRole('checkbox') as HTMLInputElement;

    box.focus();
    await userEvent.keyboard(' ');

    expect(box.checked).toBe(true);
  });

  it('a une ligne cliquable de 48 px et une case de 24 px', () => {
    render(<Checkbox label="Option" />);

    expect(screen.getByText('Option').closest('label')?.className).toContain('min-h-12');
    expect(screen.getByRole('checkbox').className).toContain('size-6');
  });

  it('relie l’erreur à la case', () => {
    render(<Checkbox label="Option" error="Ce choix est obligatoire" />);

    const box = screen.getByRole('checkbox');
    expect(box.getAttribute('aria-invalid')).toBe('true');
    expect(box.getAttribute('aria-describedby')).toBe(screen.getByRole('alert').id);
  });

  it('ne présente aucune violation d’accessibilité', async () => {
    const { container } = render(<Checkbox label="Option" hint="Aide" />);

    await expectNoA11yViolations(container);
  });
});
