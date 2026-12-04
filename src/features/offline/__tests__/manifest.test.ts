import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import colors from '@/components/brand/brand-colors.json';
import { getDirection, locales } from '@/i18n/config';
import { loadMessages } from '@/i18n/messages';
import { parseColorTokens } from '../../../../scripts/brand/lib/color.mjs';
import { buildManifest, manifestPath } from '../services/manifest';

const root = process.cwd();
const tokens = parseColorTokens(readFileSync(join(root, 'src', 'app', 'globals.css'), 'utf8')) as Record<string, string>;
const token = (name: string) => (tokens[name] ?? '').toLowerCase();

describe('manifeste de l’application installable', () => {
  it('ses couleurs sont celles des jetons de la charte (vert 700 du logo et fond blanc)', () => {
    expect(token('green-700')).toMatch(/^#[0-9a-f]{6}$/);
    expect(colors.themeColor.toLowerCase()).toBe(token('green-700'));
    expect(colors.backgroundColor.toLowerCase()).toBe(token('white'));
    const charte = readFileSync(join(root, 'docs', 'brand', 'charte.md'), 'utf8').toLowerCase();
    expect(charte).toContain(`| \`green-700\` | ${colors.themeColor.toLowerCase()} |`);
  });

  it.each(locales)('%s : nom Voiresto, description traduite, langue, sens et page d’ouverture', async (locale) => {
    const messages = (await loadMessages(locale)) as { seo: { defaultDescription: string } };
    const manifest = buildManifest(locale, messages.seo.defaultDescription);
    expect(manifest).toMatchObject({
      id: '/',
      name: 'Voiresto',
      short_name: 'Voiresto',
      lang: locale,
      dir: getDirection(locale),
      start_url: `/${locale}`,
      scope: '/',
      display: 'standalone',
      theme_color: colors.themeColor,
      background_color: colors.backgroundColor,
    });
    expect(manifest.description).toBeTruthy();
    expect(manifestPath(locale)).toBe(`/${locale}/manifest.webmanifest`);
  });

  it('icônes 192, 512 et masquable : les fichiers existent aux tailles annoncées', async () => {
    const icons = buildManifest('fr', 'x').icons ?? [];
    expect(icons.map((icon) => `${icon.sizes} ${icon.purpose}`)).toEqual(['192x192 any', '512x512 any', '512x512 maskable']);
    for (const icon of icons) {
      const { width, height, format } = await sharp(join(root, 'public', icon.src)).metadata();
      expect(`${width}x${height} ${format}`).toBe(`${icon.sizes} png`);
    }
  });
});
