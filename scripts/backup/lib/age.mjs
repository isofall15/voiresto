/**
 * Chiffrement des sauvegardes avec « age » (https://age-encryption.org, outil standard et audité).
 *
 *  - Les sauvegardes sont chiffrées avec une CLÉ PUBLIQUE (« age1… ») : GitHub et le dépôt des copies ne détiennent
 *    jamais de quoi les déchiffrer. La clé PRIVÉE (« AGE-SECRET-KEY-… ») reste hors ligne chez le propriétaire et
 *    n'est utilisée qu'à la restauration.
 *  - Ce module refuse de chiffrer vers une valeur qui ressemble à une clé privée : coller la mauvaise clé dans la
 *    configuration ne doit jamais publier une clé secrète.
 */
import { readFileSync } from 'node:fs';
import { execute, stepFailure } from './exec.mjs';

// Deux formes de destinataire, toutes deux du jeu bech32 (ni 1, ni b, ni i, ni o) :
//  - X25519 classique : « age1 » puis 58 caractères (62 au total) ;
//  - hybride post-quantique ML-KEM-768 + X25519, forme par défaut de age-keygen depuis la version 1.4 : « age1pq1 » puis environ
//    1 950 caractères. Recommandée ici : les sauvegardes sont gardées longtemps et contiennent des données personnelles.
const BECH32 = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const RECIPIENT = new RegExp(`^age1[${BECH32}]{58}$|^age1pq1[${BECH32}]{1000,4000}$`);

export function isPublicRecipient(value) {
  return typeof value === 'string' && RECIPIENT.test(value);
}

/** Lève une erreur si la valeur n'est pas une clé PUBLIQUE age. Le message ne reprend jamais la valeur. */
export function assertPublicRecipient(value) {
  if (typeof value === 'string' && value.includes('AGE-SECRET-KEY-')) {
    throw new Error(
      'La valeur donnée comme destinataire est une clé PRIVÉE age : elle ne doit jamais être configurée ici. ' +
        'Utiliser la clé publique (elle commence par « age1 »).',
    );
  }
  if (!isPublicRecipient(value)) {
    throw new Error('Destinataire age invalide : une clé publique commence par « age1 » (classique : 62 caractères).');
  }
}

function binary(name) {
  return process.env[name === 'age' ? 'AGE_BIN' : 'AGE_KEYGEN_BIN'] || name;
}

/** Version de age (« v1.4.0 »), ou null si l'outil est absent. */
export function ageVersion() {
  const result = execute(binary('age'), ['--version']);
  return result.status === 0 ? result.stdout.trim() : null;
}

export function encryptFile({ input, output, recipient }) {
  assertPublicRecipient(recipient);
  const result = execute(binary('age'), ['--encrypt', '--recipient', recipient, '--output', output, input]);
  if (result.status !== 0) throw stepFailure('chiffrement', result);
}

export function decryptFile({ input, output, identityFile }) {
  const result = execute(binary('age'), ['--decrypt', '--identity', identityFile, '--output', output, input]);
  if (result.status !== 0) throw stepFailure('déchiffrement', result);
}

/**
 * Crée une paire de clés : écrit la clé PRIVÉE dans `output` et retourne la clé PUBLIQUE.
 * Réservé aux essais automatiques et à la création de la vraie clé hors du dépôt.
 */
export function generateIdentity({ output }) {
  const result = execute(binary('age-keygen'), ['-o', output]);
  if (result.status !== 0) throw stepFailure('création de la clé', result);
  const match = /public key: (age1[a-z0-9]+)/i.exec(readFileSync(output, 'utf8'));
  if (!match) throw new Error('Clé publique introuvable dans le fichier créé par age-keygen.');
  return match[1];
}
