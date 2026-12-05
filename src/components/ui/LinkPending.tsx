'use client';

import { useLinkStatus } from 'next/link';

/**
 * Retour immédiat après l'appui sur un lien (prompt 26). Les pages n'étant plus téléchargées à l'avance, une barre or en haut
 * de l'écran dit que la page demandée arrive, même sur un réseau très lent. Elle est décorative (l'arrivée de la page est
 * annoncée par Next) et ne prend aucune place : placée hors du flux, elle ne déplace rien dans le lien.
 */
export function LinkPending() {
  const { pending } = useLinkStatus();
  if (!pending) return null;
  return (
    <span
      aria-hidden="true"
      data-testid="link-pending"
      className="pointer-events-none fixed inset-x-0 top-0 z-50 block h-1 animate-pulse bg-gold-500 motion-reduce:animate-none"
    />
  );
}
