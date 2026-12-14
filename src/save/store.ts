// Where saves live (docs/TECH.md section 17): IndexedDB when the browser allows it, else localStorage (as
// JSON), else memory for this page only. Every access is wrapped: a failing store rejects with an Error and
// never throws past the caller. Slots (the load list's rows) and games (the full saves) are kept apart, so
// the list never reads the big records.

import { decodeJson, encodeJson } from './clone';
import type { SaveGame, SaveSlot, SaveStorageKind } from './types';

export interface SaveStore {
  readonly kind: SaveStorageKind;
  /** Write a save and its slot (one slot per id). */
  put(slot: SaveSlot, save: SaveGame): Promise<void>;
  get(id: string): Promise<SaveGame | null>;
  /** Every slot, in no particular order. */
  list(): Promise<SaveSlot[]>;
  remove(id: string): Promise<void>;
}

// Keep the original database name so existing saves remain available after the rename.
const DB_NAME = 'rise-of-warlords';
const DB_VERSION = 1;
const SLOTS = 'slots';
const GAMES = 'games';
/** Some browsers never answer an open (blocked or broken storage): give up after this. */
const OPEN_TIMEOUT_MS = 4000;

/** localStorage keys. */
export const LOCAL_INDEX_KEY = 'row.saves';
export const localGameKey = (id: string): string => `row.save.${id}`;

const toError = (err: unknown, fallback: string): Error =>
  err instanceof Error ? err : new Error(typeof err === 'string' && err !== '' ? err : fallback);

/** A slot read back from storage, or null when it is not one. */
export function asSlot(v: unknown): SaveSlot | null {
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  if (typeof o.id !== 'string' || typeof o.name !== 'string' || typeof o.savedAt !== 'string') return null;
  const slot: SaveSlot = {
    id: o.id,
    name: o.name,
    savedAt: o.savedAt,
    summary: typeof o.summary === 'string' ? o.summary : '',
    autosave: o.autosave === true,
  };
  if (typeof o.version === 'number') slot.version = o.version;
  if (typeof o.tick === 'number') slot.tick = o.tick;
  return slot;
}

const slotsOf = (list: unknown): SaveSlot[] => {
  if (!Array.isArray(list)) return [];
  const out: SaveSlot[] = [];
  for (const v of list) {
    const s = asSlot(v);
    if (s !== null) out.push(s);
  }
  return out;
};

/** Run a store operation; a synchronous throw becomes a rejection. */
function attempt<T>(what: string, op: () => Promise<T>): Promise<T> {
  try {
    return op().catch((err: unknown) => Promise.reject(toError(err, what)));
  } catch (err) {
    return Promise.reject(toError(err, what));
  }
}

function request<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(toError(r.error, 'IndexedDB request failed'));
  });
}

function committed(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(toError(tx.error, 'IndexedDB write failed'));
    tx.onabort = () => reject(toError(tx.error, 'IndexedDB write was aborted'));
  });
}

/** Run the writes of a readwrite transaction; one that throws (a value that cannot be stored) aborts it. */
function write(tx: IDBTransaction, ops: () => void): Promise<void> {
  const done = committed(tx);
  try {
    ops();
  } catch (err) {
    done.catch(() => undefined);
    try {
      tx.abort();
    } catch {
      // Already finished.
    }
    throw err;
  }
  return done;
}

export class IdbSaveStore implements SaveStore {
  readonly kind = 'indexedDB';
  private readonly db: IDBDatabase;

  private constructor(db: IDBDatabase) {
    this.db = db;
    // Another tab upgrading the database: let it (this tab's next access fails and says so).
    db.onversionchange = () => db.close();
  }

  /** Open (and create) the saves database. Rejects when IndexedDB is missing, broken or blocked. */
  static open(factory: IDBFactory, timeoutMs = OPEN_TIMEOUT_MS): Promise<IdbSaveStore> {
    return new Promise((resolve, reject) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const fail = (err: unknown): void => {
        if (settled) return;
        settled = true;
        if (timer !== undefined) clearTimeout(timer);
        reject(toError(err, 'IndexedDB could not be opened'));
      };
      let req: IDBOpenDBRequest;
      try {
        req = factory.open(DB_NAME, DB_VERSION);
      } catch (err) {
        fail(err);
        return;
      }
      timer = setTimeout(() => fail(new Error('IndexedDB did not open in time')), timeoutMs);
      req.onupgradeneeded = () => {
        try {
          const db = req.result;
          if (!db.objectStoreNames.contains(SLOTS)) db.createObjectStore(SLOTS, { keyPath: 'id' });
          if (!db.objectStoreNames.contains(GAMES)) db.createObjectStore(GAMES);
        } catch (err) {
          fail(err);
        }
      };
      req.onsuccess = () => {
        let db: IDBDatabase;
        try {
          db = req.result;
        } catch (err) {
          fail(err);
          return;
        }
        if (settled) {
          try {
            db.close();
          } catch {
            // Already closed.
          }
          return;
        }
        settled = true;
        if (timer !== undefined) clearTimeout(timer);
        resolve(new IdbSaveStore(db));
      };
      req.onerror = () => fail(req.error);
    });
  }

  put(slot: SaveSlot, save: SaveGame): Promise<void> {
    return attempt('The save could not be written', () => {
      const tx = this.db.transaction([SLOTS, GAMES], 'readwrite');
      return write(tx, () => {
        tx.objectStore(GAMES).put(save, slot.id);
        tx.objectStore(SLOTS).put(slot);
      });
    }).catch((err: unknown) => Promise.reject(quotaError(err)));
  }

  get(id: string): Promise<SaveGame | null> {
    return attempt('The save could not be read', async () => {
      const tx = this.db.transaction(GAMES, 'readonly');
      const v = await request(tx.objectStore(GAMES).get(id) as IDBRequest<SaveGame | undefined>);
      return v ?? null;
    });
  }

  list(): Promise<SaveSlot[]> {
    return attempt('The saves could not be listed', async () => {
      const tx = this.db.transaction(SLOTS, 'readonly');
      return slotsOf(await request(tx.objectStore(SLOTS).getAll()));
    });
  }

  remove(id: string): Promise<void> {
    return attempt('The save could not be deleted', () => {
      const tx = this.db.transaction([SLOTS, GAMES], 'readwrite');
      return write(tx, () => {
        tx.objectStore(GAMES).delete(id);
        tx.objectStore(SLOTS).delete(id);
      });
    });
  }
}

