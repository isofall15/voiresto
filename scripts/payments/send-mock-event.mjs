#!/usr/bin/env node
/**
 * Joue le rôle du PRESTATAIRE SIMULÉ en développement : envoie un événement SIGNÉ à la route du webhook de l'application locale.
 *
 *   node scripts/payments/send-mock-event.mjs <référence> <événement> [--url <adresse du site>] [--amount <montant>] [--refund-ref <réf>]
 *
 *   <référence>  référence interne du paiement (« PAY-… », visible sur la page de retour)
 *   <événement>  succeeded | failed | canceled | pending | refund-succeeded | refund-failed
 *
 * Il faut que l'application tourne avec PAYMENT_PROVIDERS=mock et PAYMENT_MOCK_WEBHOOK_SECRET (voir .env.example). Le montant, la
 * devise et la référence du prestataire sont relus dans la base LOCALE avec la clé de service (adresse locale exigée : ce script
 * ne s'adresse jamais à un projet distant). Exemple :
 *
 *   npm run payments:mock-event -- PAY-0123456789ABCDEF0123 succeeded
 */
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { signMockWebhook } from '../../src/lib/payments/mock-signing.ts';
import { isLocalUrl } from '../../src/lib/env/safety.ts';

const TYPES = {
  succeeded: 'payment.succeeded',
  failed: 'payment.failed',
  canceled: 'payment.canceled',
  pending: 'payment.pending',
  'refund-succeeded': 'refund.succeeded',
  'refund-failed': 'refund.failed',
};

function readEnv(cwd) {
  const merged = {};
  for (const name of ['.env', '.env.local']) {
    const path = join(cwd, name);
    if (existsSync(path)) Object.assign(merged, parseEnv(readFileSync(path, 'utf8')));
  }
  return { ...merged, ...process.env };
}

function option(args, name) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

async function main() {
  const args = process.argv.slice(2);
  const [reference, eventName] = args;
  const type = TYPES[eventName ?? ''];
  if (!reference || !/^PAY-[0-9A-F]{20}$/.test(reference) || !type) {
    console.error(
      `Usage : node scripts/payments/send-mock-event.mjs <PAY-…> <${Object.keys(TYPES).join('|')}> [--url …] [--amount …]`,
    );
    return 2;
  }

  const env = readEnv(process.cwd());
  const secret = env.PAYMENT_MOCK_WEBHOOK_SECRET;
  const supabaseUrl = env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret || !supabaseUrl || !serviceKey) {
    console.error(
      'Variables manquantes : PAYMENT_MOCK_WEBHOOK_SECRET, NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (voir .env.example).',
    );
    return 1;
  }
  if (!isLocalUrl(supabaseUrl) || env.APP_ENV === 'production') {
    console.error('Refusé : ce script ne s’utilise que sur la pile locale.');
    return 1;
  }

  const lookup = await fetch(
    `${supabaseUrl}/rest/v1/payments?internal_reference=eq.${reference}&select=amount_minor,currency_code,provider_reference`,
    { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } },
  );
  const [payment] = lookup.ok ? await lookup.json() : [];
  if (!payment) {
    console.error('Paiement introuvable dans la base locale.');
    return 1;
  }

  const isRefund = type.startsWith('refund.');
  const amountOption = option(args, '--amount');
  const body = JSON.stringify({
    id: `evt-${randomBytes(6).toString('hex')}`,
    type,
    reference,
    provider_reference: isRefund
      ? (option(args, '--refund-ref') ?? `mockrf_${randomBytes(6).toString('hex')}`)
      : payment.provider_reference,
    amount: amountOption ? Number(amountOption) : payment.amount_minor,
    currency: payment.currency_code,
  });

  const site = (
    option(args, '--url') ??
    env.NEXT_PUBLIC_SITE_URL ??
    'http://localhost:3000'
  ).replace(/\/+$/, '');
  const response = await fetch(`${site}/api/webhooks/payments/mock`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...signMockWebhook(secret, body) },
    body,
  });
  console.log(`${response.status} ${await response.text()}`);
  return response.ok ? 0 : 1;
}

process.exit(await main());
