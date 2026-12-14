// Save storage (docs/TECH.md section 17): the IndexedDB store on a fake IndexedDB, the localStorage
// fallback (and its quota error), the memory store, the fallback order, the JSON codec, and the save list:
// newest first, delete, and autosave rotation (the newest AUTOSAVE_KEEP are kept).

import { afterEach, describe, expect, it } from 'vitest';
import type { GameOptions } from '../src/game/Game';
import {
  AUTOSAVE_KEEP,
  deleteSave,
  listSaves,
  readSave,
  refreshSaves,
  SAVE_VERSION,
  setSaveStore,
  writeSave,
  type SaveGame,
  type SaveSlot,
} from '../src/save';
import { clonePlain, decodeJson, encodeJson } from '../src/save/clone';
import { IdbSaveStore, LOCAL_INDEX_KEY, LocalSaveStore, localGameKey, MemorySaveStore, openSaveStore, type SaveStore } from '../src/save/store';

// ---- A small fake IndexedDB: object stores, transactions that commit when their requests are done ----

type Done = (() => void) | null;

class FakeRequest<T> {
  result!: T;
  error: Error | null = null;
  onsuccess: Done = null;
  onerror: Done = null;
}

class FakeOpenRequest extends FakeRequest<FakeDb> {
  onupgradeneeded: Done = null;
  onblocked: Done = null;
}

interface FakeObjectStoreData {
  keyPath: string | null;
  data: Map<string, unknown>;
}

class FakeDb {
  readonly stores = new Map<string, FakeObjectStoreData>();
  readonly objectStoreNames = { contains: (n: string): boolean => this.stores.has(n) };
  onversionchange: Done = null;
  failWrites = false;
  closed = false;

  createObjectStore(name: string, opts?: { keyPath?: string }): void {
    this.stores.set(name, { keyPath: opts?.keyPath ?? null, data: new Map() });
  }

  transaction(names: string | string[], _mode?: string): FakeTx {
    if (this.closed) throw new Error('InvalidStateError: the database is closed');
    for (const n of Array.isArray(names) ? names : [names]) if (!this.stores.has(n)) throw new Error(`NotFoundError: ${n}`);
    return new FakeTx(this);
  }

  close(): void {
    this.closed = true;
  }
}

class FakeTx {
  oncomplete: Done = null;
  onerror: Done = null;
  onabort: Done = null;
  error: Error | null = null;
  private pending = 0;
  private finished = false;

  constructor(readonly db: FakeDb) {}

  objectStore(name: string): FakeStore {
    return new FakeStore(this, this.db.stores.get(name)!);
  }

  run<T>(op: () => T, write: boolean): FakeRequest<T> {
    const req = new FakeRequest<T>();
    this.pending++;
    setTimeout(() => {
      if (this.finished) return;
      if (write && this.db.failWrites) {
        req.error = new Error('write refused');
        this.error = req.error;
        this.finished = true;
        req.onerror?.();
        this.onerror?.();
        this.onabort?.();
        return;
      }
      req.result = op();
      req.onsuccess?.();
      this.pending--;
      if (this.pending === 0) {
        setTimeout(() => {
          if (this.pending !== 0 || this.finished) return;
          this.finished = true;
          this.oncomplete?.();
        }, 0);
      }
    }, 0);
    return req;
  }
}

class FakeStore {
  constructor(
    private readonly tx: FakeTx,
    private readonly store: FakeObjectStoreData,
  ) {}

  put(value: unknown, key?: string): FakeRequest<string> {
    // Like IndexedDB: a structured clone at once.
    const copy = structuredClone(value);
    const k = this.store.keyPath !== null ? String((value as Record<string, unknown>)[this.store.keyPath]) : key!;
    return this.tx.run(() => {
      this.store.data.set(k, copy);
      return k;
    }, true);
  }

  get(key: string): FakeRequest<unknown> {
    return this.tx.run(() => (this.store.data.has(key) ? structuredClone(this.store.data.get(key)) : undefined), false);
  }

  getAll(): FakeRequest<unknown[]> {
    return this.tx.run(() => Array.from(this.store.data.values(), (v) => structuredClone(v)), false);
  }

  delete(key: string): FakeRequest<undefined> {
    return this.tx.run(() => {
      this.store.data.delete(key);
      return undefined;
    }, true);
  }
}

