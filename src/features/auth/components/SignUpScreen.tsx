import { getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { Heading } from '@/components/ui/Heading';
import { Text } from '@/components/ui/Text';
import { SignUpForm } from './SignUpForm';

/** Page d'inscription : titre, une phrase d'explication et le formulaire, en une seule colonne. */
export async function SignUpScreen() {
  const t = await getTranslations('auth.signup');

  return (
    <main className="flex-1 py-8">
      <Container>
        <div className="mx-auto flex w-full max-w-md flex-col gap-6">
          <Heading level={1}>{t('title')}</Heading>
          <Text>{t('intro')}</Text>
          <SignUpForm />
        </div>
      </Container>
    </main>
  );
}