/** The fallback: one JSON entry per save plus an index of slots. */
export class LocalSaveStore implements SaveStore {
  readonly kind = 'localStorage';
  private readonly storage: Storage;

  constructor(storage: Storage) {
    this.storage = storage;
  }

  put(slot: SaveSlot, save: SaveGame): Promise<void> {
    return attempt('The save could not be written', async () => {
      const key = localGameKey(slot.id);
      try {
        this.storage.setItem(key, encodeJson(save));
      } catch (err) {
        throw quotaError(err);
      }
      try {
        const list = this.index().filter((s) => s.id !== slot.id);
        list.push(slot);
        this.storage.setItem(LOCAL_INDEX_KEY, encodeJson(list));
      } catch (err) {
        // No slot for it: drop the save again rather than leave it unlisted.
        this.storage.removeItem(key);
        throw quotaError(err);
      }
    });
  }

  get(id: string): Promise<SaveGame | null> {
    return attempt('The save could not be read', async () => {
      const text = this.storage.getItem(localGameKey(id));
      return text === null ? null : decodeJson<SaveGame>(text);
    });
  }

  list(): Promise<SaveSlot[]> {
    return attempt('The saves could not be listed', async () => this.index());
  }

  remove(id: string): Promise<void> {
    return attempt('The save could not be deleted', async () => {
      this.storage.removeItem(localGameKey(id));
      this.storage.setItem(LOCAL_INDEX_KEY, encodeJson(this.index().filter((s) => s.id !== id)));
    });
  }

  private index(): SaveSlot[] {
    const text = this.storage.getItem(LOCAL_INDEX_KEY);
    if (text === null) return [];
    try {
      return slotsOf(decodeJson<unknown>(text));
    } catch {
      return [];
    }
  }
}

function quotaError(err: unknown): Error {
  const name = typeof err === 'object' && err !== null ? (err as { name?: unknown }).name : undefined;
  if (name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED') {
    return new Error('Not enough storage space for this save. Delete some saves and try again.');
  }
  return toError(err, 'The save could not be written');
}

/** Last resort: saves for this page only. */
export class MemorySaveStore implements SaveStore {
  readonly kind = 'memory';
  private readonly slots = new Map<string, SaveSlot>();
  private readonly games = new Map<string, string>();

  put(slot: SaveSlot, save: SaveGame): Promise<void> {
    return attempt('The save could not be written', async () => {
      // Stored as text, so later changes to the objects never reach the save.
      this.games.set(slot.id, encodeJson(save));
      this.slots.set(slot.id, { ...slot });
    });
  }

  get(id: string): Promise<SaveGame | null> {
    return attempt('The save could not be read', async () => {
      const text = this.games.get(id);
      return text === undefined ? null : decodeJson<SaveGame>(text);
    });
  }

  list(): Promise<SaveSlot[]> {
    return attempt('The saves could not be listed', async () => Array.from(this.slots.values(), (s) => ({ ...s })));
  }

  remove(id: string): Promise<void> {
    return attempt('The save could not be deleted', async () => {
      this.games.delete(id);
      this.slots.delete(id);
    });
  }
}

/** localStorage when it can be written, else null (private modes and sandboxes may refuse it). */
function usableStorage(storage: Storage | null | undefined): Storage | null {
  if (storage === null || storage === undefined) return null;
  try {
    const probe = 'row.saves.probe';
    storage.setItem(probe, '1');
    storage.removeItem(probe);
    return storage;
  } catch {
    return null;
  }
}

/** What the store may use; the browser's own by default. */
export interface StoreEnv {
  indexedDB?: IDBFactory | null;
  storage?: Storage | null;
  timeoutMs?: number;
}

function browserEnv(): StoreEnv {
  const env: StoreEnv = {};
  try {
    env.indexedDB = typeof indexedDB !== 'undefined' ? indexedDB : null;
  } catch {
    env.indexedDB = null;
  }
  try {
    env.storage = typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    env.storage = null;
  }
  return env;
}

/** The best store available: IndexedDB, else localStorage, else memory. Never rejects. */
export async function openSaveStore(env: StoreEnv = browserEnv()): Promise<SaveStore> {
  const factory = env.indexedDB;
  if (factory !== null && factory !== undefined) {
    try {
      return await IdbSaveStore.open(factory, env.timeoutMs);
    } catch (err) {
      console.warn('Saves: IndexedDB unavailable, using localStorage.', err);
    }
  }
  const storage = usableStorage(env.storage);
  if (storage !== null) return new LocalSaveStore(storage);
  console.warn('Saves: no persistent storage, saves last until the page closes.');
  return new MemorySaveStore();
}
