import { describe, expect, it } from 'vitest';
import { defaultReturnTo, isAllowedReturnTo, resolveReturnTo } from '../return-to';

// Protection contre la redirection ouverte : `returnTo` vient de l'adresse de la page de connexion (donc du navigateur) ;
// seul un chemin interne de la liste blanche est suivi, tout le reste donne le tableau de bord.

describe('returnTo : chemins internes acceptés', () => {
  it.each([
    '/fr/dashboard',
    '/en/dashboard',
    '/ar/dashboard',
    '/fr/dashboard/profile',
    '/pt/dashboard/restaurants',
    '/es/dashboard/restaurants/3f8b2d4e-9a1c-4d5b-8e7f-0a1b2c3d4e5f',
    '/fr/dashboard/menus/carte-du-midi',
    '/fr/admin',
    '/fr/admin/utilisateurs',
  ])('%s est suivi tel quel', (path) => {
    expect(isAllowedReturnTo(path)).toBe(true);
    expect(resolveReturnTo(path, 'fr')).toBe(path);
  });

  it('une destination dans une autre langue que la page est acceptée (liste blanche des langues)', () => {
    expect(resolveReturnTo('/en/dashboard/profile', 'fr')).toBe('/en/dashboard/profile');
  });
});

describe('returnTo : adresses absolues et protocoles dangereux', () => {
  it.each([
    'https://evil.example',
    'https://evil.example/fr/dashboard',
    'http://evil.example',
    '//evil.example',
    '//evil.example/fr/dashboard',
    '///evil.example',
    '\\\\evil.example',
    '/\\evil.example',
    '/\\/evil.example',
    '\\/evil.example',
    'javascript:alert(1)',
    'JavaScript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    'file:///etc/passwd',
    'mailto:victime@exemple.test',
    'evil.example/fr/dashboard',
    'fr/dashboard',
    '/fr/dashboard@evil.example',
    '/fr/dashboard:80',
  ])('%s est refusé : tableau de bord de la langue', (candidate) => {
    expect(isAllowedReturnTo(candidate)).toBe(false);
    expect(resolveReturnTo(candidate, 'fr')).toBe('/fr/dashboard');
    expect(resolveReturnTo(candidate, 'ar')).toBe('/ar/dashboard');
  });
});

describe('returnTo : détournements par encodage, remontée d’arborescence et caractères spéciaux', () => {
  it.each([
    '/fr/dashboard/../admin',
    '/fr/dashboard/./profile',
    '/fr/dashboard/..',
    '/fr/../../evil',
    '/fr/dashboard//profile',
    '/fr//dashboard',
    '/fr/dashboard/',
    '/fr/dashboard?next=//evil.example',
    '/fr/dashboard?x=1',
    '/fr/dashboard#fragment',
    '/fr/dashboard%2F..%2Fadmin',
    '/%2F%2Fevil.example',
    '/fr/%2e%2e/admin',
    '/fr/dashboard/%0d%0aSet-Cookie:x=1',
    '/fr/dashboard\r\nLocation: https://evil.example',
    '/fr/dashboard\nx',
    '/fr/dashboard\tx',
    '/fr/dashboard profile',
    '/fr/dashboard/<script>',
    "/fr/dashboard/'",
    '/fr/dashboard/"',
    '/fr/dashboard/‮evil',
    '/fr/dashboard/\u0000',
    '/fr/dashboard/é',
  ])('%j est refusé', (candidate) => {
    expect(isAllowedReturnTo(candidate)).toBe(false);
    expect(resolveReturnTo(candidate, 'fr')).toBe('/fr/dashboard');
  });

  it('une destination trop longue est refusée', () => {
    expect(isAllowedReturnTo(`/fr/dashboard/${'a'.repeat(300)}`)).toBe(false);
    expect(isAllowedReturnTo(`/fr/dashboard/${'a'.repeat(81)}`)).toBe(false);
    expect(isAllowedReturnTo(`/fr/dashboard/${'a'.repeat(80)}`)).toBe(true);
  });
});

describe('returnTo : liste blanche des espaces et des langues', () => {
  it.each([
    '/fr/login',
    '/fr/signup',
    '/fr/verify-email',
    '/fr',
    '/fr/',
    '/',
    '/fr/search',
    '/fr/restaurants/chez-awa',
    '/api/restaurants',
    '/_next/static/chunks/app.js',
    '/xx/dashboard',
    '/FR/dashboard',
    '/dashboard',
    '/dashboard/profile',
    '/fr/dashboardx',
    '/fr/administration',
  ])('%s n’est pas un espace privé de la liste : refusé', (candidate) => {
    expect(isAllowedReturnTo(candidate)).toBe(false);
    expect(resolveReturnTo(candidate, 'en')).toBe('/en/dashboard');
  });
});

describe('returnTo : valeurs qui ne sont pas des chaînes', () => {
  it.each([undefined, null, 0, 1, true, false, {}, [], ['/fr/dashboard'], { toString: () => '/fr/dashboard' }])(
    '%j est refusé',
    (candidate) => {
      expect(isAllowedReturnTo(candidate)).toBe(false);
      expect(resolveReturnTo(candidate, 'pt')).toBe('/pt/dashboard');
    },
  );

  it('une chaîne vide est refusée', () => {
    expect(resolveReturnTo('', 'es')).toBe('/es/dashboard');
  });
});

describe('returnTo : destination par défaut', () => {
  it('est le tableau de bord de la langue de la page', () => {
    expect(defaultReturnTo('fr')).toBe('/fr/dashboard');
    expect(defaultReturnTo('ar')).toBe('/ar/dashboard');
  });
});
