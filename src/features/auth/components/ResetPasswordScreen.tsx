import { getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { Heading } from '@/components/ui/Heading';
import type { Locale } from '@/i18n/config';
import { getResetView } from '../services/reset-view';
import { ResetPasswordFlow } from './ResetPasswordFlow';

type ResetPasswordScreenProps = {
  locale: Locale;
};

/**
 * Page de réinitialisation : accessible avec une demande en cours ou un code valable (cookies signés), sinon elle propose de
 * demander un code. La page est rendue à chaque requête (elle lit les cookies) ; la réponse n'est jamais mise en cache.
 */
export async function ResetPasswordScreen({ locale }: ResetPasswordScreenProps) {
  const t = await getTranslations('auth.reset');
  const view = await getResetView();

  return (
    <main className="flex-1 py-8">
      <Container>
        <div className="mx-auto flex w-full max-w-md flex-col gap-6">
          <Heading level={1}>{t('title')}</Heading>
          <ResetPasswordFlow
            initialStep={view.step}
            {...(view.step === 'code' ? { maskedEmail: view.maskedEmail } : {})}
            locale={locale}
          />
        </div>
      </Container>
    </main>
  );
}
