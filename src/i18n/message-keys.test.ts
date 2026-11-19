import { useTranslations } from 'next-intl';
import { describe, expect, it } from 'vitest';

// Ces vérifications sont faites par TypeScript (npm run typecheck) : les clés de traduction sont
// typées à partir de fr.json. Une directive « @ts-expect-error » devient elle-même une erreur
// si la ligne suivante cesse d'être refusée, ce qui protège contre une perte du typage.
// La fonction n'est jamais appelée : elle n'existe que pour être vérifiée par le compilateur.
export function useVerificationDesTypes() {
  const home = useTranslations('home');

  home('title'); // clé existante : acceptée
  // @ts-expect-error clé inexistante : doit être refusée
  home('titel');

  // @ts-expect-error espace de noms inexistant : doit être refusé
  useTranslations('inexistant');

  const errors = useTranslations('errors.notFound');
  errors('backHome'); // clé imbriquée existante : acceptée
  // @ts-expect-error clé imbriquée inexistante : doit être refusée
  errors('introuvable');
}

describe('clés de traduction typées', () => {
  it('sont vérifiées par le compilateur TypeScript', () => {
    expect(typeof useVerificationDesTypes).toBe('function');
  });
});
