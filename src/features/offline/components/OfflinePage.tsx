import { getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { Heading } from '@/components/ui/Heading';
import { Icon } from '@/components/ui/Icon';
import { Text } from '@/components/ui/Text';
import { RecentRestaurants } from './RecentRestaurants';

/** Page hors connexion : pictogramme, phrase courte, bouton de reprise et derniers restaurants consultés. */
export async function OfflinePage() {
  const t = await getTranslations('pwa.page');

  return (
    <main className="flex-1 py-8">
      <Container className="flex flex-col gap-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <Icon name="wifiOff" size="xl" className="size-16 text-green-700" />
          <Heading level={1}>{t('title')}</Heading>
          <Text tone="muted">{t('hint')}</Text>
        </div>
        <RecentRestaurants retryLabel={t('retry')} />
      </Container>
    </main>
  );
}
