import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { localSupabase } from './helpers';

/*
 * Campagne d'attaque, constats F4 et F5 : le service de comptes peut être appelé directement, avec la clé publique, sans
 * passer par le site. Il ne doit pas dire si une adresse a déjà un compte, et le « laissez-passer » qu'il remet doit être
 * court, car la déconnexion ne l'annule pas pour l'accès aux données. Comptes inventés, pile LOCALE seulement.
 */
const { url, anonKey, serviceKey } = localSupabase();
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(url, serviceKey, options);
const visitor = () => createClient(url, anonKey, options);

const email = `durci-${randomUUID()}@essai.test`;
const password = `Essai-${randomUUID()}`;
let userId: string | undefined;

beforeAll(async () => {
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: 'Essai durcissement' } });
  if (created.error) throw new Error(`Création du compte d'essai impossible (${created.error.code})`);
  userId = created.data.user.id;
});

afterAll(async () => {
  if (userId) await admin.auth.admin.deleteUser(userId);
});

describe('service de comptes appelé directement', () => {
  it('une inscription sur une adresse déjà prise ne le dit pas : ni erreur, ni session, ni identité', async () => {
    const attempt = await visitor().auth.signUp({
      email,
      password: `Autre-${randomUUID()}`,
      options: { data: { full_name: 'Essai durcissement' } },
    });

    expect(attempt.error?.code ?? null).toBeNull();
    expect(attempt.data.session).toBeNull();
    expect(attempt.data.user?.identities ?? []).toHaveLength(0);
  });

  it('le mot de passe d’origine reste le seul valable, et le laissez-passer dure quinze minutes au plus', async () => {
    const signedIn = await visitor().auth.signInWithPassword({ email, password });

    expect(signedIn.error?.code ?? null).toBeNull();
    expect(signedIn.data.session?.expires_in).toBeLessThanOrEqual(900);
  });
});
