'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';
import { cn } from '@/lib/utils/cn';
import { Heading } from './Heading';
import { Icon } from './Icon';

export type ModalProps = {
  open: boolean;
  /** Appelé à la fermeture : touche Échap, bouton de fermeture ou clic sur l'arrière-plan. */
  onClose: () => void;
  /** Titre de la fenêtre : il la nomme pour les lecteurs d'écran. */
  title: string;
  /** Libellé du bouton de fermeture, déjà traduit (par exemple « Fermer »). */
  closeLabel: string;
  children: ReactNode;
  className?: string;
};

/**
 * Fenêtre modale accessible, fondée sur l'élément <dialog> natif : le navigateur gère le piège à
 * focus, la touche Échap, l'inertie du reste de la page et le retour du focus à l'élément d'origine.
 */
export function Modal({ open, onClose, title, closeLabel, children, className }: ModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    // Le clic sur l'arrière-plan n'est qu'un raccourci à la souris : au clavier, la touche Échap (native)
    // et le bouton de fermeture visible font le même travail.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(event) => {
        // Un clic sur l'arrière-plan (le <dialog> lui-même, hors du contenu) ferme la fenêtre.
        if (event.target === event.currentTarget) onClose();
      }}
      className={cn(
        'm-auto w-11/12 max-w-lg rounded-xl border border-line bg-white p-0 text-ink shadow-sm backdrop:bg-ink/60',
        className,
      )}
    >
      <div className="flex flex-col gap-4 p-6">
        <div className="flex items-start justify-between gap-4">
          <Heading level={2} id={titleId}>
            {title}
          </Heading>
          <button
            type="button"
            aria-label={closeLabel}
            onClick={onClose}
            className="flex size-12 shrink-0 items-center justify-center rounded-lg text-ink hover:bg-surface"
          >
            <Icon name="close" />
          </button>
        </div>
        <div>{children}</div>
      </div>
    </dialog>
  );
}
