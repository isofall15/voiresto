import { originOf } from './csrf';

/**
 * CORS : AUCUNE ouverture générique (docs/security.md, section 12).
 *
 * Les routes API du site sont same-origin : elles n'envoient aucun en-tête CORS, et un navigateur refuse donc toute
 * lecture de leur réponse depuis un autre site. Si un jour une route doit répondre à une autre origine, elle utilise
 * `corsHeadersFor`, qui n'autorise QUE l'origine de NEXT_PUBLIC_SITE_URL : jamais « * », jamais la valeur reçue
 * recopiée telle quelle, jamais d'identifiants (cookies) partagés avec un autre site.
 *
 * Les webhooks de paiement et les tâches planifiées sont des appels de serveur à serveur : ils n'ont pas besoin de
 * CORS et n'en reçoivent pas.
 */
export function corsHeadersFor(
  requestOrigin: string | null,
  siteUrl: string,
  allowed: { methods?: readonly string[]; headers?: readonly string[] } = {},
): Record<string, string> {
  const site = originOf(siteUrl);
  // Origine absente, « null », étrangère ou égale à « * » : aucun en-tête CORS.
  if (!site || requestOrigin !== site) return {};

  return {
    'Access-Control-Allow-Origin': site,
    'Access-Control-Allow-Methods': (allowed.methods ?? ['GET', 'POST']).join(', '),
    'Access-Control-Allow-Headers': (allowed.headers ?? ['Content-Type']).join(', '),
    // La réponse dépend de l'origine : les caches ne doivent pas la servir à une autre.
    Vary: 'Origin',
    'Access-Control-Max-Age': '600',
  };
}
