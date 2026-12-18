// Save and load (docs/TECH.md section 17): a save is the match options plus the record of every applied
// command (World.recorder) and the tick it was saved at. Loading builds a new match from the options and
// replays the record headless and fast (World.replaying: the AI's commands come from the record), then
// the Game is built on it and handed to the player (src/game/load.ts). Saves live in IndexedDB (localStorage or memory when it fails); the
// slots are cached so the load list can draw at once (listSaves) and refresh after (refreshSaves).

import { validCombatRules } from '../data/maps';
import type { GameOptions } from '../game/Game';
import type { Command } from '../sim/types';
import type { CommandRecord, World } from '../sim/World';
import { clonePlain } from './clone';
import { openSaveStore, type SaveStore } from './store';
import { AUTOSAVE_NAME, cleanSaveName, placeName, saveSummary } from './text';
import { SAVE_VERSION, type SaveGame, type SaveSlot, type SaveStorageKind } from './types';

// The replay (./replay), recorder (./recorder), fingerprint (./hash) and replay check (./check) are
// imported from their own files: this one stays free of sim code, so the menus can list saves cheaply.
export { SAVE_VERSION, type SaveGame, type SaveSlot, type SaveStorageKind } from './types';
export { AUTOSAVE_NAME, SAVE_NAME_MAX, cleanSaveName, placeName, savedAtText, suggestName } from './text';
export type { SaveStore } from './store';

/** Sim seconds between autosaves. */
export const AUTOSAVE_PERIOD = 180;
/** Autosaves kept (older ones are deleted). */
export const AUTOSAVE_KEEP = 3;

let store: Promise<SaveStore> | null = null;
/** Slots as last read or written, newest first. */
let slots: SaveSlot[] = [];
let idSeq = 0;

/** The save store in use (opened on first use). */
export function saveStore(): Promise<SaveStore> {
  return (store ??= openSaveStore());
}

/** Use `next` for saves from now on (tests; null: open the browser's store again on next use). */
export function setSaveStore(next: SaveStore | null): void {
  store = next !== null ? Promise.resolve(next) : null;
  slots = [];
}

/** Where saves live on this device. */
export async function saveStorageKind(): Promise<SaveStorageKind> {
  return (await saveStore()).kind;
}

