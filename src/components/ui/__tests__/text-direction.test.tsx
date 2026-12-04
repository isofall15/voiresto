// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Input } from '../Input';
import { PasswordInput } from '../PasswordInput';

// Sens d’écriture des saisies (prompt 23) : adresses, numéros, codes et mots de passe s’écrivent de gauche à droite même en
// arabe ; un texte libre suit le sens de l’écran.
afterEach(cleanup);

describe('sens d’écriture des champs', () => {
  it.each(['email', 'tel', 'url', 'password', 'number'] as const)('un champ « %s » se saisit de gauche à droite', (type) => {
    render(<Input label="Champ" type={type} />);

    expect(screen.getByLabelText('Champ').getAttribute('dir')).toBe('ltr');
  });

  it.each(['email', 'tel', 'url', 'numeric', 'decimal'] as const)('le clavier « %s » aussi', (inputMode) => {
    render(<Input label="Champ" inputMode={inputMode} />);

    expect(screen.getByLabelText('Champ').getAttribute('dir')).toBe('ltr');
  });

  it('un texte libre suit le sens de l’écran', () => {
    render(<Input label="Nom" />);

    expect(screen.getByLabelText('Nom').getAttribute('dir')).toBeNull();
  });

  it('un mot de passe et son bouton d’affichage gardent le sens de gauche à droite', () => {
    render(<PasswordInput label="Mot de passe" showLabel="Afficher" hideLabel="Masquer" />);

    const field = screen.getByLabelText('Mot de passe');
    const wrapper = field.closest('[dir]');
    expect(wrapper?.getAttribute('dir')).toBe('ltr');
    expect(wrapper?.contains(screen.getByRole('button', { name: 'Afficher' }))).toBe(true);
  });
});
