'use client';

import { useTranslations } from 'next-intl';
import { Container } from '@/components/layout/Container';
import { Button } from '@/components/ui/Button';
import { Heading } from '@/components/ui/Heading';
import { Text } from '@/components/ui/Text';

type ErrorBoundaryProps = {
  error: Error & { digest?: string };
  reset: () => void;
};

/**
 * Page d'erreur de la langue (erreur survenue pendant le rendu d'une page ou d'un composant). Elle n'affiche JAMAIS de
 * détail technique : ni message, ni trace, ni nom d'erreur. En production, Next.js remplace d'ailleurs le message
 * d'origine par un message générique et fournit une EMPREINTE (`digest`) : c'est l'identifiant de corrélation, écrit
 * dans les journaux du serveur avec l'erreur complète (src/instrumentation.ts) et affiché ici pour le support.
 */
export default function ErrorBoundary({ error, reset }: ErrorBoundaryProps) {
  const t = useTranslations('errors.boundary');

  return (
    <main className="flex-1 py-12">
      <Container className="flex flex-col items-start gap-4" role="alert">
        <Heading level={1}>{t('title')}</Heading>
        <Text>{t('description')}</Text>
        {error.digest ? (
          <Text tone="muted">{t('reference', { errorId: error.digest })}</Text>
        ) : null}
        <Button onClick={reset}>{t('retry')}</Button>
      </Container>
    </main>
  );
}
