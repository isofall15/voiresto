import { getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { buttonClasses } from '@/components/ui/Button';
import { Heading } from '@/components/ui/Heading';
import { Text } from '@/components/ui/Text';
import { Link } from '@/i18n/navigation';

// Page « introuvable » dans la langue du visiteur (voir aussi [...rest]/page.tsx).
export default async function NotFound() {
  const t = await getTranslations('errors.notFound');

  return (
    <main className="flex-1 py-12">
      <Container className="flex flex-col items-start gap-4">
        <Heading level={1}>{t('title')}</Heading>
        <Text>{t('description')}</Text>
        <Link href="/" className={buttonClasses({ variant: 'primary' })}>
          {t('backHome')}
        </Link>
      </Container>
    </main>
  );
}
