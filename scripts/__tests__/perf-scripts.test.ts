import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { batches, numberOption, PERF_OWNER_ID } from '../perf/generate-restaurants.mjs';
import { WORKLOAD, clientsOption, parseLog, parseSummary, percentile, summarize, workloadOption } from '../perf/measure-concurrency.mjs';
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
        'scripts/perf/measure-concurrency.mjs',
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

  describe('mesure sous charge concurrente (pgbench dans le conteneur local)', () => {
    it('percentile : interpolation linéaire, comme percentile_cont de PostgreSQL', () => {
      expect(percentile([1, 2, 3, 4, 5], 0.5)).toBe(3);
      expect(percentile([10, 20], 0.5)).toBe(15);
      expect(percentile([1, 2, 3, 4, 5], 0)).toBe(1);
      expect(percentile([1, 2, 3, 4, 5], 1)).toBe(5);
      expect(percentile([7], 0.95)).toBe(7);
      expect(percentile([], 0.5)).toBeNaN();
    });

    it('summarize : médiane, p95, p99 et maximum, quel que soit l\'ordre d\'entrée', () => {
      const values = Array.from({ length: 100 }, (_, i) => 100 - i);
      expect(summarize(values)).toEqual({ count: 100, p50: 50.5, p95: 95.05, p99: 99.01, max: 100 });
    });

    it('parseLog : durées en millisecondes rangées par script, lignes mal formées ignorées', () => {
      const log = ['0 1 2500 0 1700000000 100', '1 1 4000 1 1700000000 200', '0 2 1500 0 1700000001 300', 'ligne cassée', '2 1 x 0 1 1', ''].join('\n');
      const byScript = parseLog(log);
      expect(byScript.get(0)).toEqual([2.5, 1.5]);
      expect(byScript.get(1)).toEqual([4]);
      expect(byScript.has(2)).toBe(false);
    });

    it('parseSummary : débit et transactions échouées, 0 échec si pgbench n\'en indique pas', () => {
      expect(parseSummary('number of failed transactions: 3 (0.01%)\ntps = 1234.567 (without initial connection time)\n')).toEqual({ tps: 1234.567, failed: 3 });
      expect(parseSummary('tps = 10.5 (without initial connection time)')).toEqual({ tps: 10.5, failed: 0 });
      expect(parseSummary('rien').tps).toBeNaN();
    });

    it('clientsOption : liste par défaut, liste donnée, valeurs hors bornes refusées (la base locale accepte 100 connexions)', () => {
      expect(clientsOption([])).toEqual([1, 4, 8, 16, 32, 64]);
      expect(clientsOption(['--clients', '2,8'])).toEqual([2, 8]);
      expect(() => clientsOption(['--clients', '0'])).toThrow();
      expect(() => clientsOption(['--clients', '91'])).toThrow();
      expect(() => clientsOption(['--clients', '4,x'])).toThrow();
      expect(() => clientsOption(['--clients', '4; drop'])).toThrow();
    });

    it('workloadOption : tout le mélange, ou la seule proximité avec --proximity-only', () => {
      expect(workloadOption([])).toEqual(WORKLOAD);
      expect(workloadOption(['--proximity-only']).map((item) => item.name)).toEqual(['proximite']);
    });

    it('le mélange reproduit l\'API : rôle visiteur dans une transaction, 80 % de proximité, aucune écriture', () => {
      expect(WORKLOAD.map((item) => item.name)).toEqual(['proximite', 'nom_avec_position', 'zone_ordre_alphabetique']);
      const total = WORKLOAD.reduce((sum, item) => sum + item.weight, 0);
      expect(WORKLOAD[0]!.weight / total).toBe(0.8);
      for (const item of WORKLOAD) {
        expect(item.sql).toContain('begin;');
        expect(item.sql).toContain('set local role anon;');
        expect(item.sql).toContain('commit;');
        expect(item.sql).toMatch(/public\.search_(nearby_)?restaurants\(/);
        expect(item.sql).not.toMatch(/\b(insert|update|delete|drop|truncate)\b/i);
      }
    });
  });
});
