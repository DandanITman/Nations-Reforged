// Save data shapes (docs/TECH.md section 17). Plain data: it goes into IndexedDB (or localStorage as JSON).

import type { GameOptions } from '../game/Game';
import type { CommandRecord } from '../sim/World';

/** Saves from another version are refused (their record may not replay the same). */
// Round 18: start places, helpers that walk (elephant, llamas, porters, merchants) and quicker fights change the outcome of a command replay.
// A work elephant in every Khmer city, and grain from farms, change the outcome of a Khmer command replay.
export const SAVE_VERSION = 14;

export interface SaveGame {
  version: number;
  /** Player-facing name and the wall-clock time it was saved (ISO text; UI side only). */
  name: string;
  savedAt: string;
  options: GameOptions;
  /** Sim tick the save was made at; the replay stops there. */
  tick: number;
  log: CommandRecord[];
  /** Short summary for the load list (map, ages, match time). */
  summary: string;
}

export interface SaveSlot {
  id: string;
  name: string;
  savedAt: string;
  summary: string;
  autosave: boolean;
  /** SAVE_VERSION of the save (the load list greys saves it cannot load). */
  version?: number;
  /** Sim tick it was saved at. */
  tick?: number;
}

/** Where saves live on this device. */
export type SaveStorageKind = 'indexedDB' | 'localStorage' | 'memory';
