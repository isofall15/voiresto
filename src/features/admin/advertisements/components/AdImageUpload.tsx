'use client';

import { useRef, useState, type ChangeEvent } from 'react';
import { useTranslations } from 'next-intl';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import { AD_BUCKET } from '@/features/advertisements/services/placements';
import { useRouter } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/client';
import { useIsHydrated } from '@/lib/utils/use-is-hydrated';
import { ActionProblem, type Problem } from '../../components/ActionProblem';
import { prepareAdImageAction, registerAdImageAction } from '../actions/ad-image';
import { prepareBanner, type BannerError, type PreparedBanner } from '../services/prepare-banner';

export type BannerUploader = (target: { path: string; token: string }, blob: Blob) => Promise<boolean>;

/** Envoi direct au stockage avec le jeton à usage unique délivré par le serveur. */
const browserUploader: BannerUploader = async (target, blob) => {
  const { error } = await createClient()
    .storage.from(AD_BUCKET)
    .uploadToSignedUrl(target.path, target.token, blob, { contentType: blob.type });
  return error === null;
};

type Message = BannerError | 'invalid' | 'failed' | 'saved';

type AdImageUploadProps = {
  adId: string;
  hasImage: boolean;
  /** Préparation et envoi : remplaçables dans les tests. */
  prepare?: (file: File) => Promise<PreparedBanner | BannerError>;
  uploader?: BannerUploader;
};

/** Choisir l'image : elle est recadrée en bannière, envoyée, puis contrôlée par le serveur. */
export function AdImageUpload({ adId, hasImage, prepare = prepareBanner, uploader = browserUploader }: AdImageUploadProps) {
  const t = useTranslations('admin.ads');
  const router = useRouter();
  const hydrated = useIsHydrated();
  const lock = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const label = hasImage ? t('imageReplace') : t('imageChoose');

  async function send(file: File): Promise<void> {
    const banner = await prepare(file);
    if (typeof banner === 'string') return setMessage(banner);

    const prepared = await prepareAdImageAction({ adId, format: banner.format });
    if (!prepared.ok) return setProblem(prepared.error.code);
    if (!prepared.data.upload) return setMessage('failed');
    if (!(await uploader(prepared.data.upload, banner.blob))) return setMessage('failed');

    const registered = await registerAdImageAction({ adId, path: prepared.data.upload.path });
    if (!registered.ok) return setProblem(registered.error.code);
    if (registered.data.outcome !== 'done') return setMessage('invalid');
    setMessage('saved');
    router.refresh();
  }

  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || lock.current) return;
    lock.current = true;
    setPending(true);
    setMessage(null);
    setProblem(null);
    try {
      await send(file);
    } catch {
      setProblem('OFFLINE');
    }
    setPending(false);
    lock.current = false;
  }

  return (
    <div className="flex flex-col gap-3">
      <Text>{t('imageHint')}</Text>
      {message ? (
        <Alert tone={message === 'saved' ? 'success' : 'error'}>{t(`imageMessages.${message}`)}</Alert>
      ) : null}
      {problem ? <ActionProblem problem={problem} /> : null}
      <input ref={inputRef} type="file" accept="image/*" hidden tabIndex={-1} aria-label={label} onChange={choose} />
      <Button
        variant="outline"
        icon="camera"
        fullWidth
        disabled={!hydrated}
        loading={pending}
        loadingLabel={t('imageSending')}
        onClick={() => inputRef.current?.click()}
      >
        {label}
      </Button>
    </div>
  );
}
