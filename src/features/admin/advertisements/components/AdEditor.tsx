import type { ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { Alert } from '@/components/ui/Alert';
import { Heading } from '@/components/ui/Heading';
import { Text } from '@/components/ui/Text';
import { AD_IMAGE } from '@/features/advertisements/services/placements';
import Image from 'next/image';
import { BackLink } from '../../components/BackLink';

type AdEditorProps = {
  title: string;
  form: ReactNode;
  /** Absent à la création : l'image s'ajoute une fois la publicité enregistrée. */
  image?: { url: string | null; alt: string; upload: ReactNode };
};

/** Page d'une publicité : ses champs, puis son image et son aperçu. */
export async function AdEditor({ title, form, image }: AdEditorProps) {
  const t = await getTranslations('admin.ads');

  return (
    <main className="py-8">
      <Container className="flex flex-col gap-6">
        <BackLink href="/admin/advertisements">{t('back')}</BackLink>
        <Heading level={1}>{title}</Heading>
        {image ? (
          <section className="flex flex-col gap-3">
            <Heading level={2}>{t('imageTitle')}</Heading>
            {image.url ? (
              <Image
                src={image.url}
                alt={image.alt}
                width={AD_IMAGE.width}
                height={AD_IMAGE.height}
                unoptimized
                className="h-auto w-full max-w-xl rounded-lg border border-line"
              />
            ) : (
              <Alert tone="warning">{t('noImage')}</Alert>
            )}
            {image.upload}
          </section>
        ) : (
          <Text>{t('imageAfter')}</Text>
        )}
        {form}
      </Container>
    </main>
  );
}
