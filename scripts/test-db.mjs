#!/usr/bin/env node
/**
 * Tests de base de données (pgTAP, « supabase test db ») sur la pile Supabase LOCALE (script « npm run test:db »).
 * Une erreur de connexion passagère (base qui redémarre, poste chargé) est rejouée jusqu'à deux fois ; un vrai
 * échec de test ne l'est jamais. Le code de sortie est celui de la CLI.
 */
import { runSupabase } from './lib/supabase-cli.mjs';

const result = runSupabase(['test', 'db'], { retries: 2 });
process.stdout.write(result.stdout);
process.stderr.write(result.stderr);
process.exit(result.status ?? 1);
