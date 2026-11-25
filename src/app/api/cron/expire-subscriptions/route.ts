// Tâche planifiée (Vercel Cron) : expiration des abonnements, rappels et envoi des e-mails en attente. AUCUNE session : le secret
// CRON_SECRET est la seule authentification, vérifiée avant tout. Toute la logique est dans la fonctionnalité « abonnements »
// (docs/runbooks/cron.md).
import {
  handleExpireSubscriptionsCron,
  rejectCronMethod,
} from '@/features/subscriptions/services/cron-route';

// Route privée, jamais mise en cache. Durée maximale de la fonction : la tâche vise 100 secondes au plus (limite de la
// plateforme : 300 secondes sur tous les plans, docs/runbooks/cron.md).
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export async function GET(request: Request): Promise<Response> {
  return handleExpireSubscriptionsCron(request);
}

// Toute autre méthode est refusée (405). HEAD est déclarée explicitement : sans cela, Next.js la ferait répondre par GET, donc
// EXÉCUTER la tâche sur une simple requête HEAD.
export const HEAD = rejectCronMethod;
export const POST = rejectCronMethod;
export const PUT = rejectCronMethod;
export const PATCH = rejectCronMethod;
export const DELETE = rejectCronMethod;
export const OPTIONS = rejectCronMethod;
