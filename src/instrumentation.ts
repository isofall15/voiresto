import type { Instrumentation } from 'next';
import { logger } from './lib/security/logger';

/**
 * Journalise TOUTE erreur serveur non gérée (rendu, route, action, proxy), avec l'identifiant de corrélation que
 * l'utilisateur voit à l'écran : l'empreinte (`digest`) que Next.js attache à l'erreur est écrite ici dans le champ
 * `errorId`, et la même valeur est affichée par la page d'erreur (voir src/app/[locale]/error.tsx).
 *
 * L'erreur détaillée reste dans les journaux du serveur, expurgée (e-mails, jetons... : src/lib/security/redact.ts).
 * Ne sont journalisés ni les en-têtes (cookies, jetons), ni les paramètres d'URL, ni le corps de la requête.
 */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  const digest =
    typeof error === 'object' && error !== null && 'digest' in error
      ? String((error as { digest: unknown }).digest)
      : undefined;

  logger.error('server_error', {
    errorId: digest,
    // Chemin seul : la partie « ?… » peut contenir une adresse e-mail ou un jeton.
    path: request.path.split('?')[0],
    method: request.method,
    routePath: context.routePath,
    routeType: context.routeType,
    routerKind: context.routerKind,
    renderSource: context.renderSource,
    cause: error,
  });
};
