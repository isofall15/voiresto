import createMiddleware from 'next-intl/middleware';
import { routing } from './i18n/routing';

// Le proxy ne sert qu'à rediriger la racine « / » vers la langue du visiteur : choix mémorisé,
// sinon langue du navigateur, sinon français. Les pages /fr, /en, etc. n'y passent pas, ce qui
// les garde sans cookie et donc mises en cache. La destination est toujours construite à partir
// de la liste blanche des langues, jamais d'un paramètre de requête.
export default createMiddleware(routing);

export const config = {
  matcher: ['/'],
};
