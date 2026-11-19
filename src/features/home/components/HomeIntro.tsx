import { Container } from '@/components/layout/Container';
import { Alert } from '@/components/ui/Alert';
import { Heading } from '@/components/ui/Heading';
import { Text } from '@/components/ui/Text';

type HomeIntroProps = {
  title: string;
  description: string;
  notice: string;
};

/** Présentation provisoire de la page d'accueil. Les textes viennent des fichiers de traduction. */
export function HomeIntro({ title, description, notice }: HomeIntroProps) {
  return (
    <main className="flex-1 py-8">
      <Container className="flex flex-col gap-4">
        <Heading level={1}>{title}</Heading>
        <Text>{description}</Text>
        <Alert tone="info">{notice}</Alert>
      </Container>
    </main>
  );
}
