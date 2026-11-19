import { Container } from '@/components/layout/Container';
import { Alert } from '@/components/ui/Alert';
import { Heading } from '@/components/ui/Heading';

type SearchIntroProps = {
  title: string;
  notice: string;
};

/** Page de recherche provisoire, remplacée par le moteur de recherche géographique. */
export function SearchIntro({ title, notice }: SearchIntroProps) {
  return (
    <main className="flex-1 py-8">
      <Container className="flex flex-col gap-4">
        <Heading level={1}>{title}</Heading>
        <Alert tone="info">{notice}</Alert>
      </Container>
    </main>
  );
}
