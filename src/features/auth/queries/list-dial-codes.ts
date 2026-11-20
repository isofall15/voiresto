import 'server-only';
import { unstable_cache } from 'next/cache';
import { z } from 'zod';
import type { Locale } from '@/i18n/config';
import { logger } from '@/lib/security/logger';
import { createPublicClient } from '@/lib/supabase/public';
import type { DialCodeOption } from '../types/dial-code';

export type { DialCodeOption };

// Forme attendue d'une ligne de la table : contrôlée à la lecture (la base est fiable, mais jamais « présumée »).
const rowSchema = z.object({
  iso2: z.string().regex(/^[A-Z]{2}$/),
  dial_code: z.string().regex(/^[1-9][0-9]{0,3}$/),
  names: z.record(z.string(), z.unknown()),
});

/** Délai maximal de la lecture à l'exécution : la page d'inscription ne doit jamais rester suspendue à la base. */
const READ_TIMEOUT_MS = 5000;

/**
 * Délai de la lecture à la construction : personne n'attend, et un poste chargé dépasse 5 secondes (constaté le 20/11/2026 :
 * les cinq lectures de la construction ont expiré, les pages ont été construites sans liste de pays).
 */
const BUILD_READ_TIMEOUT_MS = 30_000;

function readTimeoutMs(): number {
  return process.env.NEXT_PHASE === 'phase-production-build'
    ? BUILD_READ_TIMEOUT_MS
    : READ_TIMEOUT_MS;
}

/** Durée de validité de la liste en cache : celle de la page d'inscription (`revalidate` de la page). */
const CACHE_SECONDS = 3600;

/**
 * Lecture des pays dans la base, MISE EN CACHE par le cache de données de Next.js (clé unique pour toutes les langues,
 * étiquette « countries » pour une invalidation à la demande).
 *
 * Pourquoi un cache à ce niveau, et pas seulement la page statique : l'action d'inscription pose un cookie, donc Next.js
 * refait le rendu de la page d'inscription DANS la requête de l'action. Sans cache, ce rendu relisait la table à chaque
 * inscription, et une lecture lente (base chargée) faisait échouer l'inscription elle-même alors que le compte était créé
 * (défaut constaté le 20/11/2026). Avec le cache, après une première lecture réussie (construction ou régénération), ni ce
 * rendu ni la régénération horaire ne dépendent plus de la base : une entrée périmée est servie pendant qu'une lecture neuve
 * se fait en arrière-plan, et une lecture en échec n'est jamais mémorisée.
 *
 * La validation de chaque ligne est faite ICI, avant la mise en cache : une ligne inattendue n'entre jamais dans le cache.
 */
const readCountries = unstable_cache(
  async () => {
    const { data, error } = await createPublicClient()
      .from('countries')
      .select('iso2, dial_code, names')
      .abortSignal(AbortSignal.timeout(readTimeoutMs()));
    if (error) throw new Error(`Lecture des pays impossible (code ${error.code})`);
    return z.array(rowSchema).parse(data);
  },
  ['auth-dial-codes'],
  { revalidate: CACHE_SECONDS, tags: ['countries'] },
);

/**
 * Liste des pays de la table `countries` avec leur indicatif téléphonique, triés par nom dans la langue de la page.
 *
 * Lecture publique (aucun cookie, la page reste statique et régénérée périodiquement) : tous les pays de la table, qu'ils
 * soient ouverts ou non au lancement : le téléphone d'un restaurateur peut être celui de n'importe quel pays. Aucun
 * indicatif n'est écrit en dur dans le code.
 *
 * En cas d'échec de la lecture (base injoignable, délai dépassé, ligne inattendue) ET sans entrée en cache, l'incident est
 * journalisé, puis :
 *  - à la construction, en développement et dans les tests : la liste est VIDE et le formulaire se replie sur un champ libre
 *    où l'on tape le numéro avec son indicatif (« + ») ; la construction réussit ainsi sans base (intégration continue) ;
 *  - en production, à l'exécution : l'erreur est RELANCÉE. La page étant régénérée toutes les heures, une liste vide serait
 *    conservée en cache pendant une heure pour tous les visiteurs (défaut constaté le 20/11/2026). Relancer l'erreur fait
 *    échouer la seule régénération : Next.js continue de servir la page précédente (complète) et retente à la requête suivante.
 */
export async function listDialCodes(locale: Locale): Promise<DialCodeOption[]> {
  try {
    const rows = await readCountries();
    const options: DialCodeOption[] = [];
    for (const row of rows) {
      const name = row.names[locale] ?? row.names.fr;
      if (typeof name !== 'string' || name.length === 0) continue;
      options.push({
        iso2: row.iso2,
        dialCode: row.dial_code,
        label: `${name} (+${row.dial_code})`,
      });
    }
    const collator = new Intl.Collator(locale);
    return options.sort((a, b) => collator.compare(a.label, b.label));
  } catch (error) {
    logger.error('dial_codes_unavailable', { cause: error });
    if (mayFallBackToEmptyList()) return [];
    throw new Error('Liste des indicatifs indisponible : la page n’est pas régénérée', {
      cause: error,
    });
  }
}

/** Une liste vide peut être publiée à la construction, en développement et dans les tests, jamais en production à l'exécution. */
function mayFallBackToEmptyList(): boolean {
  return (
    process.env.NODE_ENV !== 'production' || process.env.NEXT_PHASE === 'phase-production-build'
  );
}
