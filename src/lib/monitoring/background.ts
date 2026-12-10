/**
 * Exécute une tâche sans bloquer la réponse en cours. Sur Vercel, `waitUntil` garde la fonction en vie jusqu'à la fin de la tâche
 * (sans lui, la fonction peut être gelée dès la réponse envoyée et l'e-mail ne partirait jamais) ; il est lu dans le contexte de
 * requête de la plateforme, comme le fait la bibliothèque officielle, sans ajouter de dépendance. Hors Vercel (poste, tests),
 * la tâche se déroule simplement en parallèle.
 */
type RequestContext = { get?: () => { waitUntil?: (task: Promise<unknown>) => void } | undefined };

export function runInBackground(task: Promise<unknown>): void {
  // Aucune erreur ne remonte : la tâche s'occupe elle-même de ses échecs.
  const guarded = task.catch(() => undefined);
  try {
    const context = (globalThis as Record<symbol, unknown>)[Symbol.for('@vercel/request-context')] as
      | RequestContext
      | undefined;
    context?.get?.()?.waitUntil?.(guarded);
  } catch {
    // Pas de contexte de plateforme : la tâche continue de toute façon.
  }
}
