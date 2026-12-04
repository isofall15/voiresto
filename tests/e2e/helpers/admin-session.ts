import type { Page } from '@playwright/test';
import { createAccount, logIn, type TestAccount } from './accounts';
import { expect } from './fixtures';
import { adminClient } from './local-stack';
import { totpCode } from './totp';

/**
 * Administrateurs d'essai des parcours de la phase 22. Les rôles et permissions sont posés avec la clé de service locale ;
 * la double authentification, elle, est configurée dans le navigateur comme par une vraie personne.
 */
const db = adminClient();

export async function createSuperadmin(label: string): Promise<TestAccount> {
  const account = await createAccount(label, { fullName: 'Mariama Ba' });
  expect((await db.from('user_roles').delete().eq('user_id', account.id)).error).toBeNull();
  expect((await db.from('user_roles').insert({ user_id: account.id, role: 'superadmin' })).error).toBeNull();
  return account;
}

/** Administrateur qui détient exactement les permissions données (aucune par défaut). */
export async function createAdminWith(label: string, permissions: string[] = []): Promise<TestAccount> {
  const account = await createAccount(label, { role: 'admin' });
  for (const code of permissions) {
    const written = await db.from('user_permissions').insert({ user_id: account.id, permission_code: code });
    expect(written.error, `permission ${code}`).toBeNull();
  }
  return account;
}

/** Connexion jusqu'à l'espace d'administration : première configuration de la double authentification comprise. */
export async function openAdmin(page: Page, account: TestAccount): Promise<void> {
  await logIn(page, account);
  await page.goto('/fr/admin');
  await expect(page).toHaveURL(/\/fr\/admin\/mfa$/);
  await page.getByRole('button', { name: 'Configurer l’application' }).click();
  await expect(page.getByRole('img', { name: /Code QR/ })).toBeVisible();
  const secret = (await page.locator('main code').innerText()).trim();
  await page.getByLabel('Code à six chiffres').fill(totpCode(secret));
  await page.getByRole('button', { name: 'Vérifier' }).click();
  await expect(page).toHaveURL(/\/fr\/admin$/);
}

/** Lignes du journal d'audit d'une action. */
export async function auditRows(action: string, actorId: string) {
  const { data, error } = await db
    .from('audit_logs')
    .select('action, outcome, resource_type, resource_id, after_state')
    .eq('action', action)
    .eq('actor_id', actorId);
  expect(error).toBeNull();
  return data ?? [];
}
