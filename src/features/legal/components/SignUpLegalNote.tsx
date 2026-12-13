import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { Text } from '@/components/ui/Text';
import { Link } from '@/i18n/navigation';
import { LEGAL_PATHS } from '../documents';

/**
 * Information affichée sous le formulaire d'inscription : les conditions et la politique de confidentialité. Les liens ouvrent
 * un nouvel onglet pour ne pas faire perdre la saisie en cours.
 */
export async function SignUpLegalNote() {
  const t = await getTranslations('legal');
  const link = (href: string) =>
    function LegalLink(chunks: ReactNode) {
      return (
        <Link
          href={href}
          target="_blank"
          rel="noopener"
          prefetch={false}
          className="font-bold text-green-800 underline"
        >
          {chunks}
        </Link>
      );
    };

  return (
    <Text tone="muted">{t.rich('signUpNote', { terms: link(LEGAL_PATHS.terms), privacy: link(LEGAL_PATHS.privacy) })}</Text>
  );
}
