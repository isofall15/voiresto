import { getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { Heading } from '@/components/ui/Heading';
import { Text } from '@/components/ui/Text';
import { Link } from '@/i18n/navigation';
import type { Profile } from '../queries/load-profile';
import type { DialOption } from '../services/split-phone';
import { ProfileForm } from './ProfileForm';

type ProfileScreenProps = {
  profile: Profile;
  /** Pays et indicatifs de la table `countries` (lus par la page, qui assemble les fonctionnalités). */
  dialOptions: readonly DialOption[];
};

/** Page « Mon profil » : titre, une phrase d'explication, le formulaire et le retour au tableau de bord. */
export async function ProfileScreen({ profile, dialOptions }: ProfileScreenProps) {
  const t = await getTranslations('profile');

  return (
    <main className="flex-1 py-8">
      <Container>
        <div className="mx-auto flex w-full max-w-md flex-col gap-6">
          <Heading level={1}>{t('title')}</Heading>
          <Text>{t('intro')}</Text>
          <ProfileForm initial={profile} dialOptions={dialOptions} />
          <Link href="/dashboard" className="text-center font-bold text-green-700 underline">
            {t('back')}
          </Link>
        </div>
      </Container>
    </main>
  );
}
