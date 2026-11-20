import { z } from 'zod';

/**
 * Coordonnées GPS (WGS 84). Les valeurs arrivent du navigateur : nombre ou chaîne décimale (formulaire). Sont refusés :
 * `NaN`, l'infini, l'écriture scientifique, les chaînes vides (qui deviendraient 0 avec une conversion naïve), les
 * valeurs hors bornes, et le point (0, 0) (« Null Island », valeur par défaut d'un GPS en échec, en plein océan).
 * Les valeurs sont arrondies à 6 décimales (environ 11 cm), comme la colonne `numeric(9,6)` de la base.
 *
 * Seul un contrôle de bornes est possible ici ; la vérification que le point se trouve dans le pays du restaurant se
 * fait côté serveur avec l'emprise du pays (docs/database.md, section 4.5).
 */
const DECIMAL = /^-?\d{1,3}(?:\.\d+)?$/;

function coordinate(limit: number) {
  return z
    .union([z.number(), z.string().trim().regex(DECIMAL, { error: 'invalid_decimal' })])
    .transform((value) => (typeof value === 'string' ? Number(value) : value))
    .pipe(z.number().refine(Number.isFinite, { error: 'not_finite' }).min(-limit).max(limit))
    .transform((value) => Math.round(value * 1e6) / 1e6);
}

export const latitudeSchema = coordinate(90);
export const longitudeSchema = coordinate(180);

export const coordinatesSchema = z
  .strictObject({ latitude: latitudeSchema, longitude: longitudeSchema })
  .refine(({ latitude, longitude }) => !(latitude === 0 && longitude === 0), {
    error: 'null_island',
    path: ['latitude'],
  });

export type Coordinates = z.output<typeof coordinatesSchema>;
