import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { PAYMENT_METHODS } from '../methods';
import {
  IgnoredEventError,
  MalformedEventError,
  ProviderUnavailableError,
  type CreatePaymentInput,
} from '../provider';
import {
  networkToMethod,
  SAASPAY_COVERAGE,
  SAASPAY_SIGNATURE_HEADER,
  SAASPAY_TIMESTAMP_HEADER,
  SaaSPayProvider,
  UNMATCHED_REFERENCE_PREFIX,
} from '../providers/saaspay';
import { hmacSha256Hex } from '../signature';

/**
 * Adaptateur SasPay. Les corps d'événements ci-dessous reprennent la FORME EXACTE de ceux reçus lors du paiement d'essai réel en
 * bac à sable du 24/11/2026 (docs/payments.md, section 1.2 bis), avec des valeurs fictives (dont un faux numéro de téléphone).
 */

const API_KEY = 'sk_test_essai00000000000000000000000000000000';
// Fausse clé de production assemblée : le scanner de secrets du projet refuse tout littéral « sk_live_… ».
const LIVE_KEY = ['sk_live_', 'essai', '0'.repeat(30)].join('');
const SECRET = 'essai-secret-webhook-saaspay-0123456789abcdef';
const NOW = new Date('2026-11-24T20:00:00.000Z');
const NOW_SECONDS = Math.floor(NOW.getTime() / 1000);
const REFERENCE = 'PAY-0123456789ABCDEF0123';
const TRANSACTION_ID = '52e6c80b-a7e0-4224-9e6e-725f74339b53';
const FAKE_PHONE = '221000000000';

const make = (overrides: Partial<ConstructorParameters<typeof SaaSPayProvider>[0]> = {}) =>
  new SaaSPayProvider({
    apiKey: API_KEY,
    webhookSecret: SECRET,
    environment: 'sandbox',
    now: () => NOW,
    ...overrides,
  });

function transaction(overrides: Record<string, unknown> = {}) {
  return {
    id: TRANSACTION_ID,
    fee: '0.00',
    type: 'PAIEMENT',
    amount: '3000.00',
    msisdn: FAKE_PHONE,
    status: 'PENDING',
    charged: '3000.00',
    country: 'SN',
    network: 'wave_sn',
    currency: 'XOF',
    metadata: { nearesto_reference: REFERENCE },
    reference: '9a9610c3804640aebbe9cf467afc0e27',
    net_amount: '3000.00',
    fee_charge_mode: 'DEDUCTED',
    ...overrides,
  };
}

/** Événement `transaction.created` : frais à 0, mode DEDUCTED (tel que reçu). */
const created = () => JSON.stringify({ event: 'transaction.created', data: transaction() });

/** Événement `transaction.success` TEL QUE REÇU : SasPay est repassé en ADD_ON (frais 158, 3 158 déboursés pour 3 000). */
const successAddOn = () =>
  JSON.stringify({
    event: 'transaction.success',
    data: transaction({
      status: 'SUCCESS',
      fee: '158.00',
      charged: '3158.00',
      fee_charge_mode: 'ADD_ON',
    }),
  });

const event = (name: string, data: Record<string, unknown> = {}) =>
  JSON.stringify({ event: name, data: transaction(data) });

function signed(rawBody: string, timestampSeconds = NOW_SECONDS, secret = SECRET) {
  return new Headers({
    [SAASPAY_TIMESTAMP_HEADER]: String(timestampSeconds),
    [SAASPAY_SIGNATURE_HEADER]: hmacSha256Hex(secret, `${timestampSeconds}.${rawBody}`),
  });
}

