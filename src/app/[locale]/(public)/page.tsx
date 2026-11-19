import { HomeIntro } from '@/features/home/components/HomeIntro';
import fr from '@/messages/fr.json';

// La page ne fait qu'assembler une fonctionnalité (CLAUDE.md, section 3).
export default function HomePage() {
  return (
    <HomeIntro
      title={fr.home.title}
      description={fr.home.description}
      notice={fr.home.provisionalNotice}
    />
  );
}
