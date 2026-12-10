import { describe, expect, it } from 'vitest';
import { SPIKE_RULES, categoryOf, classify, isSafeEventName } from '../rules';

describe('règles d’alerte : quels événements du journal déclenchent une alerte', () => {
  it('tout événement de niveau « error » déclenche une alerte immédiate', () => {
    for (const event of [
      'server_error',
      'cron_failed',
      'cron_step_failed',
      'payment_webhook_apply_failed',
      'rate_limit_store_unavailable',
      'audit_write_failed',
      'health_database_unreachable',
    ]) {
      expect(classify({ level: 'error', event })).toEqual({ kind: 'immediate', event });
    }
  });

  it('les avertissements ordinaires et les informations ne déclenchent rien', () => {
    expect(classify({ level: 'warn', event: 'turnstile_not_configured' })).toEqual({ kind: 'ignore' });
    expect(classify({ level: 'info', event: 'cron_finished' })).toEqual({ kind: 'ignore' });
    expect(classify({ level: 'debug', event: 'server_error' })).toEqual({ kind: 'ignore' });
  });

  it('les refus répétés (signatures invalides, secret de tâche faux, limitation de débit) sont surveillés en nombre', () => {
    for (const event of Object.keys(SPIKE_RULES)) {
      expect(classify({ level: 'warn', event })).toMatchObject({ kind: 'spike', event });
    }
    expect(SPIKE_RULES).toHaveProperty('payment_webhook_rejected');
    expect(SPIKE_RULES).toHaveProperty('cron_rejected');
    expect(SPIKE_RULES).toHaveProperty('rate_limited');
  });

  it('un événement en pic n’alerte pas s’il est journalisé à un autre niveau que « warn »', () => {
    expect(classify({ level: 'info', event: 'rate_limited' })).toEqual({ kind: 'ignore' });
  });

  it('les événements du système d’alerte lui-même ne déclenchent jamais d’alerte (aucune boucle)', () => {
    expect(classify({ level: 'error', event: 'alert_delivery_failed' })).toEqual({ kind: 'ignore' });
    expect(classify({ level: 'error', event: 'alerting_install_failed' })).toEqual({ kind: 'ignore' });
  });

  it('un nom d’événement douteux est ignoré (il entrerait dans l’objet du message)', () => {
    expect(isSafeEventName('server_error')).toBe(true);
    expect(isSafeEventName('payments.apply:failed')).toBe(true);
    expect(isSafeEventName('Server Error')).toBe(false);
    expect(isSafeEventName('erreur\nBcc: autre@exemple.com')).toBe(false);
    expect(isSafeEventName('')).toBe(false);
    expect(isSafeEventName('a'.repeat(65))).toBe(false);
    expect(isSafeEventName(42)).toBe(false);
    expect(classify({ level: 'error', event: 'erreur\nBcc: autre@exemple.com' })).toEqual({ kind: 'ignore' });
  });

  it('classe les événements par domaine pour l’objet du message', () => {
    expect(categoryOf('payment_webhook_apply_failed')).toBe('paiement');
    expect(categoryOf('cron_failed')).toBe('tâche planifiée');
    expect(categoryOf('subscription_expiration_failed')).toBe('tâche planifiée');
    expect(categoryOf('rate_limited')).toBe('limitation de débit');
    expect(categoryOf('rate_limit_store_unavailable')).toBe('limitation de débit');
    expect(categoryOf('server_error')).toBe('erreur du serveur');
    expect(categoryOf('audit_write_failed')).toBe('journal d\'audit');
    expect(categoryOf('health_database_unreachable')).toBe('disponibilité');
    expect(categoryOf('quelque_chose_dautre')).toBe('erreur');
  });
});
