import { notFound } from 'next/navigation';
import { requireLocale } from '@/i18n/request-locale';

// Le layout n'accepte que les langues générées ; cette page, elle, reçoit toute adresse inconnue.
export const dynamicParams = true;

type CatchAllProps = { params: Promise<{ locale: string; rest: string[] }> };

// Toute adresse inconnue sous une langue valide affiche la page « introuvable » localisée.
export default async function CatchAllPage({ params }: CatchAllProps) {
  await requireLocale(params);
  notFound();
}
