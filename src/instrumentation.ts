import type { Instrumentation } from 'next';
import { BRAND_NAME } from './components/brand/brand';
import { logger } from './lib/security/logger';

/**
 * Démarrage du serveur : branche les alertes d'exploitation sur le journal (phase 31, docs/runbooks/supervision.md). Seulement dans
 * l'exécution Node (le SMTP et Redis n'existent pas dans l'exécution « edge »). Sans ALERT_EMAIL_TO, rien n'est branché. Une panne
 * de l'installation ne doit jamais empêcher le serveur de démarrer.
 */
export async function register(): Promise<void> {
  // Forme recommandée par Next.js (condition POSITIVE autour de l'import) : le compilateur retire tout le bloc de la version « edge ».
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    try {
      const { installAlerting } = await import('./lib/monitoring/install');
      installAlerting({ brand: BRAND_NAME });
    } catch (error) {
      logger.warn('alerting_install_failed', { cause: error });
    }
  }
}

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
