import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { findPersonalData } from '../e2e/helpers/personal-data';
import { root } from './helpers';

// Contrôle des journaux (prompt 28) : le détecteur qui relit le journal du serveur à la fin des parcours sait reconnaître
// ce qu'un journal ne doit pas contenir, et ne crie pas pour un journal sain. Les valeurs sont inventées, et les formes de
// jetons assemblées à l'exécution pour ne pas ressembler à des secrets dans le dépôt.

const kinds = (line: string, secrets: string[] = []) =>
  findPersonalData(line, secrets).map((finding) => finding.kind);

describe('détecteur de données personnelles dans les journaux', () => {
  it.each([
    ['adresse e-mail', '{"event":"x","detail":"compte aminata.essai@exemple.test"}'],
    ['numéro de téléphone', '{"event":"x","detail":"+221 76 555 44 33"}'],
    ['numéro de téléphone', '{"event":"x","detail":"00221765554433"}'],
    ['numéro de téléphone', '{"event":"x","phone":"771234567"}'],
    ['adresse IP', '{"event":"x","detail":"requête de 10.24.113.7"}'],
    ['position précise', '{"event":"x","latitude":14.69281}'],
    ['position précise', 'GET /fr/search?lat=14.69281&lng=-17.44671'],
    ['position précise', '{"event":"x","detail":"14.69281, -17.44671"}'],
    ['jeton ou clé', ['Authorization: Bearer', 'abcdefghij0123456789'].join(' ')],
    ['jeton ou clé', ['eyJ' + 'hbGciOiJIUzI1', 'eyJ' + 'zdWIiOiJlc3Nh', 'signature'].join('.')],
    ['jeton ou clé', ['sk', 'test', 'essai0123456789'].join('_')],
  ])('signale : %s', (kind, line) => {
    expect(kinds(line)).toContain(kind);
  });

  it('signale une valeur secrète connue, sans jamais la recopier', () => {
    const secret = 'essai-valeur-connue-123';
    const found = findPersonalData(`ligne saine\n{"detail":"${secret}"}`, [secret]);
    expect(found).toEqual([{ kind: 'secret d’essai', line: 2 }]);
    expect(JSON.stringify(found)).not.toContain(secret);
  });

  it('laisse passer le journal ordinaire du serveur', () => {
    const log = [
      '▲ Next.js 16.4.6',
      '- Local:         http://localhost:3100',
      '- Network:       http://172.20.192.1:3100',
      '✓ Ready in 374ms',
      '{"level":"info","time":"2026-12-05T12:07:40.792Z","event":"search_served","resultCount":1,"durationMs":95}',
      '{"level":"info","time":"2026-12-05T00:00:00+00:00","event":"request_rejected","errorId":"err_a3bab743ba47","requestId":"req_1e334caec9779827"}',
      '{"event":"x","restaurantId":"41000000-0000-0000-0000-771234567001","version":"16.4.6","ip":"[expurgé]"}',
      "Error: échec { digest: '2217712345' }",
      'connexion refusée sur 127.0.0.1:54421 puis 0.0.0.0:3100',
      '',
    ].join('\n');
    expect(findPersonalData(log, ['essai-valeur-connue-123'])).toEqual([]);
  });

  it('tous les parcours se terminent par ce contrôle', () => {
    const config = readFileSync(join(root, 'playwright.config.ts'), 'utf8');
    expect(config).toContain("globalTeardown: './tests/e2e/helpers/server-log-teardown.ts'");
  });
});
