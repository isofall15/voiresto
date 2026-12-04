import { describe, expect, it } from 'vitest';
import { parseTargetUrl } from '../services/target-url';

// Adresse de destination d'une publicité (prompt 22) : seulement HTTPS vers un site public.
describe('adresse de destination', () => {
  it.each([
    ['https://exemple.com', 'https://exemple.com/'],
    ['HTTPS://Exemple.COM/Offre?x=1#y', 'https://exemple.com/Offre?x=1#y'],
    ['  https://sous.domaine.sn/a  ', 'https://sous.domaine.sn/a'],
  ])('accepte « %s »', (value, expected) => {
    expect(parseTargetUrl(value)).toBe(expected);
  });

  it.each([
    'javascript:alert(1)',
    'JavaScript:alert(1)',
    ' javascript://exemple.com/%0Aalert(1)',
    'data:text/html;base64,PHNjcmlwdD4=',
    'vbscript:msgbox',
    'file:///etc/passwd',
    'http://exemple.com',
    'ftp://exemple.com',
    '//exemple.com',
    '/chemin',
    'exemple.com',
    'https://utilisateur:motdepasse@exemple.com',
    'https://exemple.com@mechant.com',
    'https://192.168.1.10/',
    'https://2130706433/',
    'https://0x7f000001/',
    'https://[::1]/',
    'https://localhost/',
    'https://serveur.local/',
    'https://intranet.internal/',
    'https://intranet/',
    'https://exemple.com./',
    'https://exemple.com/<script>',
    'https://exemple.com/a b',
    'https://exemple.com\\@mechant.com',
    'https://',
    '',
    `https://exemple.com/${'a'.repeat(2000)}`,
  ])('refuse « %s »', (value) => {
    expect(parseTargetUrl(value)).toBeNull();
  });
});
