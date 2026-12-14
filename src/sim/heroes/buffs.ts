// What heroes and elite squads do to a squad (play-test round 4, data/heroes.ts), kept beside each
// squad so combat and vision can read it without importing the heroes step: the hero's aura
// (refreshed every tick by stepHeroes), his war cry, and who a hidden squad is hidden from. A leaf
// module: it imports nothing from the sim.

import { ELITE_SPARE, HERO } from '../../data/heroes';
import type { Squad } from '../types';

export interface HeroBuff {
  /** Tick in which the squad last stood in an own hero's aura (-1: never). */
  auraTick: number;
  /** Sim time until which a war cry holds, and the share of hits it shrugs off. */
  cryUntil: number;
  crySpare: number;
  /** Bit p set: the squad is hidden from player p now (STEALTH squads only). */
  hidden: number;
  /** Sim time a hidden squad last fought (engaged or charging): it shows for STEALTH.hold after. */
  foughtAt: number;
}

const buffs = new WeakMap<Squad, HeroBuff>();

/** The squad's buff record, created on first use. */
export function heroBuffOf(sq: Squad): HeroBuff {
  let b = buffs.get(sq);
  if (b === undefined) {
    b = { auraTick: -1, cryUntil: -Infinity, crySpare: 0, hidden: 0, foughtAt: -Infinity };
    buffs.set(sq, b);
  }
  return b;
}

/** The squad's buff record, or undefined when no hero ever touched it (no allocation). */
export const peekHeroBuff = (sq: Squad): HeroBuff | undefined => buffs.get(sq);

/** True when the squad stood in an own hero's aura in the last heroes step (it runs after combat). */
export function inHeroAura(sq: Squad, tick: number): boolean {
  const b = buffs.get(sq);
  return b !== undefined && b.auraTick >= tick - 1;
}

/**
 * Share of kills and wounds the squad shrugs off from heroes: the hero himself, an elite squad's own
 * discipline, a hero's aura, a war cry. The best one applies, never a sum. 0 for every other squad.
 */
export function heroSpare(sq: Squad, tick: number, time: number): number {
  let c = sq.type.special === 'hero' ? HERO.selfSpare : (ELITE_SPARE[sq.type.id] ?? 0);
  const b = buffs.get(sq);
  if (b === undefined) return c;
  if (b.auraTick >= tick - 1 && HERO.auraSpare > c) c = HERO.auraSpare;
  if (time < b.cryUntil && b.crySpare > c) c = b.crySpare;
  return c;
}

/** True when a hidden squad (Iga Shinobi) is hidden from `player` now. */
export function hiddenFrom(sq: Squad, player: number): boolean {
  const b = buffs.get(sq);
  return b !== undefined && b.hidden !== 0 && player >= 0 && player < 32 && (b.hidden & (1 << player)) !== 0;
}
