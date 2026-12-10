import { describe, expect, it } from 'vitest';
import type { LogEntry } from '@/lib/security/logger';
import { buildAlertMessage } from '../alert-message';

const BRAND = 'Voiresto';

/** Données qui ne doivent JAMAIS figurer dans une alerte. */
const PERSONAL = [
  'fatou.diop@exemple.com',
  '+221 77 123 45 67',
  '771234567',
  '14.692812, -17.446712',
  // Jeton d'essai assemblé à l'exécution : une valeur complète écrite en clair ferait signaler le fichier par l'analyse des secrets.
  ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxMjM0NTY3ODkwIn0', 'c2lnbmF0dXJlLWVzc2FpLTAwMDA'].join('.'),
  'Bearer abcdefghijklmnopqrstuvwxyz0123456789',
];

function entry(extra: Record<string, unknown>): LogEntry {
  return { level: 'error', time: '2026-12-10T10:00:00.000Z', event: 'server_error', ...extra } as LogEntry;
}

function everythingIn(message: { subject: string; text: string }): string {
  return `${message.subject}\n${message.text}`;
}

describe('message d’alerte : aucune donnée personnelle', () => {
  it('reprend l’événement, le domaine, l’heure et les identifiants techniques', () => {
    const message = buildAlertMessage(
      entry({
        errorId: '3892014471',
        requestId: 'req_abc123',
        path: '/fr/dashboard',
        method: 'GET',
        cause: { name: 'TypeError', code: 'ECONNRESET', message: 'secret interne' },
      }),
      { brand: BRAND },
    );

    expect(message.subject).toBe('[Voiresto] Alerte (erreur du serveur)\u00a0: server_error');
    expect(message.text).toContain('Identifiant d\'erreur\u00a0: 3892014471');
    expect(message.text).toContain('Identifiant de requête\u00a0: req_abc123');
    expect(message.text).toContain('Chemin\u00a0: /fr/dashboard');
    expect(message.text).toContain('Méthode\u00a0: GET');
    expect(message.text).toContain('Heure (UTC)\u00a0: 2026-12-10T10:00:00.000Z');
    expect(message.text).toContain('Cause\u00a0: TypeError / ECONNRESET');
  });

  it('n’emploie qu’une liste blanche de champs : un champ inconnu est ignoré même s’il est inoffensif', () => {
    const message = buildAlertMessage(
      entry({ champInconnu: 'valeur-quelconque', body: { nom: 'x' }, requestId: 'req_1' }),
      { brand: BRAND },
    );

    expect(message.text).not.toContain('valeur-quelconque');
    expect(message.text).not.toContain('champInconnu');
    expect(message.text).toContain('req_1');
  });

  it.each(PERSONAL)('expurge « %s » même s’il se glisse dans un champ autorisé', (personal) => {
    const message = buildAlertMessage(
      entry({
        path: `/fr/restaurants/${personal}`,
        reason: `refus pour ${personal}`,
        cause: { name: `Erreur ${personal}`, code: personal, message: personal },
        email: personal,
        detail: personal,
      }),
      { brand: BRAND },
    );

    expect(everythingIn(message)).not.toContain(personal);
  });

  it('ne reprend jamais le message ni la trace d’une erreur', () => {
    const message = buildAlertMessage(
      entry({
        cause: {
          name: 'Error',
          message: 'échec pour fatou.diop@exemple.com',
          stack: 'Error: échec pour fatou.diop@exemple.com\n    at secret (/app/src/x.ts:1:1)',
        },
      }),
      { brand: BRAND },
    );

    expect(everythingIn(message)).not.toContain('échec pour');
    expect(everythingIn(message)).not.toContain('/app/src/x.ts');
    expect(message.text).toContain('Cause\u00a0: Error');
  });

  it('aplatit les sauts de ligne d’un champ : aucune fausse ligne ni fausse en-tête possible', () => {
    const message = buildAlertMessage(entry({ path: '/fr\nBcc: autre@exemple.com\r\nX: y' }), { brand: BRAND });

    const lines = message.text.split('\n');
    expect(lines.filter((line) => line.startsWith('Bcc:'))).toEqual([]);
    expect(message.text).toContain('Chemin\u00a0: /fr Bcc: [expurgé] X: y');
  });

  it('tronque les valeurs trop longues', () => {
    const message = buildAlertMessage(entry({ path: `/${'a'.repeat(5000)}` }), { brand: BRAND });

    const line = message.text.split('\n').find((candidate) => candidate.startsWith('Chemin\u00a0: '));
    expect(line?.length).toBeLessThanOrEqual('Chemin\u00a0: '.length + 200);
  });

  it('un nom d’événement douteux ne passe pas dans l’objet', () => {
    const message = buildAlertMessage(entry({ event: 'a\nBcc: autre@exemple.com' }), { brand: BRAND });

    expect(message.subject).not.toContain('\n');
    expect(message.subject).not.toContain('autre@exemple.com');
    expect(message.subject).toContain('evenement_inconnu');
  });

  it('décrit un pic : nombre d’événements et durée de la fenêtre', () => {
    const message = buildAlertMessage(entry({ level: 'warn', event: 'rate_limited', rule: 'auth.login' }), {
      brand: BRAND,
      spike: { count: 100, windowSeconds: 600 },
    });

    expect(message.text.split('\n')[0]).toBe('100 événements «\u00a0rate_limited\u00a0» en 10 minutes.');
    expect(message.text).toContain('Règle de limitation\u00a0: auth.login');
  });

  it('ne contient aucune adresse IP, même condensée, ni identifiant d’utilisateur', () => {
    const message = buildAlertMessage(
      entry({ ip: '41.82.10.5', ipHash: 'f'.repeat(64), userId: '4a1f0000-0000-4000-8000-000000000001' }),
      { brand: BRAND },
    );

    expect(everythingIn(message)).not.toContain('41.82.10.5');
    expect(everythingIn(message)).not.toContain('f'.repeat(64));
    expect(everythingIn(message)).not.toContain('4a1f0000');
  });
});
