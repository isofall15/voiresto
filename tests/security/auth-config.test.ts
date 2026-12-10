import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { root } from './helpers';

/*
 * Campagne d'attaque, constats F4 et F5 : réglages du service de comptes décrits par supabase/config.toml. Le projet
 * hébergé se règle dans la console, avec les mêmes valeurs (docs/runbooks/environments.md) : ce test ne le voit pas.
 */
const config = readFileSync(join(root, 'supabase', 'config.toml'), 'utf8').replace(/\r\n/g, '\n');

/** Valeur d'une clé dans une section du fichier, telle qu'elle est écrite. */
function setting(section: string, key: string): string | undefined {
  const body = config.split(`\n[${section}]\n`)[1]?.split(/\n\[/)[0] ?? '';
  return new RegExp(`^${key}\\s*=\\s*(\\S+)`, 'm').exec(body)?.[1];
}

describe('réglages du service de comptes', () => {
  it('le laissez-passer remis à la connexion dure quinze minutes au plus', () => {
    expect(Number(setting('auth', 'jwt_expiry'))).toBeGreaterThan(0);
    expect(Number(setting('auth', 'jwt_expiry'))).toBeLessThanOrEqual(900);
  });

  it('les deux confirmations sont exigées, pour ne pas dire si un compte existe, sans ouvrir le téléphone', () => {
    expect(setting('auth.email', 'enable_confirmations')).toBe('true');
    expect(setting('auth.sms', 'enable_confirmations')).toBe('true');
    expect(setting('auth.sms', 'enabled')).toBe('false');
  });
});
