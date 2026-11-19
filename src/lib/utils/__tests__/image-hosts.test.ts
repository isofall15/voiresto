import { describe, expect, it } from 'vitest';
import { supabaseImagePatterns } from '../image-hosts';

describe('supabaseImagePatterns (liste blanche des images distantes)', () => {
  it('n’autorise que le stockage public du projet Supabase, en HTTPS', () => {
    expect(supabaseImagePatterns('https://abcdefgh.supabase.co')).toEqual([
      {
        protocol: 'https',
        hostname: 'abcdefgh.supabase.co',
        pathname: '/storage/v1/object/public/**',
      },
    ]);
  });

  it('ignore le chemin et les paramètres de l’adresse fournie', () => {
    const [pattern] = supabaseImagePatterns('https://abcdefgh.supabase.co/rest/v1/?x=1');

    expect(pattern?.hostname).toBe('abcdefgh.supabase.co');
    expect(pattern?.pathname).toBe('/storage/v1/object/public/**');
  });

  it('n’autorise aucune image distante sans adresse valide', () => {
    expect(supabaseImagePatterns(undefined)).toEqual([]);
    expect(supabaseImagePatterns('')).toEqual([]);
    expect(supabaseImagePatterns('pas une adresse')).toEqual([]);
  });

  it('refuse le HTTP et les schémas inattendus', () => {
    expect(supabaseImagePatterns('http://abcdefgh.supabase.co')).toEqual([]);
    expect(supabaseImagePatterns('javascript:alert(1)')).toEqual([]);
    expect(supabaseImagePatterns('ftp://abcdefgh.supabase.co')).toEqual([]);
  });

  it('ne produit jamais de motif générique', () => {
    for (const pattern of supabaseImagePatterns('https://abcdefgh.supabase.co')) {
      expect(pattern.hostname).not.toContain('*');
    }
  });
});
