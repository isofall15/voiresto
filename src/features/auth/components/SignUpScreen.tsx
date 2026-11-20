import { getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { Heading } from '@/components/ui/Heading';
import { Text } from '@/components/ui/Text';
import type { Locale } from '@/i18n/config';
import { listDialCodes } from '../queries/list-dial-codes';
import { SignUpForm } from './SignUpForm';

type SignUpScreenProps = {
  locale: Locale;
};

/**
 * Page d'inscription : titre, une phrase d'explication et le formulaire, en une seule colonne. La liste des indicatifs
 * est lue dans la table `countries` au chargement de la page (page statique, régénérée périodiquement).
 */
export async function SignUpScreen({ locale }: SignUpScreenProps) {
  const t = await getTranslations('auth.signup');
  const dialOptions = await listDialCodes(locale);

  return (
    <main className="flex-1 py-8">
      <Container>
        <div className="mx-auto flex w-full max-w-md flex-col gap-6">
          <Heading level={1}>{t('title')}</Heading>
          <Text>{t('intro')}</Text>
          <SignUpForm dialOptions={dialOptions} />
        </div>
      </Container>
    </main>
  );
}
