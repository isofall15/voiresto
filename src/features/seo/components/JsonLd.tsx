import { serializeJsonLd } from '../services/json-ld';

/**
 * Bloc de données structurées. Le texte est passé en ENFANT (jamais en HTML brut, que le projet interdit) : le rendu serveur de
 * React n'échappe pas le contenu d'un script en entités, et `serializeJsonLd` neutralise les caractères dangereux. Un bloc de
 * ce type n'est jamais exécuté : la politique de sécurité des contenus ne s'y applique pas.
 */
export function JsonLd({ data }: { data: unknown }) {
  return <script type="application/ld+json">{serializeJsonLd(data)}</script>;
}
