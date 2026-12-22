// What the expansion nations' war moves (data/horizonWar.ts) leave on a squad: shaken by a Death Whistle,
// drawn out of order by a Feigned Retreat, horses shy of a Stampede, and an ambush ready to spring. Sim
// times in a WeakMap beside the squad, not saved: saves replay the commands. A leaf module, so combat and
// the ability hooks read it without a cycle. Reads are allocation free (per blow and per shot).

import type { Squad } from '../types';

export interface WarMarks {
  /** Shaken until, and deaf to the next whistle until. */
  shaken: number;
  hardened: number;
  /** Out of order (chased a feint) until. */
  lured: number;
  /** Horses shy until. */
  shy: number;
  /** Last sim time the squad lay hidden in the trees, and the time its first strike lasts until. */
  hiddenAt: number;
  strike: number;
  /** Where and since when the squad stands, and whether trees hide that place (Ambush). */
  x: number;
  z: number;
  since: number;
  wooded: boolean;
  /** Undying: last time a man joined or the squad fought, and whether it is filling up now. */
  rest: number;
  raising: boolean;
}

const marks = new WeakMap<Squad, WarMarks>();

/** The squad's marks, made on first use. */
export function warMarks(sq: Squad): WarMarks {
  let m = marks.get(sq);
  if (m === undefined) {
    m = { shaken: -Infinity, hardened: -Infinity, lured: -Infinity, shy: -Infinity, hiddenAt: -Infinity, strike: -Infinity, x: Number.NaN, z: Number.NaN, since: 0, wooded: false, rest: -Infinity, raising: false };
    marks.set(sq, m);
  }
  return m;
}

/** The squad's marks, or undefined when no war move ever touched it. */
export const peekMarks = (sq: Squad): WarMarks | undefined => marks.get(sq);

export const shaken = (sq: Squad, time: number): boolean => time < (marks.get(sq)?.shaken ?? -Infinity);
export const lured = (sq: Squad, time: number): boolean => time < (marks.get(sq)?.lured ?? -Infinity);
export const shy = (sq: Squad, time: number): boolean => time < (marks.get(sq)?.shy ?? -Infinity);
