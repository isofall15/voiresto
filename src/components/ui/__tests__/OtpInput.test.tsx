// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OtpInput } from '../OtpInput';
import { expectNoA11yViolations } from './axe';

afterEach(cleanup);

describe('OtpInput', () => {
  it('est conçu pour un code à chiffres : clavier numérique et saisie semi-automatique', () => {
    render(<OtpInput label="Code de vérification" />);

    const input = screen.getByLabelText('Code de vérification') as HTMLInputElement;
    expect(input.getAttribute('inputmode')).toBe('numeric');
    expect(input.getAttribute('autocomplete')).toBe('one-time-code');
    expect(input.maxLength).toBe(6);
  });

  it('accepte une longueur différente', () => {
    render(<OtpInput label="Code" length={4} />);

    expect((screen.getByLabelText('Code') as HTMLInputElement).maxLength).toBe(4);
  });

  it('retire tout ce qui n’est pas un chiffre', async () => {
    const onChange = vi.fn();
    render(<OtpInput label="Code" onChange={onChange} />);
    const input = screen.getByLabelText('Code') as HTMLInputElement;

    await userEvent.type(input, '12ab-3 4');

    expect(input.value).toBe('1234');
    expect(onChange).toHaveBeenCalled();
  });

  it('limite le code collé au nombre de chiffres attendu', async () => {
    render(<OtpInput label="Code" />);
    const input = screen.getByLabelText('Code') as HTMLInputElement;

    await userEvent.click(input);
    await userEvent.paste('1234567890');

    expect(input.value).toBe('123456');
  });

  it('présente le code en gros caractères espacés, centrés', () => {
    render(<OtpInput label="Code" />);

    const classes = screen.getByLabelText('Code').className;
    expect(classes).toContain('text-2xl');
    expect(classes).toContain('tracking-widest');
    expect(classes).toContain('text-center');
  });

  it('relie l’erreur au champ', () => {
    render(<OtpInput label="Code" error="Code incorrect" />);

    const input = screen.getByLabelText('Code');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe(screen.getByRole('alert').id);
  });

  it('ne présente aucune violation d’accessibilité', async () => {
    const { container } = render(<OtpInput label="Code" hint="Six chiffres reçus par e-mail" />);

    await expectNoA11yViolations(container);
  });
});
