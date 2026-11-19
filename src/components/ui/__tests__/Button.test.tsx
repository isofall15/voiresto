// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Button, ButtonLink, buttonClasses } from '../Button';
import { expectNoA11yViolations } from './axe';

afterEach(cleanup);

describe('Button', () => {
  it('affiche son libellé, de type « button » par défaut', () => {
    render(<Button>Continuer</Button>);

    const button = screen.getByRole('button', { name: 'Continuer' });
    expect(button.getAttribute('type')).toBe('button');
  });

  it('a une cible tactile de 48 px au moins et un texte en gras', () => {
    render(<Button>Continuer</Button>);

    const classes = screen.getByRole('button').className;
    expect(classes).toContain('min-h-12');
    expect(classes).toContain('font-bold');
  });

  it('applique les couleurs de la charte pour chaque variante', () => {
    const expected = {
      primary: ['bg-green-700', 'text-white', 'hover:bg-green-800', 'active:bg-green-900'],
      secondary: ['bg-gold-400', 'text-green-950'],
      outline: ['border-green-700', 'text-green-700', 'bg-transparent'],
      danger: ['bg-danger', 'text-white'],
      whatsapp: ['bg-green-700', 'text-white'],
    } as const;

    for (const [variant, classes] of Object.entries(expected)) {
      const { unmount } = render(
        <Button variant={variant as keyof typeof expected}>Action</Button>,
      );
      for (const name of classes)
        expect(screen.getByRole('button').className, `${variant} : ${name}`).toContain(name);
      unmount();
    }
  });

  it('n’utilise jamais de texte doré, ni un autre vert que celui de la marque, pour WhatsApp', () => {
    expect(buttonClasses({ variant: 'whatsapp' })).toBe(buttonClasses({ variant: 'primary' }));
    for (const variant of ['primary', 'secondary', 'outline', 'danger', 'whatsapp'] as const) {
      expect(buttonClasses({ variant })).not.toMatch(/text-gold-(?!900)/);
    }
  });

  it('ajoute le pictogramme WhatsApp automatiquement', () => {
    render(<Button variant="whatsapp">Écrire sur WhatsApp</Button>);

    expect(screen.getByRole('button').querySelector('svg')).not.toBeNull();
  });

  it('affiche un indicateur de chargement, se désactive et annonce son état', () => {
    render(
      <Button loading loadingLabel="Chargement en cours">
        Envoyer
      </Button>,
    );

    const button = screen.getByRole('button', { name: /Envoyer/ });
    expect(button.hasAttribute('disabled')).toBe(true);
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(screen.getByRole('status').textContent).toContain('Chargement en cours');
  });

  it('ne déclenche pas le clic quand il est désactivé ou en chargement', async () => {
    const onClick = vi.fn();
    const { rerender } = render(
      <Button disabled onClick={onClick}>
        Valider
      </Button>,
    );
    await userEvent.click(screen.getByRole('button'));
    rerender(
      <Button loading onClick={onClick}>
        Valider
      </Button>,
    );
    await userEvent.click(screen.getByRole('button'));

    expect(onClick).not.toHaveBeenCalled();
  });

  it('déclenche le clic', async () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Valider</Button>);

    await userEvent.click(screen.getByRole('button'));

    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('peut occuper toute la largeur', () => {
    render(<Button fullWidth>Valider</Button>);

    expect(screen.getByRole('button').className).toContain('w-full');
  });

  it('ne présente aucune violation d’accessibilité', async () => {
    const { container } = render(
      <div>
        <Button>Valider</Button>
        <Button variant="whatsapp">Écrire</Button>
        <Button variant="danger" disabled>
          Supprimer
        </Button>
      </div>,
    );

    await expectNoA11yViolations(container);
  });
});

describe('ButtonLink', () => {
  it('est un lien qui a l’apparence d’un bouton, avec la même mise en forme', () => {
    render(
      <ButtonLink
        href="https://wa.me/221700000000"
        variant="whatsapp"
        rel="noopener noreferrer"
        target="_blank"
      >
        Écrire sur WhatsApp
      </ButtonLink>,
    );

    const link = screen.getByRole('link', { name: 'Écrire sur WhatsApp' });
    expect(link.getAttribute('href')).toBe('https://wa.me/221700000000');
    expect(link.className).toContain('bg-green-700');
    expect(link.className).toContain('min-h-12');
    expect(link.querySelector('svg')).not.toBeNull();
  });

  it('ne présente aucune violation d’accessibilité', async () => {
    const { container } = render(<ButtonLink href="/fr/search">Rechercher</ButtonLink>);

    await expectNoA11yViolations(container);
  });
});
