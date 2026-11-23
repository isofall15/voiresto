import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { batches, numberOption, PERF_OWNER_ID } from '../perf/generate-restaurants.mjs';
import { containerName, projectId, root, runSql } from '../perf/lib/local-database.mjs';

const read = (path: string) => readFileSync(join(root, path), 'utf8');

describe('scripts/perf : jeu de données synthétique de la recherche (jamais exécuté en production)', () => {
  describe('garde-fou : uniquement la base LOCALE, uniquement par docker exec', () => {
    it('le conteneur visé est celui de la base locale du projet', () => {
      expect(projectId('project_id = "nearesto"\n')).toBe('nearesto');
      expect(containerName('nearesto')).toBe('supabase_db_nearesto');
      expect(containerName()).toBe('supabase_db_nearesto');
    });

    it('un identifiant de projet inattendu est refusé (aucune injection dans le nom du conteneur)', () => {
      expect(() => containerName('nearesto; rm -rf /')).toThrow();
      expect(() => containerName('a b')).toThrow();
      expect(() => projectId('# pas de clé')).toThrow();
    });

    it('les variables psql acceptent des mots simples seulement', () => {
      expect(() => runSql('select 1', { variables: { 'x; drop': 1 } })).toThrow();
      expect(() => runSql('select 1', { variables: { first: "1; drop table restaurants" } })).toThrow();
      expect(() => runSql('select 1', { variables: { first: "' or 1=1" } })).toThrow();
    });

    it('aucun des scripts n\'ouvre de connexion réseau ni ne lit une adresse de base dans l\'environnement', () => {
      for (const file of [
        'scripts/perf/lib/local-database.mjs',
        'scripts/perf/generate-restaurants.mjs',
        'scripts/perf/measure-search.mjs',
      ]) {
        const source = read(file);
        expect(source, file).not.toMatch(/https?:\/\//);
        expect(source, file).not.toMatch(/process\.env/);
        expect(source, file).not.toMatch(/SUPABASE_URL|DATABASE_URL|SERVICE_ROLE|createClient|fetch\(/);
      }
      expect(read('scripts/perf/lib/local-database.mjs')).toContain("'docker'");
    });
  });

  describe('génération par lots', () => {
    it('numberOption : valeur par défaut, valeur donnée, valeur invalide refusée', () => {
      expect(numberOption([], '--count', 1_000_000)).toBe(1_000_000);
      expect(numberOption(['--count', '500'], '--count', 1_000_000)).toBe(500);
      expect(() => numberOption(['--count', 'abc'], '--count', 1)).toThrow();
      expect(() => numberOption(['--count', '0'], '--count', 1)).toThrow();
      expect(() => numberOption(['--count', '-5'], '--count', 1)).toThrow();
      expect(() => numberOption(['--count', '1.5'], '--count', 1)).toThrow();
    });

    it('batches : couvre tous les numéros, sans trou ni recouvrement', () => {
      expect(batches(10, 4)).toEqual([
        [1, 4],
        [5, 8],
        [9, 10],
      ]);
      const million = batches(1_000_000, 50_000);
      expect(million).toHaveLength(20);
      expect(million[0]).toEqual([1, 50_000]);
      expect(million.at(-1)).toEqual([950_001, 1_000_000]);
      for (let i = 1; i < million.length; i += 1) expect(million[i]![0]).toBe(million[i - 1]![1] + 1);
    });
  });

  describe('SQL de génération', () => {
    const batch = read('scripts/perf/generate-batch.sql');

    it('ne touche qu\'aux données du propriétaire synthétique et à des slugs « perf- »', () => {
      expect(batch).toContain(PERF_OWNER_ID);
      expect(batch).toContain("'perf-' ||");
      expect(batch).not.toMatch(/\bdelete\b|\bdrop\b|\btruncate\b/i);
    });

    it('est déterministe (aucune fonction aléatoire) : mesures comparables d\'une exécution à l\'autre', () => {
      expect(batch).not.toMatch(/\brandom\s*\(|gen_random_uuid/);
    });

    it('le nettoyage retire tout ce que le script crée', () => {
      const source = read('scripts/perf/generate-restaurants.mjs');
      for (const table of ['restaurant_photos', 'subscriptions', 'restaurants', 'profiles', 'auth.users']) {
        expect(source).toMatch(new RegExp(`delete from (public\\.)?${table.replace('.', '\\.')}`));
      }
    });
  });
});
