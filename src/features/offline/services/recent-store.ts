import { MAX_RECENT_RESTAURANTS } from './cache-rules';

/**
 * Derniers restaurants et menus consultés, gardés dans le navigateur (IndexedDB) pour la page hors connexion. Données
 * PUBLIQUES seulement : nom, lieu, adresses des pages et date. Purgées à la déconnexion (purge.ts). Une petite couche maison
 * suffit : aucune bibliothèque ajoutée.
 */

export type VisitKind = 'restaurant' | 'menus';

export type Visit = {
  slug: string;
  locale: string;
  name: string;
  place: string;
  kind: VisitKind;
};

export type RecentRestaurant = {
  slug: string;
  locale: string;
  name: string;
  place: string;
  /** Dernière consultation avec le réseau (ISO 8601). */
  updatedAt: string;
  /** Adresses des pages consultées, dans la langue de la dernière visite. */
  pages: Partial<Record<VisitKind, string>>;
};

const pathOf = (visit: Visit) => `/${visit.locale}/restaurants/${visit.slug}${visit.kind === 'menus' ? '/menus' : ''}`;

/** Ajoute une visite : le plus récent d'abord, un seul enregistrement par restaurant, nombre plafonné. */
export function addVisit(
  entries: RecentRestaurant[],
  visit: Visit,
  now: Date,
  max: number = MAX_RECENT_RESTAURANTS,
): { entries: RecentRestaurant[]; removed: RecentRestaurant[] } {
  const previous = entries.find((entry) => entry.slug === visit.slug);
  const kept = previous && previous.locale === visit.locale ? previous.pages : {};
  const updated: RecentRestaurant = {
    slug: visit.slug,
    locale: visit.locale,
    name: visit.name,
    place: visit.place,
    updatedAt: now.toISOString(),
    pages: { ...kept, [visit.kind]: pathOf(visit) },
  };
  const all = [updated, ...sortByDate(entries.filter((entry) => entry.slug !== visit.slug))];
  return { entries: all.slice(0, max), removed: all.slice(max) };
}

export function sortByDate(entries: RecentRestaurant[]): RecentRestaurant[] {
  return [...entries].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

const DATABASE = 'voiresto-offline';
const STORE = 'recent';

function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withStore<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => Promise<T>): Promise<T> {
  const opening = indexedDB.open(DATABASE, 1);
  opening.onupgradeneeded = () => opening.result.createObjectStore(STORE, { keyPath: 'slug' });
  const database = await done(opening);
  try {
    const transaction = database.transaction(STORE, mode);
    const finished = new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
    });
    const result = await work(transaction.objectStore(STORE));
    await finished;
    return result;
  } finally {
    database.close();
  }
}

// Un navigateur sans stockage (navigation privée, espace plein) ne doit rien casser : chaque accès est tolérant.

export async function readRecent(): Promise<RecentRestaurant[]> {
  try {
    return sortByDate(await withStore('readonly', (store) => done(store.getAll() as IDBRequest<RecentRestaurant[]>)));
  } catch {
    return [];
  }
}

export async function recordVisit(visit: Visit, now: Date = new Date()): Promise<void> {
  try {
    await withStore('readwrite', async (store) => {
      const current = await done(store.getAll() as IDBRequest<RecentRestaurant[]>);
      const next = addVisit(current, visit, now);
      for (const entry of next.removed) store.delete(entry.slug);
      const [latest] = next.entries;
      if (latest) store.put(latest);
    });
  } catch {
    // Rien à faire : la visite n'est simplement pas gardée.
  }
}

export async function clearRecent(): Promise<void> {
  try {
    await withStore('readwrite', async (store) => {
      store.clear();
    });
  } catch {
    // Aucun stockage : rien à effacer.
  }
}
