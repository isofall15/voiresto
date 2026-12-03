import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { Heading } from '@/components/ui/Heading';
import { SecondFactorForm } from '@/features/admin/components/SecondFactorForm';
import { loadSecondFactorState } from '@/features/admin/queries/second-factor-state';
import { SignOutButton } from '@/features/auth/components/SignOutButton';
import { isSupportedLocale } from '@/i18n/config';
import { redirect } from '@/i18n/navigation';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';
import { isAdministrator } from '@/lib/security/guards';
import { requireUserOrRedirect } from '@/lib/security/page-guard';

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: 'admin.mfa' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

// Double authentification : la seule page d'administration ouverte à un administrateur qui n'a qu'un facteur.
export default async function SecondFactorPage({ params }: LocaleParams) {
  const locale = await requireLocale(params);
  const context = await requireUserOrRedirect(locale);
  if (!isAdministrator(context.roles)) notFound();

  const state = await loadSecondFactorState(context);
  if (state === 'done') redirect({ href: '/admin', locale });
  const t = await getTranslations('admin.mfa');

  return (
    <main className="flex-1 py-8">
      <Container className="flex max-w-md flex-col gap-6">
        <Heading level={1}>{t('title')}</Heading>
        <SecondFactorForm locale={locale} mode={state === 'verify' ? 'verify' : 'enrol'} />
        <SignOutButton locale={locale} />
      </Container>
    </main>
  );
}
