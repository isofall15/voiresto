// Webhook de paiement : AUCUNE session, la signature du prestataire est la seule authentification. Toute la logique est dans la
// fonctionnalité « abonnements » (docs/payments.md, section 7).
import { handlePaymentWebhook } from '@/features/subscriptions/services/webhook-route';

type RouteContext = { params: Promise<{ provider: string }> };

export async function POST(request: Request, context: RouteContext): Promise<Response> {
  const { provider } = await context.params;
  return handlePaymentWebhook(request, provider);
}