class FakeIdbFactory {
  readonly dbs = new Map<string, FakeDb>();
  failOpen = false;
  hang = false;
  opens = 0;

  open(name: string, _version?: number): FakeOpenRequest {
    this.opens++;
    const req = new FakeOpenRequest();
    if (this.hang) return req;
    setTimeout(() => {
      if (this.failOpen) {
        req.error = new Error('denied');
        req.onerror?.();
        return;
      }
      let db = this.dbs.get(name);
      const fresh = db === undefined;
      if (db === undefined) {
        db = new FakeDb();
        this.dbs.set(name, db);
      }
      req.result = db;
      if (fresh) req.onupgradeneeded?.();
      req.onsuccess?.();
    }, 0);
    return req;
  }
}

const asFactory = (f: FakeIdbFactory): IDBFactory => f as unknown as IDBFactory;

// ---- A fake localStorage with an optional quota ----

class FakeStorage implements Storage {
  private readonly map = new Map<string, string>();
  constructor(private readonly quota = Infinity) {}

  get length(): number {
    return this.map.size;
  }

  clear(): void {
    this.map.clear();
  }

  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }

  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }

  setItem(key: string, value: string): void {
    let used = 0;
    for (const [k, v] of this.map) if (k !== key) used += k.length + v.length;
    if (used + key.length + value.length > this.quota) {
      const err = new Error('The quota has been exceeded.');
      err.name = 'QuotaExceededError';
      throw err;
    }
    this.map.set(key, String(value));
  }
}

// ---- Fixtures ----

const OPTIONS: GameOptions = { seed: 7, debug: false, mode: 'skirmish' };

function fakeSave(name: string, savedAt: string, tick = 100): SaveGame {
  return {
    version: SAVE_VERSION,
    name,
    savedAt,
    options: clonePlain(OPTIONS),
    tick,
    log: [
      { tick: 3, cmd: { kind: 'move', squadIds: [1, 2], target: { x: 10, z: -0 }, facing: null, frontage: null } },
      { tick: 9, cmd: { kind: 'digIn', squadIds: [1], facing: Infinity } },
    ],
    summary: `Nile Valley, Ancient Age, ${name}`,
  };
}

function slotOf(id: string, save: SaveGame, autosave = false): SaveSlot {
  return { id, name: save.name, savedAt: save.savedAt, summary: save.summary, autosave, version: save.version, tick: save.tick };
}

/** put, list, get and remove on any store. */
async function roundTrip(store: SaveStore): Promise<void> {
  const a = fakeSave('First', '2026-10-24T10:00:00.000Z');
  const b = fakeSave('Second', '2026-10-24T11:00:00.000Z');
  await store.put(slotOf('a', a), a);
  await store.put(slotOf('b', b, true), b);
  const list = await store.list();
  expect(list.map((s) => s.id).sort()).toEqual(['a', 'b']);
  expect(list.find((s) => s.id === 'b')!.autosave).toBe(true);
  const got = await store.get('a');
  expect(got).toEqual(a);
  // A copy: changing what came back changes nothing stored.
  got!.log.length = 0;
  expect((await store.get('a'))!.log).toHaveLength(2);
  // Numbers JSON cannot hold survive.
  const dig = (await store.get('a'))!.log[1]!.cmd as { facing: number };
  expect(dig.facing).toBe(Infinity);
  // The same id again replaces the save.
  const a2 = fakeSave('First again', '2026-10-24T12:00:00.000Z');
  await store.put(slotOf('a', a2), a2);
  expect((await store.list()).length).toBe(2);
  expect((await store.get('a'))!.name).toBe('First again');
  await store.remove('a');
  expect(await store.get('a')).toBeNull();
  expect((await store.list()).map((s) => s.id)).toEqual(['b']);
  // Removing what is not there is fine.
  await store.remove('nothing');
}

afterEach(() => setSaveStore(null));

