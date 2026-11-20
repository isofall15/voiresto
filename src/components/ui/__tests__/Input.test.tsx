// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { FieldError } from '../FieldError';
import { Input } from '../Input';
import { Label } from '../Label';
import { expectNoA11yViolations } from './axe';

afterEach(cleanup);

describe('Label et FieldError', () => {
  it('Label désigne son champ par htmlFor', () => {
    render(
      <div>
        <Label htmlFor="nom">Nom</Label>
        <input id="nom" />
      </div>,
    );

    expect(screen.getByLabelText('Nom')).not.toBeNull();
    expect(screen.getByText('Nom').className).toContain('font-bold');
  });

  it('FieldError annonce l’erreur et l’accompagne d’une icône, jamais de la couleur seule', () => {
    const { container } = render(<FieldError>Adresse invalide</FieldError>);

    const alert = screen.getByRole('alert');
    expect(alert.textContent).toBe('Adresse invalide');
    expect(alert.className).toContain('text-error-text');
    expect(container.querySelector('svg')).not.toBeNull();
  });
});

describe('Input', () => {
  it('relie le libellé au champ', () => {
    render(<Input label="Adresse e-mail" />);

    expect(screen.getByLabelText('Adresse e-mail')).not.toBeNull();
  });

  it('a une hauteur tactile de 48 px et une bordure de 2 px à fort contraste', () => {
    render(<Input label="Nom" />);

    const classes = screen.getByLabelText('Nom').className;
    expect(classes).toContain('min-h-12');
    expect(classes).toContain('border-2');
    expect(classes).toContain('border-field');
    expect(classes).toContain('rounded-lg');
    expect(classes).toContain('text-base');
  });

  it('relie l’aide au champ avec aria-describedby', () => {
    render(<Input label="Nom" hint="Votre nom complet" />);

    const input = screen.getByLabelText('Nom');
    const hint = screen.getByText('Votre nom complet');
    expect(input.getAttribute('aria-describedby')).toBe(hint.id);
    expect(hint.id).not.toBe('');
  });

  it('relie le message d’erreur au champ et marque le champ invalide', () => {
    render(<Input label="Nom" hint="Aide" error="Le nom est obligatoire" />);

    const input = screen.getByLabelText('Nom');
    const error = screen.getByRole('alert');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toContain(error.id);
    expect(input.getAttribute('aria-describedby')).toContain(screen.getByText('Aide').id);
    expect(input.className).toContain('border-error-text');
  });

  it('n’annonce aucune erreur sans erreur', () => {
    render(<Input label="Nom" />);

    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByLabelText('Nom').getAttribute('aria-invalid')).toBeNull();
    expect(screen.getByLabelText('Nom').getAttribute('aria-describedby')).toBeNull();
  });

  it('accepte la saisie et transmet ses attributs', async () => {
    render(<Input label="Nom" name="nom" autoComplete="name" required />);

    const input = screen.getByLabelText('Nom') as HTMLInputElement;
    await userEvent.type(input, 'Awa');

    expect(input.value).toBe('Awa');
    expect(input.name).toBe('nom');
    expect(input.required).toBe(true);
  });

  it('utilise des identifiants uniques pour plusieurs champs', () => {
    render(
      <div>
        <Input label="Un" />
        <Input label="Deux" />
      </div>,
    );

    expect(screen.getByLabelText('Un').id).not.toBe(screen.getByLabelText('Deux').id);
  });

  it('ne présente aucune violation d’accessibilité', async () => {
    const { container } = render(
      <form>
        <Input label="Nom" hint="Aide" />
        <Input label="E-mail" error="Adresse invalide" />
      </form>,
    );

    await expectNoA11yViolations(container);
  });
});

describe('Label, Input et PasswordInput : pictogramme devant le libellé', () => {
  it('Label affiche le pictogramme avant le texte, masqué aux lecteurs d’écran', () => {
    const { container } = render(
      <div>
        <Label htmlFor="mail" icon="mail">
          Adresse e-mail
        </Label>
        <input id="mail" />
      </div>,
    );

    const label = screen.getByText('Adresse e-mail');
    expect(label.firstElementChild?.tagName.toLowerCase()).toBe('svg');
    expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    // Le nom accessible du champ reste le texte du libellé : le pictogramme n'y ajoute rien.
    expect(screen.getByLabelText('Adresse e-mail')).not.toBeNull();
  });

  it('Label sans pictogramme reste inchangé', () => {
    const { container } = render(<Label>Nom</Label>);

    expect(container.querySelector('svg')).toBeNull();
    expect(screen.getByText('Nom').className).toContain('block');
  });

  it('Input transmet son pictogramme au libellé sans le laisser atteindre le champ', () => {
    const { container } = render(<Input label="Téléphone" icon="phone" />);

    expect(container.querySelector('label svg')).not.toBeNull();
    expect(screen.getByLabelText('Téléphone').hasAttribute('icon')).toBe(false);
  });

  it('Input sans pictogramme n’en affiche aucun', () => {
    const { container } = render(<Input label="Nom" />);

    expect(container.querySelector('label svg')).toBeNull();
  });
});
