// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import fr from '@/messages/fr.json';
import { HomeIntro } from '../components/HomeIntro';

afterEach(cleanup);

describe('HomeIntro', () => {
  it('affiche le titre principal, la description et la mention provisoire', () => {
    render(
      <HomeIntro
        title={fr.home.title}
        description={fr.home.description}
        notice={fr.home.provisionalNotice}
      />,
    );

    expect(screen.getByRole('heading', { level: 1, name: 'Nearesto' })).toBeTruthy();
    expect(screen.getByText(fr.home.description)).toBeTruthy();
    // Testing Library normalise les espaces insécables dans la recherche : on compare donc
    // le contenu exact du nœud pour vérifier que l'espace insécable est bien conservé.
    expect(screen.getByText(/Page provisoire/).textContent).toBe(fr.home.provisionalNotice);
  });

  it('expose un seul repère principal et un seul titre de premier niveau', () => {
    render(<HomeIntro title="Titre" description="Description" notice="Mention" />);

    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });
});
