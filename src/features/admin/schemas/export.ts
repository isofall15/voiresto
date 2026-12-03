import { z } from 'zod';
import { locales } from '@/i18n/config';

const field = z.string().max(300).optional();

/** Demande d'export : la langue et les filtres de l'adresse de la liste (validés une seconde fois par chaque liste). */
export const exportRequestSchema = z.strictObject({
  locale: z.enum(locales),
  query: z.strictObject({
    status: field,
    country: field,
    unit: field,
    from: field,
    to: field,
    s: field,
  }),
});