describe('JSON codec', () => {
  it('keeps Infinity, NaN and -0, and plain data deep', () => {
    const v = { a: [1, -0, Infinity, -Infinity, NaN], b: { c: 'x', d: null, e: true }, f: { '~n': 'not alone', g: 1 } };
    const back = decodeJson<typeof v>(encodeJson(v));
    expect(Object.is(back.a[1], -0)).toBe(true);
    expect(back.a[2]).toBe(Infinity);
    expect(back.a[3]).toBe(-Infinity);
    expect(back.a[4]).toBeNaN();
    expect(back.b).toEqual(v.b);
    expect(back.f).toEqual(v.f);
  });

  it('copies plain data without sharing', () => {
    const v = { list: [{ x: 1 }], m: { y: [2, 3] } };
    const c = clonePlain(v);
    expect(c).toEqual(v);
    c.list[0]!.x = 9;
    c.m.y.push(4);
    expect(v.list[0]!.x).toBe(1);
    expect(v.m.y).toEqual([2, 3]);
  });
});

describe('save stores', () => {
  it('IndexedDB store: put, list, get, replace, remove', async () => {
    const factory = new FakeIdbFactory();
    const store = await IdbSaveStore.open(asFactory(factory));
    expect(store.kind).toBe('indexedDB');
    await roundTrip(store);
    // The database and its two object stores were made once.
    expect(factory.dbs.size).toBe(1);
    const db = Array.from(factory.dbs.values())[0]!;
    expect(Array.from(db.stores.keys()).sort()).toEqual(['games', 'slots']);
  });

  it('IndexedDB store: a refused write rejects with an Error', async () => {
    const factory = new FakeIdbFactory();
    const store = await IdbSaveStore.open(asFactory(factory));
    const db = Array.from(factory.dbs.values())[0]!;
    db.failWrites = true;
    const s = fakeSave('x', '2026-10-24T10:00:00.000Z');
    await expect(store.put(slotOf('x', s), s)).rejects.toThrow(/refused/);
    // A closed database: the synchronous throw becomes a rejection too.
    db.failWrites = false;
    db.close();
    await expect(store.list()).rejects.toBeInstanceOf(Error);
  });

  it('localStorage store: put, list, get, replace, remove', async () => {
    const storage = new FakeStorage();
    const store = new LocalSaveStore(storage);
    await roundTrip(store);
    expect(storage.getItem(localGameKey('b'))).not.toBeNull();
    expect(storage.getItem(LOCAL_INDEX_KEY)).not.toBeNull();
  });

  it('localStorage store: a full storage says so and leaves no half save', async () => {
    const storage = new FakeStorage(600);
    const store = new LocalSaveStore(storage);
    const big = fakeSave('Big', '2026-10-24T10:00:00.000Z');
    for (let i = 0; i < 40; i++) big.log.push({ tick: 10 + i, cmd: { kind: 'stop', squadIds: [i] } });
    await expect(store.put(slotOf('big', big), big)).rejects.toThrow(/Not enough storage space/);
    expect(await store.list()).toEqual([]);
    expect(storage.getItem(localGameKey('big'))).toBeNull();
    // A broken index reads as empty.
    storage.setItem(LOCAL_INDEX_KEY, '{not json');
    expect(await store.list()).toEqual([]);
  });

  it('memory store: put, list, get, replace, remove', async () => {
    await roundTrip(new MemorySaveStore());
  });

  it('falls back from IndexedDB to localStorage to memory', async () => {
    const ok = new FakeIdbFactory();
    expect((await openSaveStore({ indexedDB: asFactory(ok), storage: new FakeStorage() })).kind).toBe('indexedDB');

    const broken = new FakeIdbFactory();
    broken.failOpen = true;
    expect((await openSaveStore({ indexedDB: asFactory(broken), storage: new FakeStorage() })).kind).toBe('localStorage');

    const hanging = new FakeIdbFactory();
    hanging.hang = true;
    expect((await openSaveStore({ indexedDB: asFactory(hanging), storage: new FakeStorage(), timeoutMs: 20 })).kind).toBe('localStorage');

    const throwing = { open: (): never => { throw new Error('SecurityError'); } } as unknown as IDBFactory;
    expect((await openSaveStore({ indexedDB: throwing, storage: new FakeStorage() })).kind).toBe('localStorage');

    // localStorage that refuses writes (a private mode): memory.
    expect((await openSaveStore({ indexedDB: null, storage: new FakeStorage(0) })).kind).toBe('memory');
    expect((await openSaveStore({ indexedDB: null, storage: null })).kind).toBe('memory');
  });
});

