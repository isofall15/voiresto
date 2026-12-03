import type { ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { Alert } from '@/components/ui/Alert';
import { Card } from '@/components/ui/Card';
import { Heading } from '@/components/ui/Heading';
import { Icon } from '@/components/ui/Icon';
import { Text } from '@/components/ui/Text';
import { Link } from '@/i18n/navigation';
import type { AdminSection } from '../services/sections';

type AdminOverviewProps = {
  sections: AdminSection[];
  signOut: ReactNode;
};

/** Accueil de l'espace d'administration : une grande carte par rubrique autorisée. */
export async function AdminOverview({ sections, signOut }: AdminOverviewProps) {
  const t = await getTranslations('admin');

  return (
    <main className="py-8">
      <Container className="flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <Heading level={1}>{t('title')}</Heading>
          {sections.length > 0 ? <Text>{t('overview.intro')}</Text> : null}
        </div>
        {sections.length === 0 ? <Alert tone="info">{t('overview.empty')}</Alert> : null}
        <ul className="grid gap-3 md:grid-cols-2">
          {sections.map((section) => (
            <li key={section.key}>
              <Card>
                <Link href={section.href} className="flex min-h-24 items-center gap-4 p-4 hover:bg-green-50">
                  <Icon name={section.icon} size="lg" className="shrink-0 text-green-700" />
                  <span className="flex flex-col gap-1">
                    <span className="text-lg font-bold text-green-800 underline">{t(`nav.${section.key}`)}</span>
                    <span className="text-base text-ink">{t(`overview.${section.key}Text`)}</span>
                  </span>
                </Link>
              </Card>
            </li>
          ))}
        </ul>
        <div className="flex max-w-md flex-col">{signOut}</div>
      </Container>
    </main>
  );
}
