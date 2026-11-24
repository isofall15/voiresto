import { describe, expect, it } from 'vitest';
import { buildTelLink, contactLinks, displayPhone } from '../services/contact';

describe('liens de contact d’un restaurant', () => {
  it('construit le lien WhatsApp et le lien d’appel avec le même numéro international', () => {
    expect(contactLinks('221', '771234567')).toEqual({
      whatsapp: 'https://wa.me/221771234567',
      tel: 'tel:+221771234567',
      display: '+221 771234567',
    });
  });

  it('nettoie les séparateurs, le « + » et le zéro de ligne nationale', () => {
    expect(buildTelLink('+221', '0 77 123-45.67')).toBe('tel:+221771234567');
    expect(contactLinks('225', '07 12 34 56 78').whatsapp).toBe('https://wa.me/2257123456' + '78');
  });

  it('n’affiche aucun lien pour un numéro inutilisable (jamais de lien approximatif)', () => {
    for (const [code, number] of [
      ['221', 'abc'],
      ['221', '12'],
      ['', '771234567'],
      ['0221', '771234567'],
      ['221', '77 12 34; drop'],
      ['221', '1234567890123456'],
    ] as const) {
      const links = contactLinks(code, number);
      expect(links.tel, `${code} ${number}`).toBeNull();
      expect(links.whatsapp, `${code} ${number}`).toBeNull();
    }
  });

  it('le lien ne contient que des chiffres : aucun texte venant de la donnée n’y entre', () => {
    const links = contactLinks('221', '77 123 45 67 ');
    expect(links.tel).toMatch(/^tel:\+\d+$/);
    expect(links.whatsapp).toMatch(/^https:\/\/wa\.me\/\d+$/);
  });

  it('affiche le numéro lisible (indicatif, espace, numéro), espaces réduits', () => {
    expect(displayPhone('+221', ' 77   123  45 67 ')).toBe('+221 77 123 45 67');
  });
});
