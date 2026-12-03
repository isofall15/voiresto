/**
 * Barre proportionnelle en SVG, sans bibliothèque. Purement décorative : le nombre est écrit à côté.
 */
export function ShareBar({ value, total }: { value: number; total: number }) {
  const share = total > 0 ? Math.round((value / total) * 100) : 0;
  return (
    <svg aria-hidden="true" viewBox="0 0 100 8" preserveAspectRatio="none" className="h-2 w-24 text-green-700">
      <rect width="100" height="8" className="fill-surface" />
      <rect width={share} height="8" fill="currentColor" />
    </svg>
  );
}
