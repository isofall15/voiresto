import { describe, expect, it } from 'vitest';
import { locales } from '@/i18n/config';
import { formatAge } from '../services/format-age';

const NOW = 1_800_000_000_000;

describe('formatAge : l\'âge d\'une position mémorisée, dit simplement', () => {
  it('à l\'instant, en minutes, puis en heures (français)', () => {
    expect(formatAge(NOW - 10_000, NOW, 'fr')).toBe('cette minute-ci');
    expect(formatAge(NOW - 5 * 60_000, NOW, 'fr')).toBe('il y a 5 minutes');
    expect(formatAge(NOW - 3 * 3_600_000, NOW, 'fr')).toBe('il y a 3 heures');
  });

  it('anglais', () => {
    expect(formatAge(NOW - 5 * 60_000, NOW, 'en')).toBe('5 minutes ago');
    expect(formatAge(NOW - 3 * 3_600_000, NOW, 'en')).toBe('3 hours ago');
  });

  it('une date dans le futur (horloge déréglée) vaut « à l\'instant », jamais un nombre négatif', () => {
    expect(formatAge(NOW + 5 * 60_000, NOW, 'en')).not.toMatch(/-/);
  });

  it('arabe : chiffres LATINS (0 à 9)', () => {
    expect(formatAge(NOW - 5 * 60_000, NOW, 'ar')).not.toMatch(/[٠-٩]/);
  });

  it('fonctionne dans les cinq langues', () => {
    for (const locale of locales) {
      expect(formatAge(NOW - 90 * 60_000, NOW, locale)).not.toBe('');
    }
  });
});