/** Newest first; saves made in the same millisecond by the order they were made. */
function sortSlots(list: SaveSlot[]): SaveSlot[] {
  return list.sort((a, b) => (a.savedAt < b.savedAt ? 1 : a.savedAt > b.savedAt ? -1 : a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
}

/** Save slots on this device, newest first (as last read; refreshSaves reads them again). */
export function listSaves(): SaveSlot[] {
  return slots.slice();
}

/** Read the save slots again, newest first. */
export async function refreshSaves(): Promise<SaveSlot[]> {
  const s = await saveStore();
  slots = sortSlots(await s.list());
  return slots.slice();
}

/** A new slot id: sortable by time, then by the order made on this page (a random tail keeps two tabs apart). */
function newSaveId(at: Date, autosave: boolean): string {
  const ms = Math.max(0, Math.floor(at.getTime())).toString(36).padStart(9, '0');
  const seq = (idSeq++ % 1679616).toString(36).padStart(4, '0');
  const tail = Math.floor(Math.random() * 46656).toString(36).padStart(3, '0');
  return `${ms}-${seq}${tail}-${autosave ? 'auto' : 'save'}`;
}

/** What a save is made from: the running match. */
export interface SaveSource {
  options: GameOptions;
  world: World;
  humanPlayer: number;
  /** Orders given but not applied yet (the sim was paused): a load issues them again at the save tick. */
  waiting?: readonly Command[];
  /** The place shown in the summary (placeName); the map's name when omitted. */
  place?: string;
}

/**
 * A save of the match now: the options, a deep copy of the applied commands and the waiting orders, the
 * tick and a summary for the load list. Throws when the match keeps no command record.
 */
export function makeSave(src: SaveSource, name: string, now: Date = new Date()): SaveGame {
  const world = src.world;
  const rec = world.recorder;
  if (rec === null) throw new Error('This match keeps no record of its commands, so it cannot be saved.');
  if (world.replaying) throw new Error('The match is still being replayed.');
  const log: CommandRecord[] = new Array<CommandRecord>(rec.length);
  for (let i = 0; i < rec.length; i++) {
    const r = rec[i]!;
    log[i] = { tick: r.tick, cmd: clonePlain(r.cmd) };
  }
  const waiting = src.waiting ?? [];
  for (const cmd of waiting) log.push({ tick: world.tick, cmd: clonePlain(cmd) });
  const place = src.place ?? placeName(world, src.options);
  return {
    version: SAVE_VERSION,
    name: cleanSaveName(name) || AUTOSAVE_NAME,
    savedAt: now.toISOString(),
    options: { ...clonePlain(src.options), openingWealth: src.options.openingWealth ?? 0 },
    tick: world.tick,
    log,
    summary: saveSummary(world, place, src.humanPlayer),
  };
}

/** Why `save` cannot be loaded ('' when it can): another version, or damaged data. */
export function checkSave(save: unknown): string {
  const damaged = 'This save is damaged and cannot be loaded.';
  if (typeof save !== 'object' || save === null) return damaged;
  const s = save as Partial<Record<keyof SaveGame, unknown>>;
  if (typeof s.version !== 'number') return damaged;
  if (s.version < SAVE_VERSION) {
    return `This save was made by an older version of the game (save version ${s.version}, this game reads version ${SAVE_VERSION}). It cannot be loaded.`;
  }
  if (s.version > SAVE_VERSION) return 'This save was made by a newer version of the game. It cannot be loaded.';
  if (typeof s.options !== 'object' || s.options === null) return damaged;
  const rules = (s.options as GameOptions).rules;
  if (rules !== undefined && (!rules || typeof rules !== 'object' || !validCombatRules(rules))) return damaged;
  if (typeof s.tick !== 'number' || !Number.isFinite(s.tick) || s.tick < 0) return damaged;
  if (!Array.isArray(s.log)) return damaged;
  for (const r of s.log as unknown[]) {
    const rec = r as Partial<CommandRecord> | null;
    if (rec === null || typeof rec !== 'object' || typeof rec.tick !== 'number' || typeof rec.cmd !== 'object' || rec.cmd === null) return damaged;
  }
  return '';
}

/** True when a slot's save was made by another version (the load list greys it). */
export const slotOutdated = (slot: SaveSlot): boolean => slot.version !== undefined && slot.version !== SAVE_VERSION;

/**
 * Store a save; an autosave also deletes all but the newest AUTOSAVE_KEEP autosaves of this version. Resolves to its slot.
 * Rejects with an Error whose message can be shown to the player.
 */
export async function writeSave(save: SaveGame, autosave = false): Promise<SaveSlot> {
  const s = await saveStore();
  const at = new Date(Date.parse(save.savedAt));
  const slot: SaveSlot = {
    id: newSaveId(Number.isFinite(at.getTime()) ? at : new Date(), autosave),
    name: save.name,
    savedAt: save.savedAt,
    summary: save.summary,
    autosave,
    version: save.version,
    tick: save.tick,
  };
  await s.put(slot, save);
  let list = sortSlots(await s.list().catch(() => [...slots.filter((x) => x.id !== slot.id), slot]));
  if (autosave) {
    const old = list.filter((x) => x.autosave && x.version === save.version).slice(AUTOSAVE_KEEP);
    for (const x of old) {
      try {
        await s.remove(x.id);
      } catch (err) {
        console.warn('Saves: an old autosave could not be deleted.', err);
      }
    }
    if (old.length > 0) list = list.filter((x) => !old.includes(x));
  }
  slots = list;
  return slot;
}

/** The save in slot `id`, or null when there is none. */
export async function readSave(id: string): Promise<SaveGame | null> {
  const save = await (await saveStore()).get(id);
  // Old command logs may spend the original 100 wealth before the first market sale.
  if (save?.options && save.options.openingWealth === undefined) {
    return { ...save, options: { ...save.options, openingWealth: 100 } };
  }
  return save;
}

/** Delete a save. */
export async function deleteSave(id: string): Promise<void> {
  await (await saveStore()).remove(id);
  slots = slots.filter((s) => s.id !== id);
}
