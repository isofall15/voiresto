import { describe, expect, it } from 'vitest';
import { buildWhatsAppLink, internationalNumber } from '../services/whatsapp';

describe('buildWhatsAppLink : https://wa.me/ avec le numéro international nettoyé', () => {
  it('construit le lien d\'un numéro valide (indicatif et numéro national)', () => {
    expect(buildWhatsAppLink('221', '771234567')).toBe('https://wa.me/221771234567');
    expect(buildWhatsAppLink('225', '0707070707')).toBe('https://wa.me/225707070707');
  });

  it('nettoie les séparateurs usuels (espaces, « + », tirets, points, parenthèses)', () => {
    expect(buildWhatsAppLink('+221', '77 123 45 67')).toBe('https://wa.me/221771234567');
    expect(buildWhatsAppLink('221', '(77) 123-45.67')).toBe('https://wa.me/221771234567');
    expect(buildWhatsAppLink(' 221 ', ' 771234567 ')).toBe('https://wa.me/221771234567');
  });

  it('retire les zéros de tête du numéro national (préfixe de ligne nationale)', () => {
    expect(buildWhatsAppLink('221', '0771234567')).toBe('https://wa.me/221771234567');
    expect(buildWhatsAppLink('221', '00771234567')).toBe('https://wa.me/221771234567');
  });

  describe('numéros mal formés : aucun lien, jamais un lien approximatif', () => {
    it.each([
      ['lettres dans le numéro', '221', '77abc4567'],
      ['symbole dangereux', '221', '771234567;rm'],
      ['adresse piégée', '221', '771234567/../evil'],
      ['numéro vide', '221', ''],
      ['numéro de zéros', '221', '0000000'],
      ['indicatif vide', '', '771234567'],
      ['indicatif avec lettres', '2x1', '771234567'],
      ['indicatif commençant par zéro', '021', '771234567'],
      ['indicatif trop long', '22122', '771234567'],
      ['trop court (moins de 7 chiffres au total)', '22', '1234'],
      ['trop long (plus de 15 chiffres au total)', '221', '77123456789012'],
    ])('%s', (_label, code, national) => {
      expect(buildWhatsAppLink(code, national)).toBeNull();
    });
  });

  it('le lien ne contient que des chiffres après l\'adresse de base : aucun texte venu d\'une donnée', () => {
    const link = buildWhatsAppLink('+221', '77 123 45 67');
    expect(link).toMatch(/^https:\/\/wa\.me\/\d{7,15}$/);
  });

  it('internationalNumber : chiffres seuls, 7 à 15, sans zéro de tête', () => {
    expect(internationalNumber('221', '771234567')).toBe('221771234567');
    expect(internationalNumber('1', '2025550123')).toBe('12025550123');
    // Bornes de la norme E.164 : 7 chiffres au moins, 15 au plus.
    expect(internationalNumber('221', '1234')).toBe('2211234');
    expect(internationalNumber('221', '123456789012')).toBe('221123456789012');
    expect(internationalNumber('221', '1234567890123')).toBeNull();
  });
});
