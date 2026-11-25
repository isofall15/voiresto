import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { root } from './helpers';

// Région des fonctions Vercel (phase 16, docs/scalability.md section 14.7). Sans réglage, les fonctions tournent à Washington (iad1) :
// chaque recherche ferait un aller-retour transatlantique vers la base de production (Irlande, eu-west-1), deux fois (la fonction SQL,
// puis la signature des miniatures). Les fonctions sont donc placées à Dublin, dans la même région que la base.
const config = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8')) as Record<
  string,
  unknown
>;

describe('vercel.json', () => {
  it('place les fonctions dans UNE seule région : Dublin (dub1), la région de la base de production (eu-west-1)', () => {
    expect(config.regions).toEqual(['dub1']);
  });

  it('ne contient que le schéma, les tâches planifiées et les régions : aucune variable, aucun secret, aucune réécriture', () => {
    expect(Object.keys(config).sort()).toEqual(['$schema', 'crons', 'regions']);
  });
});

// Tâche planifiée (phase 19, docs/runbooks/cron.md) : l'expiration des abonnements. Sur le plan gratuit de Vercel (Hobby), une
// expression plus fréquente qu'une fois par jour FAIT ÉCHOUER le déploiement : la planification est donc une heure fixe, chaque jour.
describe('vercel.json : tâches planifiées', () => {
  const crons = config.crons as Array<{ path: string; schedule: string }>;

  it('déclare l’expiration des abonnements, appelée en GET sur la route de la tâche', () => {
    expect(crons.map((cron) => cron.path)).toEqual(['/api/cron/expire-subscriptions']);
  });

  it('la planification est quotidienne (minute et heure fixes) : compatible avec le plan gratuit', () => {
    for (const cron of crons) {
      expect(cron.schedule).toMatch(/^\d{1,2} \d{1,2} \* \* \*$/);
      const [minute, hour] = cron.schedule.split(' ').map(Number);
      expect(minute).toBeGreaterThanOrEqual(0);
      expect(minute).toBeLessThanOrEqual(59);
      expect(hour).toBeGreaterThanOrEqual(0);
      expect(hour).toBeLessThanOrEqual(23);
    }
  });

  it('ne porte aucun secret dans l’adresse : le secret est la variable CRON_SECRET, envoyée par Vercel', () => {
    for (const cron of crons) {
      expect(cron.path).toMatch(/^\/api\/cron\/[a-z-]+$/);
      expect(JSON.stringify(cron)).not.toMatch(/secret|token|key/i);
    }
  });

  it('chaque tâche déclarée a sa route dans le code', () => {
    for (const cron of crons) {
      const route = join(root, 'src', 'app', ...cron.path.split('/').filter(Boolean), 'route.ts');
      expect(readFileSync(route, 'utf8')).toContain('export async function GET');
    }
  });
});
