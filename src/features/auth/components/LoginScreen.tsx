import { getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { Heading } from '@/components/ui/Heading';
import { Text } from '@/components/ui/Text';
import type { Locale } from '@/i18n/config';
import { LoginForm } from './LoginForm';

type LoginScreenProps = {
  locale: Locale;
};

/**
 * Page de connexion : titre, une phrase d'explication et le formulaire, en une seule colonne. La page est STATIQUE (aucun
 * cookie, mise en cache) : le proxy redirige vers le tableau de bord un visiteur déjà connecté (src/proxy.ts).
 */
export async function LoginScreen({ locale }: LoginScreenProps) {
  const t = await getTranslations('auth.login');

  return (
    <main className="flex-1 py-8">
      <Container>
        <div className="mx-auto flex w-full max-w-md flex-col gap-6">
          <Heading level={1}>{t('title')}</Heading>
          <Text>{t('intro')}</Text>
          <LoginForm locale={locale} />
        </div>
      </Container>
    </main>
  );
}
