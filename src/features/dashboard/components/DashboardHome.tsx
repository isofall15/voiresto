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
  /** Restaurants du restaurateur (cartes, bouton d'ajout, état vide), fournis par la page (fonctionnalité `restaurants`). */
  restaurants?: ReactNode;
  /** Accès à l'espace d'administration, fourni par la page aux seuls comptes d'administration. */
  adminLink?: ReactNode;
};

/**
 * Accueil de l'espace restaurateur : le nom de l'utilisateur connecté, ses restaurants (fournis par la page), l'accès à « Mon
 * profil » et le bouton de déconnexion. Le reste de l'espace (menus) viendra avec ses fonctionnalités.
 */
export async function DashboardHome({ name, signOut, restaurants, adminLink }: DashboardHomeProps) {
  const t = await getTranslations('dashboard');

  return (
    <main className="flex-1 py-8">
      <Container className="flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <Heading level={1}>{t('welcome', { name })}</Heading>
          <Text>{t('intro')}</Text>
        </div>
        {restaurants}
        <div className="flex max-w-md flex-col gap-3">
          <Link
            href="/dashboard/subscriptions"
            className={buttonClasses({ variant: 'primary', fullWidth: true })}
          >
            <Icon name="creditCard" />
            {t('subscriptionsLink')}
          </Link>
          <Link
            href="/dashboard/profile"
            className={buttonClasses({ variant: 'primary', fullWidth: true })}
          >
            <Icon name="user" />
            {t('profileLink')}
          </Link>
          {adminLink}
          {signOut}
        </div>
      </Container>
    </main>
  );
}