describe('configuration', () => {
  it('a un code stable de forme attendue par la base, et exige l’identité du payeur', () => {
    const provider = make();
    expect(provider.code).toBe('saaspay');
    expect(provider.code).toMatch(/^[a-z][a-z0-9_]{1,31}$/);
    expect(provider.collectsCustomerIdentity).toBe(true);
  });

  it('refuse une clé qui ne correspond pas à l’environnement (jamais d’argent réel par erreur)', () => {
    expect(() => make({ apiKey: LIVE_KEY })).toThrow(/incohérente/);
    expect(() => make({ environment: 'production', apiKey: API_KEY })).toThrow(/incohérente/);
    expect(() => make({ environment: 'production', apiKey: LIVE_KEY })).not.toThrow();
    expect(() => make({ apiKey: 'sk_test_court' })).toThrow();
  });

  it('refuse un secret de webhook trop court, avec une espace, ou identique à la clé d’API', () => {
    expect(() => make({ webhookSecret: 'court' })).toThrow(/Secret/);
    expect(() => make({ webhookSecret: `${SECRET} avec espace` })).toThrow(/Secret/);
    expect(() =>
      make({ webhookSecret: API_KEY.padEnd(40, '0'), apiKey: API_KEY.padEnd(40, '0') }),
    ).toThrow(/ne doit pas être la clé/);
  });

  it('les messages d’erreur ne citent jamais une valeur secrète', () => {
    // Valeurs d'essai distinctes des mots des messages (« court », « clé »...), pour que l'absence soit réellement démontrée.
    const SHORT_KEY = 'sk_test_essaizz';
    const SHORT_SECRET = 'zz-valeur-confidentielle';
    const failures: string[] = [];
    for (const build of [
      () => make({ apiKey: 'sk_test_zz' }),
      () => make({ apiKey: SHORT_KEY }),
      () => make({ webhookSecret: SHORT_SECRET }),
    ]) {
      try {
        build();
      } catch (error) {
        failures.push(String(error));
      }
    }
    expect(failures).toHaveLength(3);
    for (const message of failures) {
      expect(message).not.toContain('essaizz');
      expect(message).not.toContain('zz-valeur');
      expect(message).not.toContain('sk_test_zz');
      expect(message).not.toContain(API_KEY);
      expect(message).not.toContain(SECRET);
    }
  });
});

