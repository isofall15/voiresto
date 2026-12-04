'use server';

import { AD_BUCKET, AD_IMAGE } from '@/features/advertisements/services/placements';
import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import type { DbClient } from '@/lib/security/identity';
import type { AdminOutcome, AdminResult } from '../../schemas/outcomes';
import { readWriteError } from '../../services/admin-rpc';
import { prepareAdImageSchema, registerAdImageSchema } from '../schemas/advertisement';
import { verifyBanner } from '../services/banner-check';

/**
 * Envoi de l'image d'une publicité (« ads:manage »), en deux temps comme les photos des restaurants : le serveur choisit le
 * nom du fichier et délivre une adresse d'envoi à usage unique ; après l'envoi, il relit le fichier et le contrôle (type
 * réel, taille, dimensions) avant de le rattacher. Un fichier refusé est supprimé.
 */
export const prepareAdImageAction = safeAction({
  name: 'admin.ad_image_prepare',
  access: { kind: 'permission', permission: 'ads:manage' },
  rateLimit: RATE_LIMIT_RULES.admin,
  schema: prepareAdImageSchema,
  handler: async ({
    input,
    auth,
  }): Promise<{ outcome: AdminOutcome; upload: { path: string; token: string } | null }> => {
    const ad = await auth.supabase.from('advertisements').select('id').eq('id', input.adId).maybeSingle();
    if (ad.error) readWriteError(ad.error, 'Lecture d’une publicité');
    if (!ad.data) return { outcome: 'not_found', upload: null };

    const path = `${crypto.randomUUID()}.${input.format}`;
    const signed = await auth.supabase.storage.from(AD_BUCKET).createSignedUploadUrl(path);
    if (signed.error) throw new Error('Préparation de l’envoi impossible');
    return { outcome: 'done', upload: { path, token: signed.data.token } };
  },
});

/** Supprime un fichier qu'aucune publicité n'utilise (plus). */
async function removeUnused(supabase: DbClient, path: string): Promise<void> {
  const used = await supabase.from('advertisements').select('id').eq('image_path', path).limit(1);
  if (used.error || used.data.length > 0) return;
  await supabase.storage.from(AD_BUCKET).remove([path]);
}

export const registerAdImageAction = safeAction({
  name: 'admin.ad_image',
  access: { kind: 'permission', permission: 'ads:manage' },
  rateLimit: RATE_LIMIT_RULES.admin,
  schema: registerAdImageSchema,
  audit: {
    action: 'admin.ad_image',
    resourceType: 'advertisement',
    resourceId: (input) => input?.adId,
  },
  handler: async ({ input, auth }): Promise<AdminResult> => {
    const ad = await auth.supabase.from('advertisements').select('image_path').eq('id', input.adId).maybeSingle();
    if (ad.error) readWriteError(ad.error, 'Lecture d’une publicité');
    if (!ad.data) return { outcome: 'not_found' };

    const bucket = auth.supabase.storage.from(AD_BUCKET);
    const file = await bucket.download(input.path);
    // Le seau refuse déjà plus de 512 Kio ; le contrôle reste fait ici sur les octets reçus.
    const valid =
      !file.error &&
      file.data !== null &&
      file.data.size <= AD_IMAGE.maxBytes &&
      verifyBanner(new Uint8Array(await file.data.arrayBuffer()), input.path);
    if (!valid) {
      await removeUnused(auth.supabase, input.path);
      return { outcome: 'invalid_image' };
    }

    const updated = await auth.supabase
      .from('advertisements')
      .update({ image_path: input.path })
      .eq('id', input.adId)
      .select('id');
    if (updated.error) {
      await removeUnused(auth.supabase, input.path);
      readWriteError(updated.error, 'Image d’une publicité');
    }
    const previous = ad.data.image_path;
    if (previous && previous !== input.path) await removeUnused(auth.supabase, previous);
    return { outcome: 'done' };
  },
});
