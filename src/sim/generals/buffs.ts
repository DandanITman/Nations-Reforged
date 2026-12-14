// What generals do to the squads around them (docs/TECH.md section 24.3), kept beside each squad so
// combat can read it without importing the generals step: the aura (refreshed every tick by
// stepGenerals) and Inspire. A leaf module: it imports nothing from the sim.

import type { Squad } from '../types';

export interface GeneralBuff {
  /** Tick in which the squad last stood in its general's aura (-1: never). */
  auraTick: number;
  /** Sim time until which Inspire holds off suppression and leads the squad. */
  inspireUntil: number;
}

const buffs = new WeakMap<Squad, GeneralBuff>();

/** The squad's buff record, created on first use. */
export function buffOf(sq: Squad): GeneralBuff {
  let b = buffs.get(sq);
  if (b === undefined) {
    b = { auraTick: -1, inspireUntil: -Infinity };
    buffs.set(sq, b);
  }
  return b;
}

/** The squad's buff record, or undefined when no general ever touched it (no allocation). */
export const peekBuff = (sq: Squad): GeneralBuff | undefined => buffs.get(sq);

/**
 * True when the squad stood in its general's aura in the last generals step. The generals step runs
 * after combat, so combat in tick T reads the aura set in tick T - 1.
 */
export function inAura(sq: Squad, tick: number): boolean {
  const b = buffs.get(sq);
  return b !== undefined && b.auraTick >= tick - 1;
}

/** True while Inspire keeps the squad free of suppression. */
export function inspired(sq: Squad, time: number): boolean {
  const b = buffs.get(sq);
  return b !== undefined && time < b.inspireUntil;
}

/** Led: in its general's aura (last generals step) or under Inspire. Led squads fight better. */
export function emboldened(sq: Squad, tick: number, time: number): boolean {
  const b = buffs.get(sq);
  return b !== undefined && (b.auraTick >= tick - 1 || time < b.inspireUntil);
}
