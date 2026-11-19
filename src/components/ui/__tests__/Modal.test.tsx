// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Modal } from '../Modal';
import { expectNoA11yViolations } from './axe';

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

function setup(open = true, onClose = vi.fn()) {
  const view = render(
    <Modal open={open} onClose={onClose} title="Supprimer le restaurant" closeLabel="Fermer">
      <p>Cette action est définitive.</p>
    </Modal>,
  );
  return { ...view, onClose };
}

describe('Modal', () => {
  it('s’ouvre en tant que fenêtre modale quand open vaut true', () => {
    setup(true);

    expect(screen.getByRole('dialog', { name: 'Supprimer le restaurant' })).not.toBeNull();
    expect(screen.getByText('Cette action est définitive.')).not.toBeNull();
  });

  it('reste fermée quand open vaut false', () => {
    setup(false);

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('s’ouvre et se ferme quand open change', () => {
    const { rerender } = setup(false);
    const props = { onClose: vi.fn(), title: 'Titre', closeLabel: 'Fermer' };

    rerender(
      <Modal open {...props}>
        Contenu
      </Modal>,
    );
    expect(screen.getByRole('dialog')).not.toBeNull();

    rerender(
      <Modal open={false} {...props}>
        Contenu
      </Modal>,
    );
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('est nommée par son titre (aria-labelledby) qui est un titre de niveau 2', () => {
    setup();

    const dialog = screen.getByRole('dialog');
    const heading = screen.getByRole('heading', { level: 2, name: 'Supprimer le restaurant' });
    expect(dialog.getAttribute('aria-labelledby')).toBe(heading.id);
  });

  it('se ferme avec le bouton de fermeture, de 48 px de côté', async () => {
    const { onClose } = setup();
    const close = screen.getByRole('button', { name: 'Fermer' });

    expect(close.className).toContain('size-12');
    await userEvent.click(close);

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('se ferme par un clic sur l’arrière-plan, mais pas par un clic sur son contenu', () => {
    const { onClose } = setup();

    fireEvent.click(screen.getByText('Cette action est définitive.'));
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('dialog'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('prévient quand le navigateur la ferme (touche Échap)', () => {
    const { onClose } = setup();

    fireEvent(screen.getByRole('dialog'), new Event('close'));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('ne présente aucune violation d’accessibilité', async () => {
    const { container } = setup();

    await expectNoA11yViolations(container);
  });
});
