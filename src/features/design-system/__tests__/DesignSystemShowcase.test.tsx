// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { parseColorTokens } from '../../../../scripts/brand/lib/color.mjs';
import { expectNoA11yViolations } from '@/components/ui/__tests__/axe';
import { iconData } from '@/components/ui/icon-data';
import { content, goldScale, greenScale, neutralTokens, semanticTokens } from '../content';
import { DesignSystemShowcase } from '../components/DesignSystemShowcase';

// jsdom n'implémente pas l'élément <dialog> modal : on simule showModal() et close().
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});

afterEach(cleanup);

describe('page de démonstration du design system', () => {
  it('a un seul titre de niveau 1 et une section par famille de composants', () => {
    render(<DesignSystemShowcase />);

    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    const sections = screen
      .getAllByRole('heading', { level: 2 })
      .map((heading) => heading.textContent);
    expect(sections).toEqual([
      content.palette.title,
      content.typography.title,
      content.radii.title,
      content.buttons.title,
      content.fields.title,
      content.feedback.title,
      content.cards.title,
      content.icons.title,
      content.modal.title,
      content.logo.title,
      content.layout.title,
    ]);
  });

  it('montre chaque jeton de couleur de src/app/globals.css (la page ne peut pas se désynchroniser)', () => {
    const css = readFileSync(join(process.cwd(), 'src', 'app', 'globals.css'), 'utf8');
    const tokens = Object.keys(parseColorTokens(css));
    const shown = [...greenScale, ...goldScale, ...neutralTokens, ...semanticTokens].map(
      (swatch) => swatch.name,
    );

    // Tous les jetons du CSS sont montrés, et la classe de chaque échantillon porte le nom du jeton.
    expect([...shown].sort()).toEqual([...tokens].sort());
    for (const swatch of [...greenScale, ...goldScale, ...neutralTokens, ...semanticTokens]) {
      expect(swatch.className).toBe(`bg-${swatch.name}`);
    }
    render(<DesignSystemShowcase />);
    for (const name of shown) expect(screen.getAllByText(name).length).toBeGreaterThan(0);
  });

  it('présente les quatre variantes du logo et ses quatre tailles', () => {
    render(<DesignSystemShowcase />);
    const section = screen.getByRole('region', { name: content.logo.title });

    for (const label of [
      content.logo.full,
      content.logo.icon,
      content.logo.horizontal,
      content.logo.white,
    ]) {
      // Pas de normalisation : le libellé contient une espace insécable, qu'elle remplacerait.
      expect(within(section).getByText(label, { normalizer: (text) => text })).not.toBeNull();
    }
    // Quatre variantes + quatre tailles de l'icône, toutes rendues par le composant Logo.
    expect(within(section).getAllByAltText('Nearesto')).toHaveLength(8);
  });

  it('présente tous les pictogrammes', () => {
    render(<DesignSystemShowcase />);
    const section = screen.getByRole('region', { name: content.icons.title });

    for (const name of Object.keys(iconData)) {
      expect(within(section).getByText(name)).not.toBeNull();
    }
  });

  it('présente tous les composants (boutons, champs, messages, badges, cartes)', () => {
    render(<DesignSystemShowcase />);

    for (const name of [
      content.buttons.primary,
      content.buttons.secondary,
      content.buttons.outline,
      content.buttons.danger,
      content.buttons.whatsapp,
    ]) {
      expect(screen.getByRole('button', { name })).not.toBeNull();
    }
    expect(screen.getByRole('link', { name: content.buttons.link })).not.toBeNull();
    for (const label of [
      content.fields.name,
      content.fields.phone,
      content.fields.password,
      content.fields.otp,
      content.fields.country,
      content.fields.description,
      content.fields.accept,
    ]) {
      expect(screen.getByLabelText(label)).not.toBeNull();
    }
    expect(screen.getAllByRole('alert').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByRole('status').length).toBeGreaterThanOrEqual(3);
    expect(screen.getAllByRole('img', { name: content.cards.alt })).toHaveLength(3);
  });

  it('ouvre et ferme la fenêtre modale', async () => {
    const user = userEvent.setup();
    render(<DesignSystemShowcase />);
    expect(screen.queryByRole('dialog')).toBeNull();

    await user.click(screen.getByRole('button', { name: content.modal.open }));
    const dialog = screen.getByRole('dialog', { name: content.modal.heading });
    expect(within(dialog).getByText(content.modal.body)).not.toBeNull();

    await user.click(within(dialog).getByRole('button', { name: content.modal.close }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('ne présente aucune violation d’accessibilité détectable', async () => {
    const { container } = render(<DesignSystemShowcase />);

    await expectNoA11yViolations(container);
  });
});
