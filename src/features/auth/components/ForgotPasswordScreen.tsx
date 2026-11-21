import { getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { Heading } from '@/components/ui/Heading';
import { Text } from '@/components/ui/Text';
import type { Locale } from '@/i18n/config';
import { ForgotPasswordForm } from './ForgotPasswordForm';

type ForgotPasswordScreenProps = {
  locale: Locale;
};

/**
 * Page « mot de passe oublié » : titre, une phrase d'explication et le formulaire (un seul champ), en une seule colonne. La page est
 * STATIQUE (aucun cookie lu, mise en cache) : le défi éventuel est décidé par le serveur au moment de l'envoi, jamais au
 * chargement de la page.
 */
export async function ForgotPasswordScreen({ locale }: ForgotPasswordScreenProps) {
  const t = await getTranslations('auth.forgot');

  return (
    <main className="flex-1 py-8">
      <Container>
        <div className="mx-auto flex w-full max-w-md flex-col gap-6">
          <Heading level={1}>{t('title')}</Heading>
          <Text>{t('intro')}</Text>
          <ForgotPasswordForm locale={locale} />
        </div>
      </Container>
    </main>
  );
}
