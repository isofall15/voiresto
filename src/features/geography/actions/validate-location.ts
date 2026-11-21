'use server';

import { ValidationError } from '@/lib/security/errors';
import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import { loadGeoChainContext } from '../queries/geography-reads';
import { validateLocationSchema } from '../schemas/geography';
import { checkGeoChain } from '../services/chain';
import { checkPointPlausibility } from '../services/plausibility';
import type { GeoChainIssue } from '../types/geography';

/** Clé de champ du problème, telle que l'interface la retrouve (`unitIds.<position>`, `level.<code>`, `countryId`...). */
function fieldOf(issue: GeoChainIssue): string {
  switch (issue.code) {
    case 'country_unknown':
      return 'countryId';
    case 'required_level_missing':
      return `level.${issue.levelCode ?? ''}`;
    case 'manual_locality_conflict':
      return 'manualLocality';
    default:
      return issue.index === undefined ? 'unitIds' : `unitIds.${issue.index}`;
  }
}

/**
 * Validation SERVEUR d'un emplacement (prompt 13) : la chaîne géographique (chaque identifiant appartient bien au pays et au
 * parent choisis, niveaux obligatoires présents, aucun niveau inexistant imposé) et le point GPS (bornes par le schéma, puis
 * plausibilité par rapport à l'emprise du pays). Le navigateur est une source non fiable : tout est revérifié ici avec l'état
 * courant de la base, sans se fier à l'interface.
 *
 * Cette action ne ENREGISTRE rien : l'enregistrement d'un restaurant (prompt 14) rappellera les mêmes contrôles avant
 * d'écrire. Elle renvoie :
 *  - une erreur de validation avec des CODES par champ si la chaîne est incohérente (jamais un message technique) ;
 *  - sinon des AVERTISSEMENTS de plausibilité du point (hors du pays, latitude et longitude probablement inversées) : un
 *    avertissement n'est jamais un refus, un point proche d'une frontière reste accepté.
 * Droit d'accès : un compte connecté (la saisie d'un emplacement n'a de sens que pour un restaurateur).
 */
export const validateLocationAction = safeAction({
  name: 'geography.validate-location',
  access: { kind: 'user' },
  rateLimit: RATE_LIMIT_RULES.write,
  schema: validateLocationSchema,
  handler: async ({ input }) => {
    const { context, bounds } = await loadGeoChainContext(input.countryId, input.unitIds);
    const issues = checkGeoChain(
      { countryId: input.countryId, unitIds: input.unitIds, manualLocality: input.manualLocality },
      context,
    );
    if (issues.length > 0) {
      const fieldErrors: Record<string, string[]> = {};
      for (const issue of issues) (fieldErrors[fieldOf(issue)] ??= []).push(issue.code);
      throw new ValidationError(fieldErrors);
    }

    return {
      warnings: checkPointPlausibility(
        { latitude: input.latitude, longitude: input.longitude },
        bounds,
      ),
      // Une localité saisie à la main part à la modération : la base pose la date du signalement à l'enregistrement.
      manualLocalityFlagged: input.manualLocality !== null,
    };
  },
});
