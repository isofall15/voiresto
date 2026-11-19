'use client';

import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';

type ModalDemoProps = {
  openLabel: string;
  title: string;
  closeLabel: string;
  children: ReactNode;
};

/** Démonstration de la fenêtre modale : le seul élément interactif de la page qui garde un état. */
export function ModalDemo({ openLabel, title, closeLabel, children }: ModalDemoProps) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        {openLabel}
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title={title} closeLabel={closeLabel}>
        {children}
      </Modal>
    </>
  );
}
