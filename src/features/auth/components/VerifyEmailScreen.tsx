import { getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { Alert } from '@/components/ui/Alert';
import { Heading } from '@/components/ui/Heading';
import { Link } from '@/i18n/navigation';
import { getVerificationView } from '../services/verification-view';
import { VerifyEmailForm } from './VerifyEmailForm';

type VerifyEmailScreenProps = {
  /** Vrai quand la page s'ouvre depuis la connexion (adresse pas encore vérifiée). */
  fromLogin?: boolean;
};

/**
 * Page de vérification : reprend là où l'inscription s'est arrêtée, même après avoir fermé la page (l'adresse vient du
 * cookie signé). Sans vérification en cours (cookie absent ou expiré), elle propose de recommencer l'inscription.
 */
export async function VerifyEmailScreen({ fromLogin = false }: VerifyEmailScreenProps) {
  const t = await getTranslations('auth.verify');
  const view = await getVerificationView();

  return (
    <main className="flex-1 py-8">
      <Container>
        <div className="mx-auto flex w-full max-w-md flex-col gap-6">
          <Heading level={1}>{t('title')}</Heading>
          {view ? (
            <VerifyEmailForm
              maskedEmail={view.maskedEmail}
              initialResendSeconds={view.initialResendSeconds}
              fromLogin={fromLogin}
            />
          ) : (
            <Alert tone="warning" title={t('noPending.title')}>
              <div className="flex flex-col gap-3">
                <span>{t('noPending.text')}</span>
                <Link href="/signup" className="font-bold underline">
                  {t('noPending.action')}
                </Link>
              </div>
            </Alert>
          )}
        </div>
      </Container>
    </main>
  );
}
