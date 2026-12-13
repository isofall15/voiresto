/**
 * Plan des pages légales : les sections et leurs blocs, dans l'ordre d'affichage. Les textes sont dans les fichiers de
 * traduction (espace « legal.<document>.<section>.<clé> ») ; un test vérifie que chaque clé existe dans les cinq langues.
 */
export const LEGAL_DOCUMENT_IDS = ['privacy', 'terms', 'legalNotice'] as const;

export type LegalDocumentId = (typeof LEGAL_DOCUMENT_IDS)[number];

export const LEGAL_PATHS = {
  privacy: '/privacy',
  terms: '/terms',
  legalNotice: '/legal-notice',
} as const satisfies Record<LegalDocumentId, string>;

export interface LegalSection {
  id: string;
  /** Paragraphes placés avant la liste. */
  paragraphs?: readonly string[];
  /** Éléments d'une liste à puces. */
  items?: readonly string[];
  /** Paragraphes placés après la liste. */
  closing?: readonly string[];
}

export const LEGAL_DOCUMENTS: Record<LegalDocumentId, readonly LegalSection[]> = {
  privacy: [
    { id: 'controller', paragraphs: ['p1'] },
    { id: 'visitors', items: ['position', 'recent', 'protection', 'logs'] },
    { id: 'owners', items: ['account', 'restaurant', 'payments', 'security', 'emails'] },
    { id: 'cookies', paragraphs: ['p1', 'p2'] },
    {
      id: 'recipients',
      paragraphs: ['intro'],
      items: ['supabase', 'vercel', 'upstash', 'brevo', 'saspay', 'github', 'turnstile', 'whatsapp'],
      closing: ['abroad'],
    },
    { id: 'retention', items: ['account', 'payments', 'backups', 'device'] },
    { id: 'rights', paragraphs: ['p1', 'p2', 'p3'] },
  ],
  terms: [
    { id: 'service', paragraphs: ['p1', 'p2'] },
    { id: 'account', paragraphs: ['p1'] },
    { id: 'subscription', items: ['duration', 'price', 'visible', 'renewal', 'end'] },
    { id: 'refunds', paragraphs: ['p1'] },
    { id: 'content', paragraphs: ['p1', 'p2'] },
    { id: 'moderation', paragraphs: ['p1'] },
    { id: 'sponsored', paragraphs: ['p1'] },
    { id: 'liability', paragraphs: ['p1'] },
    { id: 'law', paragraphs: ['p1', 'p2'] },
  ],
  legalNotice: [
    { id: 'publisher', paragraphs: ['p1', 'p2'] },
    { id: 'hosting', items: ['vercel', 'supabase', 'brevo'] },
    { id: 'payment', paragraphs: ['p1'] },
    { id: 'property', paragraphs: ['p1'] },
    // Attribution exigée par la licence des divisions administratives (docs/geography-strategy.md, section 12).
    { id: 'geodata', paragraphs: ['p1', 'p2'] },
  ],
};
