import { notFound } from 'next/navigation';
import { DesignSystemShowcase } from '@/features/design-system/components/DesignSystemShowcase';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';

// Seules les langues de la liste blanche existent pour cette page statique : toute autre valeur répond 404 sans rien générer. (Le
// gabarit de langue ne ferme plus ses paramètres depuis la phase 17 : un segment fermé ferme toute la route, y compris les fiches de
// restaurants qui doivent se produire à la demande.)
export const dynamicParams = false;

// La page ne fait qu'assembler une fonctionnalité (CLAUDE.md, section 3). Réservée au développement :
// en production, elle répond 404 (même garde que le layout, par sécurité).
export default async function DesignSystemPage({ params }: LocaleParams) {
  if (process.env.NODE_ENV === 'production') notFound();
  await requireLocale(params);

  return <DesignSystemShowcase />;
}
