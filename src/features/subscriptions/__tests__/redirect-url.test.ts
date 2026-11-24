import { describe, expect, it } from 'vitest';
import { isAllowedRedirectUrl } from '../services/redirect-url';

const SITE = 'http://localhost:3100';

describe('isAllowedRedirectUrl : jamais de redirection ouverte', () => {
  it.each([
    'https://pay.example.test/checkout/abc?session=123',
    'https://checkout.exemple.test',
    'http://localhost:3100/fr/dashboard/subscriptions/return?ref=PAY-0123456789ABCDEF0123',
    '/fr/dashboard/subscriptions/return?ref=PAY-0123456789ABCDEF0123',
    '/fr/dashboard',
    '/',
  ])('accepte « %s »', (url) => {
    expect(isAllowedRedirectUrl(url, SITE)).toBe(true);
  });

  it.each([
    ['protocole javascript', 'javascript:alert(1)'],
    ['protocole data', 'data:text/html,<script>alert(1)</script>'],
    ['http vers un autre hôte', 'http://evil.example/pay'],
    ['http vers un autre port du site', 'http://localhost:3000/fr/dashboard'],
    ['identifiant dans l’adresse', 'https://user:pass@pay.example.test/x'],
    ['identifiant seul', 'https://user@pay.example.test/x'],
    ['adresse sans protocole (autre hôte)', '//evil.example/pay'],
    ['barre oblique inverse lue comme « / »', '/\\evil.example'],
    ['double barre oblique inverse', '\\\\evil.example'],
    ['chemin avec espace', '/fr/dashboard /x'],
    ['chemin avec retour à la ligne', '/fr/dashboard\n/x'],
    ['chemin avec caractère de contrôle', '/fr/\u0000x'],
    ['texte quelconque', 'pas une adresse'],
    ['vide', ''],
    ['protocole ftp', 'ftp://pay.example.test/x'],
    ['protocole blob', 'blob:https://pay.example.test/x'],
  ])('refuse : %s', (_label, url) => {
    expect(isAllowedRedirectUrl(url, SITE)).toBe(false);
  });

  it('refuse toute adresse absolue quand l’adresse du site est invalide ; un chemin du site reste accepté', () => {
    expect(isAllowedRedirectUrl('http://localhost:3100/x', 'pas une adresse')).toBe(false);
    expect(isAllowedRedirectUrl('https://pay.example.test/x', 'pas une adresse')).toBe(false);
    expect(isAllowedRedirectUrl('/fr/dashboard', 'pas une adresse')).toBe(true);
  });
});
