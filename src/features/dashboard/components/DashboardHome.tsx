import type { ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { buttonClasses } from '@/components/ui/Button';
import { Heading } from '@/components/ui/Heading';
import { Icon } from '@/components/ui/Icon';
import { Text } from '@/components/ui/Text';
import { Link } from '@/i18n/navigation';

type DashboardHomeProps = {
  /** Nom complet du restaurateur connecté. */
  name: string;
  /** Bouton de déconnexion, fourni par la page (la fonctionnalité d'authentification le porte). */
  signOut: ReactNode;
};

/**
 * Accueil minimal de l'espace restaurateur : le nom de l'utilisateur connecté, l'accès à « Mon profil » et le bouton de
 * déconnexion. Le reste de l'espace (restaurants, menus) viendra avec ses fonctionnalités.
 */
export async function DashboardHome({ name, signOut }: DashboardHomeProps) {
  const t = await getTranslations('dashboard');

  return (
    <main className="flex-1 py-8">
      <Container className="flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <Heading level={1}>{t('welcome', { name })}</Heading>
          <Text>{t('intro')}</Text>
        </div>
        <div className="flex max-w-md flex-col gap-3">
          <Link
            href="/dashboard/profile"
            className={buttonClasses({ variant: 'primary', fullWidth: true })}
          >
            <Icon name="user" />
            {t('profileLink')}
          </Link>
          {signOut}
        </div>
      </Container>
    </main>
  );
}
