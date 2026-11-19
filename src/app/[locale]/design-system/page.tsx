import { notFound } from 'next/navigation';
import { DesignSystemShowcase } from '@/features/design-system/components/DesignSystemShowcase';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';

// La page ne fait qu'assembler une fonctionnalité (CLAUDE.md, section 3). Réservée au développement :
// en production, elle répond 404 (même garde que le layout, par sécurité).
export default async function DesignSystemPage({ params }: LocaleParams) {
  if (process.env.NODE_ENV === 'production') notFound();
  await requireLocale(params);

  return <DesignSystemShowcase />;
}