describe('save list', () => {
  it('lists newest first, reads and deletes', async () => {
    setSaveStore(new LocalSaveStore(new FakeStorage()));
    expect(listSaves()).toEqual([]);
    const older = await writeSave(fakeSave('Older', '2026-10-24T09:00:00.000Z'));
    const newer = await writeSave(fakeSave('Newer', '2026-10-24T10:00:00.000Z'));
    // Same moment: the one written last is newer.
    const same = await writeSave(fakeSave('Same moment', '2026-10-24T10:00:00.000Z'));
    expect(listSaves().map((s) => s.name)).toEqual(['Same moment', 'Newer', 'Older']);
    expect((await refreshSaves()).map((s) => s.id)).toEqual([same.id, newer.id, older.id]);
    expect(newer.version).toBe(SAVE_VERSION);
    expect(newer.tick).toBe(100);
    expect(newer.autosave).toBe(false);

    const back = await readSave(older.id);
    expect(back!.name).toBe('Older');
    expect(back!.log).toHaveLength(2);
    expect(await readSave('missing')).toBeNull();

    await deleteSave(newer.id);
    expect(listSaves().map((s) => s.name)).toEqual(['Same moment', 'Older']);
    expect((await refreshSaves()).map((s) => s.name)).toEqual(['Same moment', 'Older']);
  });

  it('does not rotate away an older build’s autosaves when a new game starts', async () => {
    setSaveStore(new LocalSaveStore(new FakeStorage()));
    const older = { ...fakeSave('Older', '2026-10-23T05:00:00.000Z'), version: SAVE_VERSION - 1 };
    const slot = await writeSave(older, true);
    for (let i = 0; i <= AUTOSAVE_KEEP; i++) {
      await writeSave(fakeSave('Newer', '2026-10-24T05:00:00.000Z'), true);
    }
    expect((await refreshSaves()).some(s => s.id === slot.id)).toBe(true);
    expect((await readSave(slot.id))?.version).toBe(older.version);
  });

  it('keeps only the newest autosaves', async () => {
    const storage = new FakeStorage();
    setSaveStore(new LocalSaveStore(storage));
    const manual = await writeSave(fakeSave('Mine', '2026-10-24T08:00:00.000Z'));
    const autos: SaveSlot[] = [];
    for (let i = 0; i < AUTOSAVE_KEEP + 3; i++) {
      autos.push(await writeSave(fakeSave('Autosave', `2026-10-24T09:0${i}:00.000Z`, 3600 * (i + 1)), true));
    }
    const list = await refreshSaves();
    const kept = list.filter((s) => s.autosave);
    expect(kept).toHaveLength(AUTOSAVE_KEEP);
    // The newest ones, newest first.
    expect(kept.map((s) => s.id)).toEqual(autos.slice(-AUTOSAVE_KEEP).reverse().map((s) => s.id));
    // A manual save is never rotated away, and the deleted autosaves are gone from storage.
    expect(list.some((s) => s.id === manual.id)).toBe(true);
    for (const old of autos.slice(0, autos.length - AUTOSAVE_KEEP)) {
      expect(storage.getItem(localGameKey(old.id))).toBeNull();
      expect(await readSave(old.id)).toBeNull();
    }
    expect(listSaves()).toEqual(list);
  });

  it('rotates autosaves on IndexedDB too', async () => {
    const factory = new FakeIdbFactory();
    setSaveStore(await IdbSaveStore.open(asFactory(factory)));
    for (let i = 0; i < AUTOSAVE_KEEP + 2; i++) await writeSave(fakeSave('Autosave', `2026-10-24T09:0${i}:00.000Z`), true);
    expect((await refreshSaves()).filter((s) => s.autosave)).toHaveLength(AUTOSAVE_KEEP);
    const db = Array.from(factory.dbs.values())[0]!;
    expect(db.stores.get('games')!.data.size).toBe(AUTOSAVE_KEEP);
  });

  it('a failing store rejects without breaking the list', async () => {
    const factory = new FakeIdbFactory();
    const store = await IdbSaveStore.open(asFactory(factory));
    setSaveStore(store);
    await writeSave(fakeSave('Kept', '2026-10-24T09:00:00.000Z'));
    Array.from(factory.dbs.values())[0]!.failWrites = true;
    await expect(writeSave(fakeSave('Lost', '2026-10-24T10:00:00.000Z'))).rejects.toBeInstanceOf(Error);
    expect(listSaves().map((s) => s.name)).toEqual(['Kept']);
  });
});
