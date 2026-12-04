import { z } from 'zod';
import { AD_PLACEMENTS } from '@/features/advertisements/services/placements';
import { parseTargetUrl } from '@/features/advertisements/services/target-url';
import { locales } from '@/i18n/config';
import { AD_STATUSES, validAdText } from '../services/ad-rules';

/** Publicités affichées par page. */
export const ADS_PAGE_SIZE = 20;

const id = z.uuid();
const text = z.string().trim().refine(validAdText, 'invalid_text');

/** L'adresse est normalisée ; toute autre chose qu'une adresse HTTPS publique est refusée. */
export const targetUrlSchema = z.string().transform((value, context) => {
  const url = parseTargetUrl(value);
  if (url === null) {
    context.addIssue({ code: 'custom', message: 'unsafe_url' });
    return z.NEVER;
  }
  return url;
});

const fields = {
  advertiserName: text,
  title: text,
  targetUrl: targetUrlSchema,
  placement: z.enum(AD_PLACEMENTS),
  countryId: id.nullable(),
  locale: z.enum(locales).nullable(),
  startsOn: z.iso.date(),
  endsOn: z.iso.date(),
};

const endsAfterStart = (value: { startsOn: string; endsOn: string }) => value.endsOn >= value.startsOn;
const periodIssue = { path: ['endsOn'], message: 'period' };

export const createAdSchema = z.strictObject(fields).refine(endsAfterStart, periodIssue);

export const updateAdSchema = z
  .strictObject({ ...fields, adId: id, status: z.enum(AD_STATUSES) })
  .refine(endsAfterStart, periodIssue);

export const prepareAdImageSchema = z.strictObject({ adId: id, format: z.enum(['webp', 'jpg']) });

/** Nom de fichier généré par le serveur (le stockage impose la même forme). */
export const AD_IMAGE_PATH = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg)$/;

export const registerAdImageSchema = z.strictObject({ adId: id, path: z.string().regex(AD_IMAGE_PATH) });

export type AdFields = z.output<typeof createAdSchema>;
