import { getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { Alert } from '@/components/ui/Alert';
import { Heading } from '@/components/ui/Heading';

type DashboardHomeProps = {
  /** Nom complet du restaurateur connecté. */
  name: string;
};

/** Accueil provisoire de l'espace restaurateur : il confirme l'ouverture de session après la vérification de l'e-mail. */
export async function DashboardHome({ name }: DashboardHomeProps) {
  const t = await getTranslations('dashboard');

  return (
    <main className="flex-1 py-8">
      <Container className="flex flex-col gap-4">
        <Heading level={1}>{t('welcome', { name })}</Heading>
        <Alert tone="success">{t('emailConfirmed')}</Alert>
      </Container>
    </main>
  );
}