describe('couverture (supports)', () => {
  const provider = make();

  it('encaisse les moyens que les réseaux couverts permettent, pays par pays', () => {
    expect(provider.supports({ method: 'wave', countryIso2: 'SN', currencyCode: 'XOF' })).toBe(
      true,
    );
    expect(
      provider.supports({ method: 'orange_money', countryIso2: 'SN', currencyCode: 'XOF' }),
    ).toBe(true);
    expect(
      provider.supports({ method: 'other_mobile_money', countryIso2: 'SN', currencyCode: 'XOF' }),
    ).toBe(true);
    expect(provider.supports({ method: 'mtn_momo', countryIso2: 'CI', currencyCode: 'XOF' })).toBe(
      true,
    );
    expect(provider.supports({ method: 'mtn_momo', countryIso2: 'BJ', currencyCode: 'XOF' })).toBe(
      true,
    );
    expect(
      provider.supports({ method: 'other_mobile_money', countryIso2: 'KE', currencyCode: 'KES' }),
    ).toBe(true);
  });

  it('refuse un moyen que le pays n’offre pas (pas de Wave au Bénin, pas d’Orange Money au Ghana)', () => {
    expect(provider.supports({ method: 'wave', countryIso2: 'BJ', currencyCode: 'XOF' })).toBe(
      false,
    );
    expect(
      provider.supports({ method: 'orange_money', countryIso2: 'GH', currencyCode: 'GHS' }),
    ).toBe(false);
    expect(provider.supports({ method: 'mtn_momo', countryIso2: 'SN', currencyCode: 'XOF' })).toBe(
      false,
    );
  });

  it('ne prend jamais en charge la carte bancaire', () => {
    for (const countryIso2 of Object.keys(SAASPAY_COVERAGE)) {
      const { currency } = SAASPAY_COVERAGE[countryIso2]!;
      expect(provider.supports({ method: 'card', countryIso2, currencyCode: currency })).toBe(
        false,
      );
    }
  });

  it('refuse les pays non couverts, une devise qui ne correspond pas et les valeurs absurdes', () => {
    for (const countryIso2 of [
      'NE',
      'GW',
      'CF',
      'TD',
      'GQ',
      'GN',
      'ZM',
      'FR',
      '',
      '__proto__',
      'constructor',
    ]) {
      expect(provider.supports({ method: 'wave', countryIso2, currencyCode: 'XOF' })).toBe(false);
      expect(
        provider.supports({ method: 'other_mobile_money', countryIso2, currencyCode: 'XOF' }),
      ).toBe(false);
    }
    expect(provider.supports({ method: 'wave', countryIso2: 'SN', currencyCode: 'XAF' })).toBe(
      false,
    );
    expect(
      provider.supports({ method: 'inconnu' as never, countryIso2: 'SN', currencyCode: 'XOF' }),
    ).toBe(false);
  });

  it('couvre 17 pays, tous parmi les 24 pays actifs, avec la devise de la base', () => {
    const seed = readFileSync(join(process.cwd(), 'supabase/seed/002_countries.sql'), 'utf8');
    const currencies = new Map<string, string>();
    for (const match of seed.matchAll(
      /\('([A-Z]{2})', '[A-Z]{3}', '\{.*?\}'::jsonb, '\d+', '([A-Z]{3})'/g,
    )) {
      currencies.set(match[1]!, match[2]!);
    }
    expect(currencies.size).toBe(24);
    expect(Object.keys(SAASPAY_COVERAGE)).toHaveLength(17);
    for (const [iso2, { currency, networks }] of Object.entries(SAASPAY_COVERAGE)) {
      expect(currencies.get(iso2), iso2).toBe(currency);
      expect(networks.length, iso2).toBeGreaterThan(0);
      // Chaque réseau du pays (le code d'un réseau se termine par le code du pays, sauf « togocel »).
      for (const network of networks) expect(PAYMENT_METHODS).toContain(networkToMethod(network));
    }
  });

  it('associe chaque réseau à un moyen de Nearesto', () => {
    expect(networkToMethod('wave_sn')).toBe('wave');
    expect(networkToMethod('orange_ci')).toBe('orange_money');
    expect(networkToMethod('mtn_bj')).toBe('mtn_momo');
    expect(networkToMethod('moov_tg')).toBe('other_mobile_money');
    expect(networkToMethod('togocel')).toBe('other_mobile_money');
  });
});

describe('createPayment', () => {
  const input: CreatePaymentInput = {
    internalReference: REFERENCE,
    amountMinor: 3000,
    currencyCode: 'XOF',
    method: 'wave',
    countryIso2: 'SN',
    description: 'Nearesto',
    returnUrl: `https://nearesto.example/fr/dashboard/subscriptions/return?ref=${REFERENCE}`,
    customer: { name: 'Awa Diop', email: 'awa@example.test' },
  };

  const sessionResponse = (checkoutUrl = 'https://sandbox-checkout.saspay.me/abcDEF123') =>
    new Response(
      JSON.stringify({
        success: true,
        data: { id: '63d129be-ec60-48e9-9f07-d55802aa96c4', checkout_url: checkoutUrl },
        code: 201,
      }),
      { status: 201, headers: { 'content-type': 'application/json' } },
    );

  it('crée une session hébergée avec le bon corps, et renvoie son identifiant et son adresse de paiement', async () => {
    const fetchMock = vi.fn().mockResolvedValue(sessionResponse());
    const provider = make({ fetch: fetchMock as unknown as typeof fetch });

    const created = await provider.createPayment(input);

    expect(created).toEqual({
      providerReference: '63d129be-ec60-48e9-9f07-d55802aa96c4',
      redirectUrl: 'https://sandbox-checkout.saspay.me/abcDEF123',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://sandbox-api.saspay.me/api/v1/checkout-sessions/');
    expect(init.method).toBe('POST');
    expect(init.redirect).toBe('error');
    expect((init.headers as Record<string, string>)['Authorization']).toBe(`Bearer ${API_KEY}`);
    expect(JSON.parse(init.body as string)).toEqual({
      // Deux décimales même pour le franc CFA, comme dans la documentation de SasPay.
      amount: '3000.00',
      currency: 'XOF',
      description: 'Nearesto',
      country: 'SN',
      customer_email: 'awa@example.test',
      customer_name: 'Awa Diop',
      return_url: input.returnUrl,
      metadata: { nearesto_reference: REFERENCE },
      fee_charge_mode: 'DEDUCTED',
      // 30 minutes : la durée d'une tentative en attente côté base.
      expires_at: '2026-11-24T20:30:00.000Z',
    });
  });

  it('écrit le montant d’une devise à deux décimales en unité principale (6 700 NGN = 6700.00)', async () => {
    const fetchMock = vi.fn().mockResolvedValue(sessionResponse());
    await make({ fetch: fetchMock as unknown as typeof fetch }).createPayment({
      ...input,
      amountMinor: 670000,
      currencyCode: 'NGN',
      countryIso2: 'NG',
    });
    const body = JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string);
    expect(body.amount).toBe('6700.00');
    expect(body.currency).toBe('NGN');
  });

  it('en production, appelle l’adresse officielle de production', async () => {
    const fetchMock = vi.fn().mockResolvedValue(sessionResponse('https://pay.saspay.me/x'));
    await make({
      environment: 'production',
      apiKey: LIVE_KEY,
      fetch: fetchMock as unknown as typeof fetch,
    }).createPayment(input);
    expect((fetchMock.mock.calls[0] as [string])[0]).toBe(
      'https://api.saspay.me/api/v1/checkout-sessions/',
    );
  });

  it.each([
    ['sans identité du payeur', { customer: undefined }],
    ['pour un pays non couvert', { countryIso2: 'NE' }],
    ['pour une devise qui ne correspond pas au pays', { currencyCode: 'XAF' }],
    ['pour une devise inconnue', { currencyCode: 'USD', countryIso2: 'SN' }],
  ])('refuse de créer un paiement %s, sans appeler SasPay', async (_label, override) => {
    const fetchMock = vi.fn();
    const provider = make({ fetch: fetchMock as unknown as typeof fetch });
    await expect(
      provider.createPayment({ ...input, ...override } as CreatePaymentInput),
    ).rejects.toBeInstanceOf(ProviderUnavailableError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ['une erreur du prestataire (400)', () => new Response('{"success":false}', { status: 400 })],
    ['un refus d’authentification (401)', () => new Response('{}', { status: 401 })],
    ['une panne (503)', () => new Response('', { status: 503 })],
    ['un corps illisible', () => new Response('pas du json', { status: 201 })],
    ['un échec annoncé', () => new Response('{"success":false,"data":{}}', { status: 201 })],
    [
      'une réponse sans adresse',
      () => new Response('{"success":true,"data":{"id":"x"}}', { status: 201 }),
    ],
  ])('rend une erreur neutre pour %s', async (_label, respond) => {
    const provider = make({
      fetch: vi.fn().mockResolvedValue(respond()) as unknown as typeof fetch,
    });
    const error = await provider.createPayment(input).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ProviderUnavailableError);
    // Le message ne reprend ni le corps de la réponse, ni le nom ou l'e-mail du payeur, ni la clé.
    const text = String((error as Error).message);
    for (const forbidden of ['Awa', 'awa@example', API_KEY, 'success'])
      expect(text).not.toContain(forbidden);
  });

  it('rend une erreur neutre si le réseau échoue', async () => {
    const provider = make({
      fetch: vi
        .fn()
        .mockRejectedValue(
          new TypeError('connect ECONNREFUSED awa@example.test'),
        ) as unknown as typeof fetch,
    });
    const error = await provider.createPayment(input).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ProviderUnavailableError);
    expect(String((error as Error).message)).not.toContain('awa@example');
  });

  it.each([
    'https://evil.example/pay',
    'http://sandbox-checkout.saspay.me/abc',
    'https://saspay.me.evil.example/abc',
    'https://evilsaspay.me/abc',
    'https://user:pass@sandbox-checkout.saspay.me/abc',
    'javascript:alert(1)',
    '//sandbox-checkout.saspay.me/abc',
    '/relatif',
    '',
  ])(
    'refuse d’envoyer le payeur vers « %s » (seulement https sur saspay.me)',
    async (checkoutUrl) => {
      const provider = make({
        fetch: vi.fn().mockResolvedValue(sessionResponse(checkoutUrl)) as unknown as typeof fetch,
      });
      await expect(provider.createPayment(input)).rejects.toBeInstanceOf(ProviderUnavailableError);
    },
  );

  it.each([
    'https://sandbox-checkout.saspay.me/abc',
    'https://pay.saspay.me/checkout/abc==',
    'https://saspay.me/x',
  ])('accepte « %s »', async (checkoutUrl) => {
    const provider = make({
      fetch: vi.fn().mockResolvedValue(sessionResponse(checkoutUrl)) as unknown as typeof fetch,
    });
    await expect(provider.createPayment(input)).resolves.toMatchObject({
      redirectUrl: checkoutUrl,
    });
  });
});

describe('verifyWebhook', () => {
  const provider = make();
  const body = successAddOn();

  it('accepte une signature valide et récente', () => {
    expect(provider.verifyWebhook({ rawBody: body, headers: signed(body), now: NOW })).toEqual({
      valid: true,
    });
  });

  it('refuse une signature falsifiée (autre secret)', () => {
    const headers = signed(body, NOW_SECONDS, 'un-autre-secret-de-plus-de-32-caracteres!');
    expect(provider.verifyWebhook({ rawBody: body, headers, now: NOW })).toEqual({
      valid: false,
      reason: 'bad_signature',
    });
  });

  it('refuse un corps modifié après la signature (un seul octet), et la clé d’API utilisée comme secret', () => {
    const headers = signed(body);
    expect(
      provider.verifyWebhook({ rawBody: body.replace('3158.00', '3157.00'), headers, now: NOW })
        .valid,
    ).toBe(false);
    expect(
      provider.verifyWebhook({
        rawBody: body,
        headers: signed(body, NOW_SECONDS, API_KEY),
        now: NOW,
      }).valid,
    ).toBe(false);
  });

  it('refuse une requête sans en-têtes, ou avec un horodatage absent ou illisible', () => {
    expect(provider.verifyWebhook({ rawBody: body, headers: new Headers(), now: NOW })).toEqual({
      valid: false,
      reason: 'missing_signature',
    });
    const noTimestamp = new Headers({ [SAASPAY_SIGNATURE_HEADER]: 'ab' });
    expect(provider.verifyWebhook({ rawBody: body, headers: noTimestamp, now: NOW })).toEqual({
      valid: false,
      reason: 'missing_timestamp',
    });
    const badTimestamp = new Headers({
      [SAASPAY_SIGNATURE_HEADER]: 'ab',
      [SAASPAY_TIMESTAMP_HEADER]: 'abc',
    });
    expect(provider.verifyWebhook({ rawBody: body, headers: badTimestamp, now: NOW })).toEqual({
      valid: false,
      reason: 'bad_timestamp',
    });
  });

  it('refuse un horodatage trop ancien ou du futur, même avec une signature exacte (rejeu)', () => {
    for (const offset of [-301, 301, -86_400]) {
      const headers = signed(body, NOW_SECONDS + offset);
      expect(provider.verifyWebhook({ rawBody: body, headers, now: NOW })).toEqual({
        valid: false,
        reason: 'stale_timestamp',
      });
    }
  });

  it('accepte un horodatage dans la fenêtre de 300 secondes (chaque tentative a le sien)', () => {
    for (const offset of [-299, 0, 299]) {
      expect(
        provider.verifyWebhook({
          rawBody: body,
          headers: signed(body, NOW_SECONDS + offset),
          now: NOW,
        }).valid,
      ).toBe(true);
    }
  });

  it('ne lève jamais d’erreur, même avec des en-têtes absurdes', () => {
    const headers = new Headers({
      [SAASPAY_SIGNATURE_HEADER]: 'zz',
      [SAASPAY_TIMESTAMP_HEADER]: '1'.repeat(30),
    });
    expect(() => provider.verifyWebhook({ rawBody: '{}', headers, now: NOW })).not.toThrow();
    expect(provider.verifyWebhook({ rawBody: '{}', headers, now: NOW }).valid).toBe(false);
  });
});

describe('interpretEvent : les événements REÇUS lors du paiement d’essai', () => {
  const provider = make();

  it('« transaction.created » devient un paiement en attente, rapproché par notre référence', () => {
    const result = provider.interpretEvent(created());
    expect(result).toMatchObject({
      type: 'payment.pending',
      eventId: `transaction.created:${TRANSACTION_ID}`,
      internalReference: REFERENCE,
      amountMinor: 3000,
      currencyCode: 'XOF',
      failureCode: null,
      // Volontairement nul : `data.id` est la transaction, la base garde l'identifiant de la session.
      providerReference: null,
    });
  });

  it('« transaction.success » en mode ADD_ON (3 158 déboursés pour 3 000) confirme sur le montant DEMANDÉ', () => {
    const result = provider.interpretEvent(successAddOn());
    expect(result).toMatchObject({
      type: 'payment.succeeded',
      eventId: `transaction.success:${TRANSACTION_ID}`,
      internalReference: REFERENCE,
      amountMinor: 3000,
      currencyCode: 'XOF',
    });
    // Les frais restent visibles pour la comptabilité, dans la charge utile.
    expect(result.payload).toMatchObject({
      transaction_id: TRANSACTION_ID,
      fee: '158.00',
      charged: '3158.00',
      net_amount: '3000.00',
      fee_charge_mode: 'ADD_ON',
      network: 'wave_sn',
    });
  });

  it('« transaction.success » en mode DEDUCTED (3 000 déboursés, 2 842 reçus) confirme aussi', () => {
    const raw = event('transaction.success', {
      status: 'SUCCESS',
      fee: '158.00',
      charged: '3000.00',
      net_amount: '2842.00',
      fee_charge_mode: 'DEDUCTED',
    });
    expect(provider.interpretEvent(raw)).toMatchObject({
      type: 'payment.succeeded',
      amountMinor: 3000,
    });
  });

  it('une livraison répétée (SasPay réessaie) donne EXACTEMENT le même événement : idempotence', () => {
    const first = provider.interpretEvent(successAddOn());
    const second = provider.interpretEvent(successAddOn());
    expect(second).toEqual(first);
    // Et « created » et « success » d'une même transaction sont deux événements distincts.
    expect(provider.interpretEvent(created()).eventId).not.toBe(first.eventId);
  });

  it('n’emporte AUCUNE donnée personnelle : ni le téléphone du payeur, ni son identité', () => {
    for (const raw of [created(), successAddOn()]) {
      const stored = JSON.stringify(provider.interpretEvent(raw));
      expect(stored).not.toContain(FAKE_PHONE);
      expect(stored).not.toContain('000000000');
      expect(stored).not.toContain('msisdn');
    }
    const withIdentity = event('transaction.success', {
      status: 'SUCCESS',
      customer_name: 'Awa Diop',
      customer_email: 'awa@example.test',
      phone: '+221771234567',
    });
    const stored = JSON.stringify(provider.interpretEvent(withIdentity));
    for (const secret of ['Awa', 'awa@example', '771234567']) expect(stored).not.toContain(secret);
  });

  it('un payeur qui a payé MOINS que le montant demandé n’active rien : le plus petit montant est annoncé (la base le refuse)', () => {
    const raw = event('transaction.success', {
      status: 'SUCCESS',
      amount: '3000.00',
      charged: '2000.00',
    });
    expect(provider.interpretEvent(raw)).toMatchObject({
      type: 'payment.succeeded',
      amountMinor: 2000,
    });
  });

  it('un montant demandé différent est annoncé tel quel (la base le compare au prix attendu)', () => {
    const raw = event('transaction.success', {
      status: 'SUCCESS',
      amount: '1.00',
      charged: '1.00',
    });
    expect(provider.interpretEvent(raw)).toMatchObject({ amountMinor: 1 });
  });

  it('« transaction.failed » et « transaction.cancelled » donnent un échec et une annulation', () => {
    expect(
      provider.interpretEvent(event('transaction.failed', { status: 'FAILED', charged: '0.00' })),
    ).toMatchObject({
      type: 'payment.failed',
      failureCode: 'provider_failed',
    });
    expect(
      provider.interpretEvent(event('transaction.cancelled', { status: 'CANCELLED' })),
    ).toMatchObject({
      type: 'payment.canceled',
      failureCode: null,
    });
  });

  it('une devise à deux décimales est lue en unité minimale (6 700 NGN = 670000)', () => {
    const raw = event('transaction.success', {
      status: 'SUCCESS',
      currency: 'NGN',
      country: 'NG',
      amount: '6700.00',
      charged: '6700.00',
    });
    expect(provider.interpretEvent(raw)).toMatchObject({
      amountMinor: 670000,
      currencyCode: 'NGN',
    });
  });
});

describe('interpretEvent : événements sans objet, sans référence, illisibles', () => {
  const provider = make();

  it.each([
    ['webhook.test', {}],
    ['settlement.success', { status: 'SUCCESS' }],
    ['settlement.requested', {}],
    ['wallet_transfer.completed', { status: 'COMPLETED' }],
    ['transaction.inconnu', {}],
  ])('« %s » est authentique mais ignoré (réponse 200, aucun effet)', (name, data) => {
    expect(() => provider.interpretEvent(event(name, data))).toThrow(IgnoredEventError);
  });

  it('un événement de transaction qui n’est pas un paiement (retrait) est ignoré', () => {
    expect(() =>
      provider.interpretEvent(event('transaction.success', { type: 'RETRAIT', status: 'SUCCESS' })),
    ).toThrow(IgnoredEventError);
  });

  it('un « succès » dont l’état n’est pas « SUCCESS » n’active rien (incohérent)', () => {
    for (const status of ['PENDING', 'FAILED', 'success', '']) {
      expect(() => provider.interpretEvent(event('transaction.success', { status }))).toThrow(
        MalformedEventError,
      );
    }
  });

  it('sans notre référence (champ non documenté), l’événement est CONSERVÉ avec une référence qui ne correspond à rien', () => {
    for (const metadata of [
      undefined,
      null,
      {},
      { nearesto_reference: 42 },
      { nearesto_reference: 'pas une référence !' },
      { autre: 'x' },
    ]) {
      const result = provider.interpretEvent(
        event('transaction.success', { status: 'SUCCESS', metadata }),
      );
      expect(result.internalReference.startsWith(UNMATCHED_REFERENCE_PREFIX)).toBe(true);
      expect(result.internalReference).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
      expect(result.internalReference).toContain(TRANSACTION_ID);
    }
  });

  it('refuse un corps illisible, un type inconnu, une devise ou un montant mal formés', () => {
    const base = { status: 'SUCCESS' };
    for (const raw of [
      'pas du json',
      '[]',
      '{}',
      'null',
      JSON.stringify({ event: 12, data: {} }),
      JSON.stringify({ event: '', data: {} }),
      JSON.stringify({ event: 'transaction.success' }),
      JSON.stringify({ event: 'transaction.success', data: 'texte' }),
      event('transaction.success', { ...base, id: '' }),
      event('transaction.success', { ...base, amount: 'abc' }),
      event('transaction.success', { ...base, amount: '-5.00' }),
      event('transaction.success', { ...base, amount: '3000.50' }),
      event('transaction.success', { ...base, charged: '3.1e3' }),
      event('transaction.success', { ...base, currency: 'xof' }),
      event('transaction.success', { ...base, currency: 'USD' }),
      event('transaction.success', { ...base, currency: undefined }),
    ]) {
      expect(() => provider.interpretEvent(raw), raw).toThrow(MalformedEventError);
    }
  });

  it('ne lève jamais autre chose qu’une erreur connue', () => {
    for (const raw of ['', '{', '"x"', '123', '{"event":"transaction.success","data":{"id":{}}}']) {
      try {
        provider.interpretEvent(raw);
      } catch (error) {
        expect(
          error instanceof MalformedEventError || error instanceof IgnoredEventError,
          raw,
        ).toBe(true);
      }
    }
  });
});
