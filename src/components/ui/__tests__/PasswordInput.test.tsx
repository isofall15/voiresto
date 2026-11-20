// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { PasswordInput } from '../PasswordInput';
import { expectNoA11yViolations } from './axe';

afterEach(cleanup);

function setup(props: Partial<Parameters<typeof PasswordInput>[0]> = {}) {
  return render(
    <PasswordInput
      label="Mot de passe"
      showLabel="Afficher le mot de passe"
      hideLabel="Masquer le mot de passe"
      {...props}
    />,
  );
}

describe('PasswordInput', () => {
  it('masque la saisie par défaut', () => {
    setup();

    expect((screen.getByLabelText('Mot de passe') as HTMLInputElement).type).toBe('password');
  });

  it('affiche puis masque le mot de passe avec le bouton', async () => {
    setup();
    const input = screen.getByLabelText('Mot de passe') as HTMLInputElement;

    await userEvent.click(screen.getByRole('button', { name: 'Afficher le mot de passe' }));
    expect(input.type).toBe('text');

    await userEvent.click(screen.getByRole('button', { name: 'Masquer le mot de passe' }));
    expect(input.type).toBe('password');
  });

  it('garde la saisie en basculant l’affichage', async () => {
    setup();
    const input = screen.getByLabelText('Mot de passe') as HTMLInputElement;
    await userEvent.type(input, 'secret');

    await userEvent.click(screen.getByRole('button'));

    expect(input.value).toBe('secret');
  });

  it('a un bouton de 48 px de large au moins, de type « button » (il ne soumet pas le formulaire)', () => {
    setup();

    const button = screen.getByRole('button');
    expect(button.getAttribute('type')).toBe('button');
    expect(button.className).toContain('min-w-12');
  });

  it('place le bouton en fin de champ, quel que soit le sens d’écriture', () => {
    setup();

    expect(screen.getByRole('button').className).toContain('end-0');
    expect(screen.getByLabelText('Mot de passe').className).toContain('pe-14');
  });

  it('relie l’erreur au champ', () => {
    setup({ error: 'Mot de passe trop court' });

    const input = screen.getByLabelText('Mot de passe');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe(screen.getByRole('alert').id);
  });

  it('ne présente aucune violation d’accessibilité', async () => {
    const { container } = setup({ hint: 'Au moins huit caractères' });

    await expectNoA11yViolations(container);
  });
});

describe('PasswordInput : pictogramme devant le libellé', () => {
  it('affiche le cadenas devant le libellé, sans changer le nom accessible du champ', () => {
    const { container } = render(
      <PasswordInput label="Mot de passe" icon="lock" showLabel="Afficher" hideLabel="Masquer" />,
    );

    expect(container.querySelector('label svg')).not.toBeNull();
    expect(screen.getByLabelText('Mot de passe', { exact: true })).not.toBeNull();
  });
});
